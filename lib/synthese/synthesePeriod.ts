// File: lib/synthese/synthesePeriod.ts
// Role: gère les options d'année de synthèse et le filtrage des analyses par période.
import { resolveAnalysisFiscalYear } from "@/services/analysisHistory";
import { filterAnalysesBySource } from "@/lib/source/resolveSourceAnalyses";
import type { AnalysisRecord } from "@/types/analysis";
import type { AccountingSource } from "@/types/dataSources";

export const SYNTHESIS_CURRENT_YEAR_KEY = "current";

export type SyntheseYearOption = {
  value: string;
  label: string;
};

export function resolveAnalysisYear(analysis: AnalysisRecord): number {
  const fiscalYear = resolveAnalysisFiscalYear(analysis);
  if (fiscalYear !== null) {
    return fiscalYear;
  }

  const createdYear = new Date(analysis.createdAt).getFullYear();
  return Number.isFinite(createdYear) ? createdYear : new Date().getFullYear();
}

export function buildSyntheseYearOptions(
  analyses: AnalysisRecord[],
  _currentYear: number
): SyntheseYearOption[] {
  const availableYears = Array.from(
    new Set(analyses.map((analysis) => resolveAnalysisYear(analysis)))
  ).sort((left, right) => right - left);

  if (availableYears.length === 0) {
    return [];
  }

  return availableYears.map((year) => ({
    value: String(year),
    label: String(year)
  }));
}

/**
 * Règle 1 — options d'exercice pour la SOURCE ACTIVE uniquement.
 *
 * Réutilise le filtre unifié `filterAnalysesBySource` (garde-fou dossier inclus,
 * rattachement des analyses sans provider à Documents) PUIS extrait les années.
 * Les années de sources différentes ne se mélangent jamais : on ne voit que les
 * exercices réellement présents dans la source active.
 *
 * `source = null` → aucune option (l'utilisateur n'a pas choisi de source).
 */
export function buildSyntheseYearOptionsForSource(
  analyses: AnalysisRecord[],
  source: AccountingSource | null,
  fecFolderName: string | null,
  currentYear: number
): SyntheseYearOption[] {
  if (!source) return [];
  return buildSyntheseYearOptions(
    filterAnalysesBySource(analyses, source, fecFolderName),
    currentYear
  );
}

/**
 * Règle 2 — réconcilie l'exercice sélectionné avec les options disponibles.
 *
 *   - aucune option (source vide) → on ne change rien (renvoie la valeur
 *     courante ; la synthèse affichera l'état "aucune donnée" légitime) ;
 *   - la valeur courante existe dans les options → on la CONSERVE ;
 *   - sinon → on bascule sur l'exercice le plus récent (`options[0]`, trié desc).
 *
 * Garantit qu'on ne reste jamais sur une année absente de la source active.
 */
export function reconcileSelectedYear(
  options: SyntheseYearOption[],
  currentSelected: string
): string {
  if (!options.length) return currentSelected;
  if (currentSelected && options.some((option) => option.value === currentSelected)) {
    return currentSelected;
  }
  return options[0]!.value;
}

export function filterAnalysesByYear(
  analyses: AnalysisRecord[],
  selectedYearValue: string,
  currentYear: number
): AnalysisRecord[] {
  // Garde-fou : `selectedYearValue` vide (= état initial avant que l'effet
  // d'auto-sélection ne tire) → on retourne toutes les analyses. Sans ça
  // `Number("")` vaut `0` (pas NaN), Number.isFinite(0) === true, et le
  // filtre cherche les analyses de l'année 0 → tableau vide → la Synthèse
  // retombe sur le fallback "Aucune synthèse disponible" pendant la
  // fraction de seconde avant que le useEffect ne remplisse selectedYearValue.
  const trimmed = selectedYearValue.trim();
  if (!trimmed) {
    return analyses;
  }

  const targetYear =
    trimmed === SYNTHESIS_CURRENT_YEAR_KEY ? currentYear : Number(trimmed);

  if (!Number.isFinite(targetYear)) {
    return analyses;
  }

  return analyses.filter((analysis) => resolveAnalysisYear(analysis) === targetYear);
}
