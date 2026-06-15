// File: lib/auth/signupVerification.ts
// Role: pont entre la création de compte (VyzorSignupPage) et la page de
// connexion (VyzorLoginPage). Après un signup réussi, on se déconnecte aussitôt
// (la connexion exige un email vérifié) — le AccountTypeGuard redirige alors
// vers /login. On dépose l'email en sessionStorage AVANT le signOut pour que
// /login affiche « email de vérification envoyé », quel que soit le chemin de
// redirection emprunté par les gardes.

export const PENDING_VERIFICATION_EMAIL_KEY = "vyzor_pending_verification_email";

/** Mémorise l'email à confirmer (appelé juste avant signOut au signup). */
export function markPendingVerification(email: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(PENDING_VERIFICATION_EMAIL_KEY, email);
  } catch {
    /* sessionStorage indispo (mode privé strict) — best-effort. */
  }
}

/** Lit puis efface l'email en attente de vérification (one-shot). */
export function consumePendingVerification(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const v = window.sessionStorage.getItem(PENDING_VERIFICATION_EMAIL_KEY);
    if (v) window.sessionStorage.removeItem(PENDING_VERIFICATION_EMAIL_KEY);
    return v;
  } catch {
    return null;
  }
}

/**
 * Lit l'email en attente SANS l'effacer. Utilisé par /login pour afficher la
 * bannière « vérifie ta boîte mail » de façon STABLE : la lecture seule survit
 * aux remontages du composant (déclenchés par la course de redirection des
 * gardes post-signup). L'effacement est explicite : connexion réussie
 * (`clearPendingVerification`) ou fermeture de la bannière par l'utilisateur.
 */
export function peekPendingVerification(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(PENDING_VERIFICATION_EMAIL_KEY);
  } catch {
    return null;
  }
}

/** Efface l'email en attente (connexion réussie ou fermeture de la bannière). */
export function clearPendingVerification(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PENDING_VERIFICATION_EMAIL_KEY);
  } catch {
    /* best-effort */
  }
}
