// File: lib/budget/parseBudgetExcel.ts
// Role: parser le fichier Excel d'un BUDGET PRÉVISIONNEL en `MappedFinancialData`,
// en RÉUTILISANT strictement le pipeline existant (`parseExcelBuffer` +
// `mapRawDataToMappedFinancialData`).
//
// Format du template documenté (côté UI BudgetImportView)
// ────────────────────────────────────────────────────────
//   • Une ligne par poste 2033-SD : libellé dans la 1re colonne, valeur prévue
//     dans la 2e (ou une seule colonne annuelle "Année N+1").
//   • Libellés acceptés = les MÊMES que les fichiers réels (cf. LABEL_KEYWORD_MAP) :
//     "Chiffre d'affaires", "Achats consommés", "Charges de personnel",
//     "Dotations aux amortissements", "Total dettes", "Capitaux propres", etc.
//   • L'année d'application est saisie séparément (input numérique sur la page
//     d'import) — on ne se fie pas à l'extraction d'année d'un budget qui peut
//     être nommé "Budget 2026" mais s'appliquer à 2027 selon la convention user.
//
// Pourquoi RÉUTILISER `parseExcelBuffer` ?
//   • Le matching de libellés (longest-keyword + exclusions anti-collision)
//     est centralisé. Tous les fix précédents (FIX_PARSING_EXCEL,
//     FIX_CASCADE_SIG_CA, FIX_BILAN_MAPPING, FIX_TFT_MAPPING, FIX_QUALITY_PASSIF)
//     bénéficient au budget sans duplication.
//   • Un budget bien formé donnera EXACTEMENT le même `MappedFinancialData`
//     qu'une analyse réelle bien formée — condition nécessaire pour que
//     `computePeriodComparison(actual, budget, higherIsBetter)` retourne un
//     résultat sémantiquement comparable.

import { parseExcelBuffer } from "@/services/parsers/excelParser";
import { mapRawDataToMappedFinancialData } from "@/services/mapping/financialDataMapper";
import type { MappedFinancialData } from "@/types/analysis";

export type ParseBudgetResult =
  | { ok: true; mappedData: MappedFinancialData; sourceFileName: string }
  | { ok: false; error: string };

/**
 * Parse un buffer Excel en `MappedFinancialData` exploitable comme budget.
 *
 * Erreurs retournées :
 *   - "empty"      : le fichier n'a pas pu être ouvert ou ne contient aucune feuille.
 *   - "no-mapping" : le parsing a fonctionné mais aucun poste 2033-SD n'a été reconnu
 *                    (libellés trop exotiques, ou fichier qui n'est PAS un budget).
 *
 * Côté client, on lit le fichier via `FileReader.readAsArrayBuffer(...)` puis
 * on convertit en Buffer : `Buffer.from(arrayBuffer)`. Le bundle expose Buffer
 * via le polyfill Node ; `xlsx` accepte les deux indifféremment.
 */
export function parseBudgetExcel(
  buffer: Buffer,
  fileName: string,
): ParseBudgetResult {
  let parsed;
  try {
    parsed = parseExcelBuffer(buffer, fileName);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Excel parse failed" };
  }

  if (!parsed || !parsed.rawData) {
    return { ok: false, error: "empty" };
  }

  const mappedData = mapRawDataToMappedFinancialData(parsed.rawData);

  // Sanity : au moins UN poste 2033-SD identifié — sinon l'utilisateur a
  // probablement importé le mauvais fichier (PDF renommé, liasse 2050 mal
  // libellée, etc.). On préfère un message clair à un budget vide.
  //
  // Champs techniques exclus du test : `n` est toujours initialisé à 1
  // par le mapper (cf. financialDataMapper.ts) ; idem `ca_n_minus_1`,
  // `delta_bfr`. On veut détecter des postes SUBSTANTIELS.
  const TECHNICAL_FIELDS = new Set(["n", "ca_n_minus_1", "delta_bfr"]);
  const hasSubstantivePoste = Object.entries(mappedData).some(([key, v]) => {
    if (TECHNICAL_FIELDS.has(key)) return false;
    return typeof v === "number" && Number.isFinite(v) && v !== 0;
  });
  if (!hasSubstantivePoste) {
    return { ok: false, error: "no-mapping" };
  }

  return { ok: true, mappedData, sourceFileName: fileName };
}
