// File: types/budget.ts
// Role: types pour le budget prévisionnel d'une entreprise (FEAT_BUDGET_VS_ACTUAL).
//
// Un BUDGET est un snapshot de ce qui était PRÉVU pour un exercice — postes
// 2033-SD remplis par l'utilisateur via un Excel template documenté. Il est
// volontairement scopé `(companyId, fiscalYear)` pour le cloisonnement.
//
// Le budget réutilise EXACTEMENT le même format `MappedFinancialData` que
// les analyses réelles : c'est la condition pour que `computeKpis` et
// `computePeriodComparison` fonctionnent sans logique nouvelle (la
// comparaison "réel vs budget" est strictement la même primitive que
// "N vs N-1").

import type { MappedFinancialData } from "@/types/analysis";

/**
 * Budget tel que stocké en base. Une ligne par (companyId, fiscalYear).
 * L'ID du document est volontairement déterministe `{companyId}_{fiscalYear}`
 * — interdit deux budgets concurrents pour le même couple.
 */
export type BudgetRecord = {
  /** ID Firestore — convention `{companyId}_{fiscalYear}`. */
  id: string;
  companyId: string;
  fiscalYear: number;
  /** Postes 2033-SD prévus, MÊME forme que `AnalysisRecord.mappedData`. */
  mappedData: MappedFinancialData;
  /** Nom du fichier source importé — pour traçabilité. */
  sourceFileName: string;
  /** Auteur de l'import (UID Firebase). */
  uploadedBy: string;
  /** Date d'import ISO. */
  uploadedAt: string;
};

/**
 * Brouillon prêt à être persisté (id assigné par le store).
 */
export type BudgetDraft = Omit<BudgetRecord, "id">;
