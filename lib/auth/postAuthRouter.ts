// File: lib/auth/postAuthRouter.ts
// Role: SOURCE DE VÉRITÉ UNIQUE du routage post-auth (décision O2 de la refonte
// onboarding). Une seule fonction décide la destination à partir de l'état
// { authed, accountType, onboardingComplete }. Aucune page ne décide elle-même
// de rediriger vers un carrefour de type de compte.
//
// Invariant : ne renvoie JAMAIS vers /onboarding (le carrefour est supprimé —
// O1). Sur état dégradé/ambigu, retourne une destination déterministe sûre.
//
// Type de compte figé par le chemin d'entrée (O3) : self-signup ⇒ firm_member ;
// acceptation d'invitation ⇒ company_owner.

import { ROUTES } from "@/lib/config/routes";
import { ACCOUNT_TYPES, type AccountType } from "@/lib/config/account-types";

export type RoutingState = {
  /** L'utilisateur a une session Firebase Auth valide. */
  authed: boolean;
  /** Type de compte résolu depuis users/{uid}, ou null si indéterminé. */
  accountType: AccountType | null;
  /**
   * Onboarding terminé : pour un cabinet (firm_member), sa Firm est créée et
   * exploitable ; pour une entreprise (company_owner), sa Company est rattachée.
   * Le caller calcule ce booléen (présence firmId / companyId).
   */
  onboardingComplete: boolean;
};

/**
 * Détermine la route de destination post-auth.
 *
 * @returns un chemin (string) — jamais `/onboarding`.
 */
export function resolvePostAuthDestination(state: RoutingState): string {
  // Non authentifié → page d'accès (Se connecter / Créer un compte).
  // Jamais un carrefour de choix de type de compte.
  if (!state.authed) {
    return ROUTES.HOME;
  }

  // Cabinet : portefeuille si l'onboarding est bouclé, sinon reprise de
  // l'onboarding cabinet (connexion OAuth Pennylane Firm).
  if (state.accountType === ACCOUNT_TYPES.FIRM_MEMBER) {
    return state.onboardingComplete ? ROUTES.CABINET_PORTFOLIO : ROUTES.CABINET_CONNECT;
  }

  // Entreprise (invitée) : son cockpit. Elle a toujours sa Company rattachée
  // au moment où elle est authentifiée + company_owner.
  if (state.accountType === ACCOUNT_TYPES.COMPANY_OWNER) {
    return ROUTES.SYNTHESE;
  }

  // Authentifié mais accountType indéterminé (compte incohérent / écriture
  // post-signup échouée). Le self-signup crée toujours un cabinet (O1), donc on
  // reprend l'onboarding cabinet — jamais le carrefour /onboarding.
  return ROUTES.CABINET_SETUP;
}
