// File: lib/kpi/resolveReferenceKpis.ts
// Role: pure helper — décide quelle référence (N-1 ou Budget) doit être
// utilisée pour la comparaison KPI sur la page courante, en respectant le
// mode utilisateur ET la disponibilité réelle des données.
//
// CONTRAT (cf. brief FEAT_BUDGET_VS_ACTUAL §3) :
//   - mode "previous" → toujours les KPIs N-1 (comportement historique).
//   - mode "budget"   → les KPIs budget SI disponibles, sinon retombe sur N-1.
//     Le fallback est SILENCIEUX — pas de "N/D", pas de toggle bloqué.
//     L'absence de budget est signalée AILLEURS (toggle désactivé via
//     `isBudgetAvailable` côté UI).
//
// Pourquoi un helper pur : la décision est testable sans monter React,
// et on peut la réutiliser côté serveur (export PDF, contexte IA).

import type { CalculatedKpis } from "@/types/analysis";
import type { ComparisonReference } from "@/lib/kpi/comparisonReferenceStore";

export type ResolveReferenceParams = {
  mode: ComparisonReference;
  /** KPIs de l'analyse N-1 (peut être null sur premier exercice). */
  previousKpis: CalculatedKpis | null | undefined;
  /** KPIs calculés sur le budget de la même année (null si pas importé). */
  budgetKpis: CalculatedKpis | null | undefined;
};

export type ResolvedReference = {
  /** KPIs à utiliser comme référence — null si aucune source disponible. */
  kpis: CalculatedKpis | null;
  /** Source effectivement utilisée (peut différer de `mode` si fallback). */
  effective: "previous" | "budget" | "none";
};

export function resolveReferenceKpis(
  params: ResolveReferenceParams,
): ResolvedReference {
  if (params.mode === "budget" && params.budgetKpis) {
    return { kpis: params.budgetKpis, effective: "budget" };
  }
  if (params.previousKpis) {
    return { kpis: params.previousKpis, effective: "previous" };
  }
  // mode=budget mais pas de budget ET pas de N-1 → "none". Les composants
  // afficheront la valeur courante sans variation, exactement comme un cas
  // d'analyse isolée.
  return { kpis: null, effective: "none" };
}

/**
 * Variante par champ : utile quand seuls quelques postes du budget sont
 * renseignés (budget partiel). Si la valeur du budget est manquante sur le
 * champ demandé, retombe sur N-1 pour cet appel.
 */
export function resolveReferenceForField(
  field: keyof CalculatedKpis,
  params: ResolveReferenceParams,
): { value: number | null; effective: "previous" | "budget" | "none" } {
  if (params.mode === "budget" && params.budgetKpis) {
    const v = params.budgetKpis[field];
    if (typeof v === "number" && Number.isFinite(v)) {
      return { value: v, effective: "budget" };
    }
    // Budget existe mais le poste est null → fallback silencieux sur N-1.
  }
  if (params.previousKpis) {
    const v = params.previousKpis[field];
    if (typeof v === "number" && Number.isFinite(v)) {
      return { value: v, effective: "previous" };
    }
  }
  return { value: null, effective: "none" };
}
