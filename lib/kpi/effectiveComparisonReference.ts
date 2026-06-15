// File: lib/kpi/effectiveComparisonReference.ts
// Helper pur — résout la référence VISUELLE affichée par le toggle N-1/Budget.
// Si l'utilisateur a persisté "budget" mais qu'aucun budget n'est disponible
// pour la période courante, on retombe sur "previous" côté affichage SANS
// écraser le store : le choix utilisateur sera restauré dès qu'une période
// avec budget redevient active.
//
// Cohérent avec `resolveReferenceKpis` qui fait le même fallback côté data.
import type { ComparisonReference } from "@/lib/kpi/comparisonReferenceStore";

export function effectiveComparisonReference(
  persisted: ComparisonReference,
  budgetAvailable: boolean,
): ComparisonReference {
  if (persisted === "budget" && !budgetAvailable) return "previous";
  return persisted;
}
