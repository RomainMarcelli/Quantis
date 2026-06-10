// File: services/budget/budgetDocId.ts
// Role: helper pur — calcule l'ID Firestore déterministe d'un budget.
// Extrait dans un module dédié pour être testable sans importer le SDK
// Firebase (qui exige les env vars NEXT_PUBLIC_FIREBASE_*).

export function budgetDocId(companyId: string, fiscalYear: number): string {
  if (!companyId) throw new Error("budgetDocId: companyId required");
  if (!Number.isInteger(fiscalYear)) throw new Error("budgetDocId: fiscalYear must be integer");
  return `${companyId}_${fiscalYear}`;
}
