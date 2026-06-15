// File: hooks/useEffectiveCompanyId.ts
// Role: companyId à utiliser pour scoper les lectures cockpit (analyses, source
// active, etc.). Le store activeCompany est FIRM-ONLY (un cabinet switche entre
// dossiers). Un dirigeant (company_owner) ne le consomme pas → on retombe sur SA
// propre company (users/{uid}.companyId via useAccountType). Sans ça, les pages
// du dirigeant scoperaient sur null → fallback userId → ne voient pas les
// données du dossier partagé (créées par le cabinet).
"use client";

import { useActiveCompany } from "@/lib/stores/activeCompanyStore";
import { useAccountType } from "@/hooks/useAccountType";
import { FIRM_NO_COMPANY_SCOPE } from "@/lib/scope/companyReadScope";

export function useEffectiveCompanyId(): string | null {
  const { activeCompanyId } = useActiveCompany();
  const { accountType, companyId } = useAccountType();
  return accountType === "company_owner" ? companyId : activeCompanyId;
}

/**
 * companyId à passer aux LECTURES cockpit scopées (listUserAnalyses /
 * listUserFolders). Identique à useEffectiveCompanyId SAUF pour un firm_member
 * SANS dossier actif : renvoie le sentinel FIRM_NO_COMPANY_SCOPE (aucun
 * document → lecture vide) au lieu de null, ce qui éviterait le fallback userId
 * mélangeant les dossiers clients (fuite). Cf. lib/scope/companyReadScope.ts.
 *
 * À utiliser UNIQUEMENT pour les lectures — les écritures et le scope « source
 * active » continuent d'utiliser useEffectiveCompanyId (qui renvoie null).
 */
export function useCockpitReadScopeId(): string | null {
  const { activeCompanyId } = useActiveCompany();
  const { accountType, companyId } = useAccountType();
  if (accountType === "company_owner") return companyId; // null → fallback userId (dirigeant legacy)
  // firm_member : dossier actif requis. Sans dossier → sentinel = aucune donnée.
  return activeCompanyId ?? FIRM_NO_COMPANY_SCOPE;
}

/**
 * Indique si le contexte « dossier actif » est prêt (hydraté depuis
 * localStorage). Permet aux pages cockpit firm_member d'afficher un loader au
 * 1er rendu plutôt qu'un écran vide/noir avant résolution du dossier.
 * Toujours true pour un company_owner (rien à hydrater).
 */
export function useCompanyScopeReady(): boolean {
  const { hydrated } = useActiveCompany();
  const { accountType, loading } = useAccountType();
  if (loading) return false;
  if (accountType === "company_owner") return true;
  return hydrated;
}
