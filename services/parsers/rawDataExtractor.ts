// File: services/parsers/rawDataExtractor.ts
// Role: extrait `RawAnalysisData` (byVariableCode/byLineCode/byLabel) à partir
// des lignes structurées d'une feuille Excel.
//
// Refonte du 2026-06-09 — Couche 1 du fix EXCEL :
//  - détection d'en-tête élargie : code/variable/valeur/montant/libelle +
//    `poste`, `intitule`, `intitulé`, `rubrique`, `libellé`, `designation` ;
//  - détection des colonnes ANNÉE (en-têtes type "2025", "31/12/2025",
//    "Exercice N", "N") ; si plusieurs années présentes, on prend la colonne
//    de l'année LA PLUS RÉCENTE (= exercice N) plutôt que la dernière colonne
//    du tableau (qui est N-1 dans une présentation Poste|N|N-1) ;
//  - fallback "premier numérique après le label" (au lieu de "dernier
//    numérique de la ligne" qui tombait sur N-1) ;
//  - parseAmount strict (cf. parseStrictAmount) qui rejette les chaînes
//    mêlant texte et chiffres (sous-titres "liasse fiscale 2050 SIREN ..." →
//    plus de nombre 3e20 silencieux).
//
// Cette couche n'agrège PAS ligne à ligne — elle stocke `byLabel[label] =
// amount` et délègue le mapping vers `MappedFinancialData` au mapper.

import { createEmptyRawAnalysisData } from "@/services/mapping/financialDataMapper";
import { parseStrictAmount } from "@/services/parsers/labelMatcher";
import type { ParsedMetric, RawAnalysisData } from "@/types/analysis";

const METRIC_TO_VARIABLE_CODE: Record<string, string> = {
  revenue: "total_prod_expl",
  expenses: "total_charges_expl",
  payroll: "salaires",
  treasury: "dispo",
  receivables: "creances",
  payables: "fournisseurs",
  inventory: "total_stocks",
};

interface ColumnIndex {
  label?: number;
  code?: number;
  variableCode?: number;
  value?: number;
  brut?: number;
  amort?: number;
  net?: number;
  /** Colonnes annuelles détectées (en-tête type "2025") triées par année desc. */
  yearColumns?: Array<{ index: number; year: number }>;
}

export function extractRawDataFromSheetRows(rows: unknown[][]): RawAnalysisData {
  const rawData = createEmptyRawAnalysisData();
  const headerIndex = findHeaderIndex(rows);
  const hasHeader = headerIndex !== -1;

  const columnIndex: ColumnIndex = hasHeader
    ? detectColumnIndex(rows[headerIndex] as unknown[])
    : detectColumnIndex([]);
  const startRow = hasHeader ? headerIndex + 1 : 0;

  // Colonne N préférentielle : la plus récente parmi les colonnes années.
  const preferredYearColumnIndex =
    columnIndex.yearColumns && columnIndex.yearColumns.length > 0
      ? columnIndex.yearColumns[0]!.index
      : undefined;

  for (let rowIndex = startRow; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex] as unknown[];
    if (!Array.isArray(row) || row.length === 0) continue;

    const netAmount = detectIndexedAmount(row, columnIndex.net);
    const valueAmount = detectIndexedAmount(row, columnIndex.value);
    const brutAmount = detectIndexedAmount(row, columnIndex.brut);
    const amortAmount = detectIndexedAmount(row, columnIndex.amort);
    const yearAmount = detectIndexedAmount(row, preferredYearColumnIndex);
    // Ordre de priorité : net > value (colonne valeur/montant nommée) >
    // colonne année N préférée > fallback first-numeric. brut/amort restent
    // des fallbacks ultimes (cas des liasses avec colonnes Brut/Amort/Net).
    const amount =
      netAmount ?? valueAmount ?? yearAmount ?? detectAmount(row, columnIndex.value);
    const amountForRow = amount ?? brutAmount ?? amortAmount;

    if (amountForRow === null) continue;

    const variableCandidate = getCellValue(row, columnIndex.variableCode);
    const variableCode = toVariableCode(variableCandidate);
    if (variableCode) {
      rawData.byVariableCode[variableCode] = amountForRow;
      setIfNumber(rawData.byVariableCode, `${variableCode}_brut`, brutAmount);
      setIfNumber(rawData.byVariableCode, `${variableCode}_amort`, amortAmount);
      setIfNumber(rawData.byVariableCode, `${variableCode}_net`, netAmount ?? amount);
    }

    const codeCandidate = getCellValue(row, columnIndex.code);
    const lineCodes = extractLineCodes(codeCandidate);
    lineCodes.forEach((lineCode) => {
      rawData.byLineCode[lineCode] = amountForRow;
    });

    const labelCandidate = getCellValue(row, columnIndex.label) ?? row[0];
    const label = toNormalizedLabel(labelCandidate);
    if (label) {
      rawData.byLabel[label] = amountForRow;
    }
  }

  return rawData;
}

export function mergeRawDataForSheets(items: RawAnalysisData[]): RawAnalysisData {
  const merged = createEmptyRawAnalysisData();
  items.forEach((item) => {
    mergeMaps(merged.byVariableCode, item.byVariableCode);
    mergeMaps(merged.byLineCode, item.byLineCode);
    mergeMaps(merged.byLabel, item.byLabel);
  });
  return merged;
}

export function buildRawDataFromMetrics(metrics: ParsedMetric[]): RawAnalysisData {
  const rawData = createEmptyRawAnalysisData();
  metrics.forEach((metric) => {
    const variableCode = METRIC_TO_VARIABLE_CODE[metric.key];
    if (!variableCode) return;
    rawData.byVariableCode[variableCode] = metric.value;
  });
  return rawData;
}

// ─── Détection d'en-tête & de colonnes ────────────────────────────────────

/**
 * Trouve la ligne d'en-tête. Reconnaissance élargie : on accepte les
 * en-têtes type liasse fiscale ("Code/Variable/Valeur/Net") MAIS AUSSI les
 * tableaux de gestion ("Poste/2025/2024", "Rubrique/Intitulé/Montant"…).
 *
 * Une row compte comme en-tête si l'une de ses cellules contient l'un de ces
 * mots-clés OU si elle contient au moins une année (20xx) avec à côté un
 * libellé texte (motif "Poste | 2025 | 2024").
 */
function findHeaderIndex(rows: unknown[][]): number {
  const HEADER_KEYWORDS = [
    "code",
    "variable",
    "valeur",
    "montant",
    "libelle",
    "libellé",
    "poste",
    "intitule",
    "intitulé",
    "rubrique",
    "designation",
    "désignation",
    "exercice",
  ];

  for (let rowIndex = 0; rowIndex < Math.min(20, rows.length); rowIndex += 1) {
    const row = rows[rowIndex] as unknown[];
    if (!Array.isArray(row)) continue;
    const normalizedCells = row.map((cell) => normalizeText(String(cell ?? "")));
    if (HEADER_KEYWORDS.some((keyword) => normalizedCells.some((cell) => cell.includes(keyword)))) {
      return rowIndex;
    }
    // Pattern "Label | 2025 | 2024" : une cellule texte + au moins une cellule
    // année. Reconnu comme en-tête.
    const hasYearCell = row.some((cell) => isYearLikeCell(cell));
    const hasTextCell = row.some((cell) => typeof cell === "string" && /[A-Za-zÀ-ſ]/.test(cell));
    if (hasYearCell && hasTextCell) return rowIndex;
  }
  return -1;
}

function detectColumnIndex(headerRow: unknown[]): ColumnIndex {
  const index: ColumnIndex = {};
  const yearColumns: Array<{ index: number; year: number }> = [];

  headerRow.forEach((cell, currentIndex) => {
    const raw = String(cell ?? "");
    const value = normalizeText(raw);
    const isVariableColumn = value.includes("variable");
    if (
      value.includes("libelle") ||
      value.includes("source") ||
      value.includes("poste") ||
      value.includes("intitule") ||
      value.includes("rubrique") ||
      value.includes("designation")
    ) {
      index.label = currentIndex;
    }
    if (isVariableColumn) {
      index.variableCode = currentIndex;
    }
    if ((value === "code" || value.startsWith("code ")) && !isVariableColumn) {
      index.code = currentIndex;
    }
    if (value.includes("valeur") || value.includes("montant") || value.includes("balance")) {
      index.value = currentIndex;
    }
    if (value.includes("brut")) {
      index.brut = currentIndex;
    }
    if (value.includes("amort")) {
      index.amort = currentIndex;
    }
    if (value === "net" || value.endsWith(" net")) {
      index.net = currentIndex;
    }

    // Colonne année : header est un entier 20xx, ou une chaîne contenant
    // "20xx" (ex: "2025", "Exercice 2025", "31/12/2025"). On prend la première
    // année trouvée dans la chaîne.
    const yearMatch = raw.match(/\b(20\d{2})\b/);
    if (yearMatch) {
      const year = Number(yearMatch[1]);
      if (year >= 2000 && year <= 2099) {
        yearColumns.push({ index: currentIndex, year });
      }
    } else if (typeof cell === "number" && Number.isInteger(cell) && cell >= 2000 && cell <= 2099) {
      yearColumns.push({ index: currentIndex, year: cell });
    }
  });

  if (yearColumns.length > 0) {
    // Trie par année desc → la plus récente (= N) en tête.
    yearColumns.sort((a, b) => b.year - a.year);
    index.yearColumns = yearColumns;
  }

  return index;
}

// ─── Extraction de montants ───────────────────────────────────────────────

function detectIndexedAmount(row: unknown[], valueIndex?: number): number | null {
  if (typeof valueIndex !== "number") return null;
  return parseStrictAmount(row[valueIndex]);
}

/** Fallback "premier numérique après le label". Anciennement on prenait le
 *  DERNIER numérique de la ligne, ce qui tombait systématiquement sur N-1
 *  dans une présentation "Poste|N|N-1" (cf. AUDIT §2.4). */
function detectAmount(row: unknown[], valueIndex?: number): number | null {
  if (typeof valueIndex === "number") {
    const parsed = parseStrictAmount(row[valueIndex]);
    if (parsed !== null) return parsed;
  }
  for (const cell of row) {
    const parsed = parseStrictAmount(cell);
    if (parsed === null) continue;
    if (isYearLikeCell(parsed)) continue;
    return parsed;
  }
  return null;
}

function getCellValue(row: unknown[], index?: number): unknown {
  if (typeof index !== "number" || index < 0 || index >= row.length) return undefined;
  return row[index];
}

function extractLineCodes(value: unknown): string[] {
  if (typeof value !== "string" && typeof value !== "number") return [];
  const normalized = String(value);
  const matches = normalized.match(/\b\d{2,3}\b/g) ?? [];
  return Array.from(new Set(matches.map((item) => item.padStart(3, "0"))));
}

function toVariableCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = normalizeText(value).replace(/[^a-z0-9_]/g, "");
  return normalized.length > 0 ? normalized : null;
}

function toNormalizedLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = normalizeText(value).trim();
  return normalized.length > 0 ? normalized : null;
}

function setIfNumber(target: Record<string, number>, key: string, value: number | null) {
  if (value === null || !Number.isFinite(value)) return;
  target[key] = value;
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function mergeMaps(target: Record<string, number>, source: Record<string, number>) {
  Object.entries(source).forEach(([key, value]) => {
    target[key] = (target[key] ?? 0) + value;
  });
}

function isYearLikeCell(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 2000 && value <= 2099;
  }
  if (typeof value === "string") {
    return /^20\d{2}$/.test(value.trim());
  }
  return false;
}
