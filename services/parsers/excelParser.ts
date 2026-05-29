import * as XLSX from "xlsx";
import { extractFinancialFactsFromRows } from "@/services/parsers/financialFactsExtractor";
import { extractRawDataFromSheetRows, mergeRawDataForSheets } from "@/services/parsers/rawDataExtractor";
import type { ParsedFileData } from "@/types/analysis";

export function parseExcelBuffer(buffer: Buffer, fileName: string): ParsedFileData {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const sheetNames = workbook.SheetNames;

  if (!sheetNames[0]) {
    return emptyParsedData(fileName, "excel");
  }

  const sheetRecords = sheetNames.map((sheetName) =>
    XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], {
      defval: null
    })
  );
  const rows = sheetRecords.flat();

  const sheetRowsBySheet = sheetNames.map((sheetName) =>
    XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
      header: 1,
      defval: null
    }) as unknown[][]
  );

  const rawDataBySheet = sheetRowsBySheet.map((sheetRows) =>
    extractRawDataFromSheetRows(sheetRows)
  );

  const previewRows = rows.slice(0, 20).map((row) => sanitizeRow(row));
  const { facts, metrics } = extractFinancialFactsFromRows(rows);

  return {
    fileName,
    fileType: "excel",
    extractedAt: new Date().toISOString(),
    fiscalYear: inferFiscalYear(rows, fileName),
    metrics,
    previewRows: previewRows.length > 0 ? previewRows : [factsToPreviewRow(facts)],
    rawData: mergeRawDataForSheets(rawDataBySheet),
    // Texte brut exploitable pour la validation de conformité (Signal B) :
    // noms de tous les onglets (signal très fort — "Hypothèses"/"Scénario" vs
    // "Bilan"/"Compte de résultat") + libellés texte des cellules.
    rawText: buildExcelRawText(sheetNames, sheetRowsBySheet)
  };
}

/**
 * Concatène en un texte brut exploitable : les noms d'onglets puis tous les
 * libellés texte des cellules. Les noms d'onglets sont préfixés ("[Onglet]
 * ...") car ils constituent un signal quasi-certain (un business plan a des
 * onglets "Hypothèses"/"Scénario Base", un compte social "Bilan"/"Compte de
 * résultat"). Les valeurs purement numériques sont ignorées (bruit).
 */
function buildExcelRawText(sheetNames: string[], sheetRowsBySheet: unknown[][][]): string {
  const parts: string[] = [];

  for (const sheetName of sheetNames) {
    if (sheetName?.trim()) {
      parts.push(`[Onglet] ${sheetName.trim()}`);
    }
  }

  for (const sheetRows of sheetRowsBySheet) {
    for (const row of sheetRows) {
      if (!Array.isArray(row)) {
        continue;
      }
      for (const cell of row) {
        if (typeof cell === "string") {
          const text = cell.trim();
          if (text.length > 0) {
            parts.push(text);
          }
        } else if (typeof cell === "number" && Number.isInteger(cell) && cell >= 2000 && cell <= 2099) {
          // Année probable (en-tête de colonne) — conservée pour la détection
          // de "projection pure" (années futures dominantes, faille ADV3).
          parts.push(String(cell));
        }
      }
    }
  }

  return parts.join("\n");
}

function inferFiscalYear(rows: Record<string, unknown>[], fileName: string): number | null {
  const detectedYears = new Set<number>();

  for (const row of rows.slice(0, 200)) {
    const candidates: unknown[] = [...Object.keys(row), ...Object.values(row)];

    for (const candidate of candidates) {
      const year = extractYear(candidate);
      if (year !== null) {
        detectedYears.add(year);
      }
    }
  }

  const fileNameYear = extractYear(fileName);
  if (fileNameYear !== null) {
    detectedYears.add(fileNameYear);
  }

  if (!detectedYears.size) {
    return null;
  }

  return Math.max(...detectedYears);
}

function extractYear(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const rounded = Math.round(value);
    if (rounded >= 2000 && rounded <= 2099) {
      return rounded;
    }
    return null;
  }

  if (value instanceof Date) {
    const year = value.getUTCFullYear();
    return Number.isFinite(year) ? year : null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const yearMatches = value.match(/20\d{2}/g);
  if (!yearMatches?.length) {
    return null;
  }

  const parsedYears = yearMatches
    .map((item) => Number(item))
    .filter((year) => Number.isFinite(year) && year >= 2000 && year <= 2099);
  if (!parsedYears.length) {
    return null;
  }

  return Math.max(...parsedYears);
}

function sanitizeRow(row: Record<string, unknown>): Record<string, string | number | null> {
  const formatted: Record<string, string | number | null> = {};

  Object.entries(row).forEach(([key, value]) => {
    if (typeof value === "string" || typeof value === "number" || value === null) {
      formatted[key] = value;
      return;
    }
    formatted[key] = String(value);
  });

  return formatted;
}

function factsToPreviewRow(facts: Record<string, number | null>): Record<string, string | number | null> {
  return {
    revenue: facts.revenue,
    expenses: facts.expenses,
    payroll: facts.payroll,
    treasury: facts.treasury,
    receivables: facts.receivables,
    payables: facts.payables,
    inventory: facts.inventory
  };
}

function emptyParsedData(fileName: string, fileType: ParsedFileData["fileType"]): ParsedFileData {
  return {
    fileName,
    fileType,
    extractedAt: new Date().toISOString(),
    fiscalYear: null,
    metrics: [],
    previewRows: [],
    rawData: {
      byVariableCode: {},
      byLineCode: {},
      byLabel: {}
    }
  };
}
