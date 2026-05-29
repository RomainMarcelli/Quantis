// File: lib/auth/resendVerification.ts
// Renvoi de l'email de VÉRIFICATION (niveau 2 — token maison → page
// /verify-email). Deux contextes, deux entrées, AUCUN endpoint d'énumération :
//
//  1. Écran post-activation : la session est encore active (on ne déconnecte
//     pas après l'activation). On renvoie directement avec l'idToken courant.
//  2. Page /login : l'utilisateur est déconnecté (la garde « email vérifié » du
//     signIn l'a éjecté). On se ré-authentifie avec SES identifiants — sans la
//     garde emailVerified (signInForActivation) — puis on envoie et on se
//     redéconnecte. Il faut le bon mot de passe : pas de fuite d'info, pas
//     d'énumération d'emails.
//
// Côté serveur, /api/auth/send-verification est rate-limité (5 / 15 min) : c'est
// le garde-fou anti-abus. Les composants ajoutent en plus un cooldown client.
//
// Logique pure + dépendances injectées (gateway, fetch) → testable en env node.

export type ResendResult = { ok: true } | { ok: false; message: string };

export interface ResendGateway {
  getIdToken(forceRefresh?: boolean): Promise<string | null>;
  signInForActivation(credentials: { email: string; password: string }): Promise<unknown>;
  signOut(): Promise<void>;
}

export const SEND_VERIFICATION_ENDPOINT = "/api/auth/send-verification";

async function postSendVerification(idToken: string, fetchFn: typeof fetch): Promise<ResendResult> {
  let res: Response;
  try {
    res = await fetchFn(SEND_VERIFICATION_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${idToken}` },
    });
  } catch {
    return { ok: false, message: "Problème réseau. Réessaie dans un instant." };
  }
  if (res.ok) return { ok: true };
  if (res.status === 429) {
    return { ok: false, message: "Trop d'envois. Patiente quelques minutes avant de réessayer." };
  }
  return { ok: false, message: "Impossible d'envoyer le mail pour le moment. Réessaie." };
}

/** Contexte écran post-activation : session active → renvoi direct. */
export async function resendVerificationAuthenticated(
  gateway: ResendGateway,
  fetchFn: typeof fetch = fetch,
): Promise<ResendResult> {
  const idToken = await gateway.getIdToken(true).catch(() => null);
  if (!idToken) {
    return { ok: false, message: "Session expirée. Connecte-toi pour recevoir le mail." };
  }
  return postSendVerification(idToken, fetchFn);
}

/** Contexte /login : déconnecté → ré-auth avec les identifiants saisis, envoi,
 *  puis redéconnexion. Mauvais mot de passe → message générique, aucune fuite. */
export async function resendVerificationWithCredentials(
  email: string,
  password: string,
  gateway: ResendGateway,
  fetchFn: typeof fetch = fetch,
): Promise<ResendResult> {
  if (!email.trim() || !password) {
    return { ok: false, message: "Saisis ton email et ton mot de passe pour renvoyer le mail." };
  }
  try {
    await gateway.signInForActivation({ email: email.trim(), password });
  } catch {
    return { ok: false, message: "Email ou mot de passe incorrect." };
  }
  try {
    const idToken = await gateway.getIdToken(true).catch(() => null);
    if (!idToken) return { ok: false, message: "Session indisponible. Réessaie." };
    return await postSendVerification(idToken, fetchFn);
  } finally {
    await gateway.signOut().catch(() => {});
  }
}
