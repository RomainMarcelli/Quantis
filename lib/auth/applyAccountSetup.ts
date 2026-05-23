// File: lib/auth/applyAccountSetup.ts
// Configuration du compte APRÈS création du compte Firebase (refonte onboarding).
// Détermine le type via le chemin d'entrée (O3) :
//   - token d'invitation en localStorage → company_owner (accept invitation) ;
//   - sinon (self-signup) → TOUJOURS un cabinet firm_member (O1) → crée la Firm.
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
 * À appeler une fois le compte Firebase créé (utilisateur authentifié).
 * @param firmNameFallback nom de cabinet par défaut si rien en localStorage.
 * @throws AccountSetupError si l'invitation/la création de cabinet échoue.
 */
export async function applyAccountSetup(firmNameFallback = ""): Promise<void> {
  if (typeof window === "undefined") return;
  const ls = window.localStorage;

  const idToken = await firebaseAuthGateway.getIdToken();
  if (!idToken) {
    throw new AccountSetupError("Session expirée. Reconnectez-vous et réessayez.");
  }

  // Cas 1 : invitation dirigeant → company_owner rattaché à la Company invitée.
  const inviteToken = ls.getItem(PRE_AUTH_STORAGE_KEYS.inviteToken);
  if (inviteToken) {
    let res: Response;
    try {
      res = await fetch(ROUTES.API_INVITE_ACCEPT, {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ token: inviteToken }),
      });
    } catch {
      throw new AccountSetupError("Activation de votre accès impossible (réseau). Réessayez.");
    }
    if (!res.ok) {
      throw new AccountSetupError(
        (await readApiError(res)) || "Activation de l'invitation impossible. Réessayez.",
      );
    }
    ls.removeItem(PRE_AUTH_STORAGE_KEYS.inviteToken);
    ls.removeItem(PRE_AUTH_STORAGE_KEYS.inviteCompanyId);
    ls.removeItem(PRE_AUTH_STORAGE_KEYS.inviteEmail);
    ls.removeItem(PRE_AUTH_STORAGE_KEYS.accountType);
    return;
  }

  // Cas 2 : self-signup → toujours un cabinet (firm_member, O1). Création de la
  // Firm atomique côté serveur ; échec ⇒ on lève (fix D).
  const firmName =
    ls.getItem(PRE_AUTH_STORAGE_KEYS.firmName) || firmNameFallback.trim() || "Mon cabinet";
  let res: Response;
  try {
    res = await fetch(ROUTES.API_CABINET_FIRM_CREATE, {
      method: "POST",
      headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: firmName }),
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
