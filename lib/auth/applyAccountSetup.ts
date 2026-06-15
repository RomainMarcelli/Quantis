// File: lib/auth/applyAccountSetup.ts
// Configuration du compte APRÈS création du compte Firebase, pour le SELF-SIGNUP
// CABINET uniquement (O1 : un self-signup crée TOUJOURS un cabinet firm_member).
//
// IMPORTANT : l'activation d'une entreprise (company_owner) NE passe PAS par ici
// — elle se fait sur la page dédiée /activate (ActivateView), qui appelle
// directement /api/invite/accept avec le token de l'URL. On ne décide donc PAS
// le type de compte depuis le localStorage (un token d'invitation résiduel ne
// doit jamais transformer un self-signup en entreprise).
//
// LÈVE une AccountSetupError en cas d'échec (fix D : pas de continuation
// silencieuse, pas de compte incohérent). Le localStorage n'est nettoyé qu'au
// succès → un retry ne rejoue que la configuration (pas le register()).
"use client";

import { firebaseAuthGateway } from "@/services/auth";
import { PRE_AUTH_STORAGE_KEYS } from "@/lib/config/account-types";
import { ROUTES } from "@/lib/config/routes";

/** Échec de configuration post-signup — message destiné à l'UI (bloquant). */
export class AccountSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountSetupError";
  }
}

async function readApiError(res: Response): Promise<string> {
  try {
    return ((await res.json()) as { error?: string })?.error ?? "";
  } catch {
    return "";
  }
}

/**
 * À appeler une fois le compte Firebase créé (self-signup cabinet).
 * Crée TOUJOURS un cabinet (firm_member). @param firmNameFallback nom par défaut
 * si rien en localStorage. @param password mot de passe du signup (optionnel) —
 * transmis à firm/create pour une validation serveur de la politique forte
 * (defense-in-depth). L'auto-réparation l'omet. @throws AccountSetupError si la
 * création échoue.
 */
export async function applyAccountSetup(
  firmNameFallback = "",
  password?: string
): Promise<void> {
  if (typeof window === "undefined") return;
  const ls = window.localStorage;

  // Hygiène : purge tout token d'invitation résiduel (l'activation entreprise
  // passe exclusivement par /activate, jamais par le self-signup).
  ls.removeItem(PRE_AUTH_STORAGE_KEYS.inviteToken);
  ls.removeItem(PRE_AUTH_STORAGE_KEYS.inviteCompanyId);
  ls.removeItem(PRE_AUTH_STORAGE_KEYS.inviteEmail);

  const idToken = await firebaseAuthGateway.getIdToken();
  if (!idToken) {
    throw new AccountSetupError("Session expirée. Reconnectez-vous et réessayez.");
  }

  // Self-signup → toujours un cabinet (firm_member, O1). Création de la Firm
  // atomique côté serveur ; échec ⇒ on lève (fix D).
  const firmName =
    ls.getItem(PRE_AUTH_STORAGE_KEYS.firmName) || firmNameFallback.trim() || "Mon cabinet";
  let res: Response;
  try {
    res = await fetch(ROUTES.API_CABINET_FIRM_CREATE, {
      method: "POST",
      headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
      // password transmis uniquement s'il est fourni (parcours signup) → le
      // serveur applique la politique forte. Jamais stocké côté serveur.
      body: JSON.stringify(password ? { name: firmName, password } : { name: firmName }),
    });
  } catch {
    throw new AccountSetupError("La création de votre cabinet a échoué (réseau). Réessayez.");
  }
  if (!res.ok) {
    throw new AccountSetupError(
      (await readApiError(res)) || "La création de votre cabinet a échoué. Réessayez.",
    );
  }
  ls.removeItem(PRE_AUTH_STORAGE_KEYS.accountType);
  ls.removeItem(PRE_AUTH_STORAGE_KEYS.firmName);
  ls.removeItem(PRE_AUTH_STORAGE_KEYS.firmExpected);
}
