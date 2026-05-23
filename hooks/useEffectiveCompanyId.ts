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

export function useEffectiveCompanyId(): string | null {
  const { activeCompanyId } = useActiveCompany();
  const { accountType, companyId } = useAccountType();
  return accountType === "company_owner" ? companyId : activeCompanyId;
}
