// File: lib/scope/companyReadScope.ts
// Role: sentinel de scope pour les LECTURES cockpit (analyses, dossiers).
//
// Problème résolu (FIX_FIRM_SCOPE) : `listUserAnalyses` / `listUserFolders`
// retombent sur un filtre `where userId == uid` quand aucun companyId n'est
// fourni. Pour un company_owner (dirigeant) c'est voulu (legacy, 1 seule
// entreprise). Mais pour un FIRM_MEMBER (cabinet), l'uid possède des analyses
// réparties sur TOUS ses dossiers clients : le fallback userId mélangerait les
// dossiers (fuite inter-clients) et ferait réapparaître les données d'un
// dossier supprimé tant qu'aucun dossier n'est actif.
//
// Solution : quand un firm_member n'a pas de dossier actif, on scope les
// lectures sur ce sentinel. Il ne matche AUCUN document Firestore → lectures
// vides, sans fallback userId. Les écritures et les autres usages continuent
// d'utiliser `useEffectiveCompanyId` (qui renvoie null), inchangés.

export const FIRM_NO_COMPANY_SCOPE = "__vyzor_no_active_company__";

export function isNoCompanyScope(companyId: string | null | undefined): boolean {
  return companyId === FIRM_NO_COMPANY_SCOPE;
}
