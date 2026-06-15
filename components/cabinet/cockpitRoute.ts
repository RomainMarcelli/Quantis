// File: components/cabinet/cockpitRoute.ts
// Role: helper pur testable — décide si le `pathname` courant est une page
// "cockpit" liée à une entreprise. Utilisé par CompanySelector pour rester
// sur la page courante au changement de dossier (FIX_TFT_MAPPING_ET_NAV §2).
//
// Extrait dans un module dédié pour qu'il soit testable sans monter le
// composant React (qui importe firebaseAuth → variables d'env nécessaires).

/**
 * Routes "cockpit" liées à une entreprise — quand l'utilisateur change de
 * dossier depuis une de ces pages, on reste sur la page courante (les data
 * sont rechargées via le store activeCompanyId). Hors cockpit (portefeuille,
 * onboarding, etc.), on utilise le flow d'entrée /cabinet/dossier/{id}.
 */
export const COCKPIT_ROUTE_PREFIXES: ReadonlyArray<string> = [
  "/synthese",
  "/analysis",
  "/documents",
  "/etats-financiers",
  "/assistant-ia",
  "/upload",
  "/budget",
  // /tresorerie + /tresorerie/import
  "/tresorerie",
  "/settings",
  "/account",
];

export function isCockpitRoute(pathname: string): boolean {
  return COCKPIT_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
