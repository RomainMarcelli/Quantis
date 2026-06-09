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
  /**
   * Pour un firm_member uniquement — companyId à amorcer comme `activeCompanyId`
   * si le cabinet possède déjà au moins une Company avec des analyses. Permet
   * de sauter le portefeuille au login et d'arriver directement sur /synthese.
   * `null` (défaut) → comportement historique (portefeuille).
   */
  firmRecentCompanyId?: string | null;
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

  // Cabinet : si le cabinet a déjà une Company avec des analyses, on saute le
  // portefeuille et on arrive directement sur /synthese (le caller aura amorcé
  // `activeCompanyId` côté client avec firmRecentCompanyId). C'est conforme à
  // l'UX demandée : un cabinet qui a déjà bossé sur un dossier ne revoit pas
  // l'écran portefeuille à chaque connexion. Sinon → portefeuille (cas vide ou
  // cabinet juste créé). La connexion Pennylane Firm n'est plus un gate
  // post-login — elle se fait depuis « Ajouter une entreprise ».
  if (state.accountType === ACCOUNT_TYPES.FIRM_MEMBER) {
    return state.firmRecentCompanyId ? ROUTES.SYNTHESE : ROUTES.CABINET_PORTFOLIO;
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
