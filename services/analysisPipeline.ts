import { computeKpis } from "@/services/kpiEngine";
import { calculateVyzorScore } from "@/lib/vyzorScore";
import {
  applyLegacyFinancialFactsToMappedData,
  mapMappedDataToFinancialFacts,
  mapRawDataToMappedFinancialData,
  mergeRawAnalysisData
} from "@/services/mapping/financialDataMapper";
import { parseUploadedFile, type UploadedBinaryFile } from "@/services/parsers/fileParser";
import { mergeFinancialFacts } from "@/services/parsers/financialFactsExtractor";
import type { AnalysisDraft, FinancialFacts, MappedFinancialData, ParsedFileData } from "@/types/analysis";
import { extractFinancialPages } from "@/services/pdf-analysis/pdfPageExtractor";
import { processPdfWithDocumentAI } from "@/services/documentAI";
import { analyzeFinancialDocument } from "@/services/pdfAnalysis";
import { mapParsedFinancialDataToMappedFinancialData } from "@/services/mapping/parsedFinancialDataBridge";
import { mapLlmDataToMappedFinancialData } from "@/services/pdf-analysis/llmDataMapper";
import { extractFinancialsFromPdf } from "@/services/pdf-analysis/claudeVisionExtractor";
import { parseFec } from "@/services/parsers/fecParser";
import { extractFiscalYearFromText } from "@/services/parsers/fiscalYearExtractor";
import { sanitizeMappedData } from "@/services/kpiSanitizer";
import { validateDocumentConformity, type ConformityVerdict } from "@/services/documentConformity";
import { aggregateEntriesToParsedFinancialData } from "@/services/integrations/aggregations/pcgAggregator";
import { buildDailyAccounting } from "@/services/integrations/aggregations/dailyAccountingBuilder";
import { buildBalanceSheetSnapshot } from "@/services/integrations/aggregations/balanceSheetSnapshotBuilder";
import type {
  AccountingEntry,
  BalanceSheetSnapshot,
  DailyAccountingEntry,
  NormalizedTrialBalanceEntry,
} from "@/types/connectors";

/**
 * Erreur levée quand un document uploadé n'est pas un compte social réel
 * (prévisionnel, business plan, document hors sujet). Portée par la route
 * /api/analyses → renvoie un 422 structuré (et non un 500). Contournable via
 * le flag `force` (l'utilisateur confirme "Analyser quand même").
 */
export class DocumentNotConformError extends Error {
  readonly verdict: ConformityVerdict;
  constructor(verdict: ConformityVerdict) {
    super(verdict.reason ?? "Document non conforme.");
    this.name = "DocumentNotConformError";
    this.verdict = verdict;
  }
}

export async function runAnalysisPipeline(params: {
  userId: string;
  folderName: string;
  // D3 — dossier ciblé : scope multi-tenant de l'analyse produite.
  companyId?: string;
  files: UploadedBinaryFile[];
  /** Si true, on saute la validation de conformité (forçage utilisateur). */
  force?: boolean;
  uploadContext?: {
    companySize?: string | null;
    sector?: string | null;
    source?: "dashboard" | "analysis" | "upload" | "manual";
  };
}): Promise<AnalysisDraft> {
  const pdfFiles = params.files.filter((f) => f.type === "pdf");
  const fecFiles = params.files.filter((f) => f.type === "fec");
  const nonPdfFiles = params.files.filter((f) => f.type !== "pdf" && f.type !== "fec");

  // ─── Branche FEC : parser unifié → mêmes agrégateurs que Pennylane/MyUnisoft/Odoo ──
  // Si un fichier FEC est présent, on bypass complètement le pipeline statique et
  // on rejoue exactement la chaîne `buildAndPersistAnalysisFromSync` (sans Firestore) :
  //   FEC → AccountingEntry[] + trialBalance → pcgAggregator → mappedData → KPI
  //                                          → buildDailyAccounting
  //                                          → buildBalanceSheetSnapshot
  // Résultat : un FEC produit le MÊME schéma qu'un sync Pennylane (dailyAccounting +
  // balanceSheetSnapshot + 2033-SD codes), donc le front consomme un seul format.
  if (fecFiles.length > 0) {
    return runFecPipeline(params, fecFiles);
  }

  let documentAiMappedData: MappedFinancialData | null = null;
  let documentAiParsedFileData: ParsedFileData | null = null;
  let parserVersion: "v1" | "v2" = "v1";
  let extractedRawText = "";
  let v2FiscalYear: number | null = null;
  // Signaux de classification (Partie 1 — Claude Vision). Hoistés hors du bloc
  // ANTHROPIC_API_KEY pour être disponibles au point de validation plus bas.
  let documentType: string | null = null;
  let documentTypeConfidence: number | null = null;

  if (pdfFiles.length > 0) {
    const pdfFile = pdfFiles[0]!;
    const pdfBuffer = Buffer.from(pdfFile.buffer);

    // ─── V2 : Claude Vision lit directement le PDF ────────────────────
    if (process.env.ANTHROPIC_API_KEY) {
      try {
        console.log(`[Pipeline] V2 Claude Vision — ${pdfFile.name}`);
        const visionResult = await extractFinancialsFromPdf(pdfBuffer, pdfFile.name);

        // Classification de conformité — disponible même si le score
        // d'extraction est trop bas pour adopter le V2 (la nature du document
        // est indépendante de la qualité d'extraction des chiffres).
        documentType = visionResult.documentType ?? null;
        documentTypeConfidence = visionResult.documentTypeConfidence ?? null;

        if (visionResult.success && visionResult.data && visionResult.confidenceScore >= 0.4) {
          documentAiMappedData = mapLlmDataToMappedFinancialData(visionResult.data);
          parserVersion = "v2";
          v2FiscalYear = visionResult.fiscalYear;
          console.log(`[V2] Adopté — parserVersion: v2 — fiscalYear: ${v2FiscalYear}`);
        } else {
          console.warn(`[V2] Rejeté — score: ${visionResult.confidenceScore.toFixed(2)} → fallback V1`);
        }
      } catch (v2Error) {
        console.warn("[V2] Exception → fallback V1:", v2Error instanceof Error ? v2Error.message : "unknown");
      }
    }

    // ─── V1 FALLBACK : Document AI + parser manuel ────────────────────
    if (!documentAiMappedData) {
      try {
        console.log("[Parser V1] Fallback activé");
        const pageExtraction = await extractFinancialPages(pdfBuffer);
        const extraction = await processPdfWithDocumentAI({
          pdfBuffer: pageExtraction.buffer,
          fileName: pdfFile.name,
          mimeType: pdfFile.mimeType,
          imagelessMode: pageExtraction.imagelessMode
        });
        extractedRawText = extraction.rawText;

        const analysis = analyzeFinancialDocument(extraction);
        documentAiMappedData = mapParsedFinancialDataToMappedFinancialData(analysis.parsedFinancialData);
        parserVersion = "v1";
      } catch (v1Error) {
        console.warn("[Parser V1] Failed:", v1Error instanceof Error ? v1Error.message : "unknown");
      }
    }

    // ─── Metadata pour ParsedFileData (uniquement si extraction réussie) ──
    if (documentAiMappedData) {
      documentAiParsedFileData = {
        fileName: pdfFile.name,
        fileType: "pdf",
        extractedAt: new Date().toISOString(),
        fiscalYear: v2FiscalYear ?? inferFiscalYearFromMappedData(documentAiMappedData) ?? inferFiscalYearFromText(extractedRawText),
        metrics: [],
        previewRows: [{
          pages: 0,
          textSample: "",
          revenue: null,
          expenses: null,
          treasury: null
        }],
        rawData: { byVariableCode: {}, byLineCode: {}, byLabel: {} }
      };
    }
  }

  const fallbackFiles = documentAiParsedFileData ? nonPdfFiles : params.files;
  const fallbackParsedData = await Promise.all(
    fallbackFiles.map((file) => parseUploadedFile(file))
  );

  const parsedData: ParsedFileData[] = [
    ...(documentAiParsedFileData ? [documentAiParsedFileData] : []),
    ...fallbackParsedData
  ];

  const rawData = mergeRawAnalysisData(parsedData.map((item) => item.rawData));
  const legacyFacts = mergeFinancialFacts(parsedData.map((item) => mapParsedDataToFacts(item)));

  const rawMappedData = documentAiMappedData
    ?? applyLegacyFinancialFactsToMappedData(
      mapRawDataToMappedFinancialData(rawData),
      legacyFacts
    );

  // Garde-fou : neutralise les valeurs > 10¹² € qui peuvent venir d'un parsing
  // PDF foireux (concaténation de colonnes, séparateur de milliers mal lu).
  // Mieux vaut un null qu'une donnée fausse qui pollue tous les KPI en aval.
  const { sanitized: mappedData, warnings: sanitizationWarnings } = sanitizeMappedData(rawMappedData);
  if (sanitizationWarnings.length > 0) {
    console.warn(
      `[analysisPipeline] mappedData sanitization: ${sanitizationWarnings.length} field(s) rejected`,
      sanitizationWarnings
    );
  }

  // ─── Validation de conformité (avant tout calcul KPI) ─────────────────
  // Bloque les prévisionnels / business plans / docs hors sujet, sauf si
  // l'utilisateur a explicitement forcé (force=true).
  {
    const validationFiscalYear =
      v2FiscalYear ??
      (() => {
        const ys = parsedData
          .map((item) => item.fiscalYear)
          .filter((y): y is number => y !== null && y <= 2030);
        return ys.length > 0 ? Math.max(...ys) : null;
      })();
    // Texte de conformité = texte PDF V1 (Document AI) + texte des autres
    // parsers (Excel/CSV : noms d'onglets + libellés de cellules). Sans ça, un
    // business plan Excel passait faute de signal lexical (le Signal A Claude
    // ne couvre que le PDF Vision).
    const conformityRawText = [
      extractedRawText,
      ...parsedData.map((item) => item.rawText ?? ""),
    ]
      .filter((t) => t.trim().length > 0)
      .join("\n");
    const verdict = validateDocumentConformity({
      documentType: documentType ?? undefined,
      documentTypeConfidence: documentTypeConfidence ?? undefined,
      rawText: conformityRawText,
      mappedData,
      fiscalYear: validationFiscalYear ?? undefined,
    });
    if (!verdict.ok) {
      if (params.force) {
        console.warn(
          `[analysisPipeline] Document non conforme FORCÉ par l'utilisateur — type=${verdict.detectedType} signals=[${verdict.signals.join(", ")}]`
        );
      } else {
        console.warn(
          `[analysisPipeline] Document bloqué (non conforme) — type=${verdict.detectedType} signals=[${verdict.signals.join(", ")}]`
        );
        throw new DocumentNotConformError(verdict);
      }
    }
  }

  const kpis = computeKpis(mappedData);
  const quantisScore = calculateVyzorScore(kpis);
  const facts = mapMappedDataToFinancialFacts(mappedData);

  const candidateYears = parsedData
    .map((item) => item.fiscalYear)
    .filter((year): year is number => year !== null && year <= 2030);
  const fiscalYear = candidateYears.length > 0 ? Math.max(...candidateYears) : null;

  // Bornes de période pour le sourceMetadata — l'upload statique n'a pas de
  // période réelle (un PDF/Excel = un point dans le temps), on prend les
  // bornes de l'année fiscale détectée si disponible, sinon des fallbacks
  // raisonnables. C'est juste de la metadata informative — les KPI sont
  // calculés à partir de mappedData, pas de ces bornes.
  const periodStart = fiscalYear
    ? new Date(`${fiscalYear}-01-01T00:00:00.000Z`)
    : new Date(`${new Date().getUTCFullYear()}-01-01T00:00:00.000Z`);
  const periodEnd = fiscalYear
    ? new Date(`${fiscalYear}-12-31T23:59:59.999Z`)
    : new Date();

  return {
    userId: params.userId,
    companyId: params.companyId,
    folderName: params.folderName,
    createdAt: new Date().toISOString(),
    fiscalYear,
    sourceFiles: params.files.map((file) => ({
      name: file.name,
      mimeType: file.mimeType,
      size: file.size,
      type: file.type
    })),
    parsedData,
    rawData,
    mappedData,
    financialFacts: facts,
    kpis,
    quantisScore,
    uploadContext: {
      companySize: params.uploadContext?.companySize?.trim() || null,
      sector: params.uploadContext?.sector?.trim() || null,
      source: params.uploadContext?.source ?? "dashboard"
    },
    parserVersion,
    // Pose le `sourceMetadata` même pour les uploads statiques (PDF / Excel),
    // sinon `resolveCurrentAnalysisForSource("fec", …)` rejette l'analyse
    // (provider undefined) et /synthese affiche "Aucune synthèse" malgré
    // l'upload réussi. `provider: "upload"` est explicitement matché par
    // `lib/source/resolveSourceAnalyses.ts` comme variante de FEC.
    sourceMetadata: {
      type: "static",
      provider: "upload",
      providerSub: null,
      connectionId: null,
      syncedAt: new Date().toISOString(),
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      currency: "EUR"
    }
  };
}

/**
 * Pipeline dédié aux uploads FEC. Recycle exactement les agrégateurs
 * `pcgAggregator` + `dailyAccountingBuilder` + `balanceSheetSnapshotBuilder`
 * utilisés par `buildAndPersistAnalysisFromSync` (Pennylane/MyUnisoft/Odoo) →
 * garantit que la sortie front est identique quelle que soit la source.
 *
 * Différence avec la version dynamique : pas de Firestore, pas de `connectionId`,
 * pas de fetch async — tout est en mémoire à partir du buffer FEC.
 */
async function runFecPipeline(
  params: {
    userId: string;
    folderName: string;
    companyId?: string;
    files: UploadedBinaryFile[];
    force?: boolean;
    uploadContext?: {
      companySize?: string | null;
      sector?: string | null;
      source?: "dashboard" | "analysis" | "upload" | "manual";
    };
  },
  fecFiles: UploadedBinaryFile[]
): Promise<AnalysisDraft> {
  // 1. Parser tous les FEC fournis (cas multi-exercices) et concaténer les écritures.
  const allEntries: AccountingEntry[] = [];
  const allTrialBalance: NormalizedTrialBalanceEntry[] = [];
  let minPeriodStart: string | null = null;
  let maxPeriodEnd: string | null = null;

  for (const file of fecFiles) {
    const text = file.buffer.toString("utf8");
    const parsed = parseFec(text, file.name);
    allEntries.push(...parsed.entries);
    allTrialBalance.push(...parsed.trialBalance);
    if (!minPeriodStart || parsed.periodStart < minPeriodStart) minPeriodStart = parsed.periodStart;
    if (!maxPeriodEnd || parsed.periodEnd > maxPeriodEnd) maxPeriodEnd = parsed.periodEnd;
  }

  const periodStart = new Date(`${minPeriodStart ?? new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const periodEnd = new Date(`${maxPeriodEnd ?? new Date().toISOString().slice(0, 10)}T23:59:59.999Z`);
  const previousPeriodStart = new Date(periodStart);
  const periodLengthMs = periodEnd.getTime() - periodStart.getTime();
  previousPeriodStart.setTime(periodStart.getTime() - periodLengthMs);
  const previousPeriodEnd = new Date(periodStart.getTime() - 1);

  // 2. ParsedFinancialData via pcgAggregator (même que Pennylane fallback).
  const parsedFinancialData = aggregateEntriesToParsedFinancialData(allEntries, {
    periodStart,
    periodEnd,
    previousPeriodStart,
    previousPeriodEnd,
  });

  // 3. mappedData → KPI → score (avec garde-fou aberrantes, même si un FEC
  // bien formé ne devrait jamais le déclencher — défense en profondeur).
  const rawMappedData = mapParsedFinancialDataToMappedFinancialData(parsedFinancialData);
  const { sanitized: mappedData, warnings: sanitizationWarnings } = sanitizeMappedData(rawMappedData);
  if (sanitizationWarnings.length > 0) {
    console.warn(
      `[analysisPipeline:fec] mappedData sanitization: ${sanitizationWarnings.length} field(s) rejected`,
      sanitizationWarnings
    );
  }
  // Validation de conformité — un FEC est par nature un grand-livre réel
  // (faible risque de prévisionnel), mais on applique le même garde-fou par
  // cohérence (défense en profondeur). Pas de texte/classification Claude ici
  // → seuls les signaux structurels (année future) peuvent jouer.
  {
    const fecFiscalYear = periodEnd.getFullYear();
    const verdict = validateDocumentConformity({ mappedData, fiscalYear: fecFiscalYear });
    if (!verdict.ok) {
      if (params.force) {
        console.warn(
          `[analysisPipeline:fec] Document non conforme FORCÉ — type=${verdict.detectedType} signals=[${verdict.signals.join(", ")}]`
        );
      } else {
        console.warn(
          `[analysisPipeline:fec] Document bloqué (non conforme) — type=${verdict.detectedType} signals=[${verdict.signals.join(", ")}]`
        );
        throw new DocumentNotConformError(verdict);
      }
    }
  }

  const kpis = computeKpis(mappedData);
  const quantisScore = calculateVyzorScore(kpis);
  const facts = mapMappedDataToFinancialFacts(mappedData);

  // 4. Format unifié front (matière première).
  const dailyAccounting: DailyAccountingEntry[] = buildDailyAccounting(allEntries);
  const balanceSheetSnapshot: BalanceSheetSnapshot | null =
    allTrialBalance.length > 0
      ? buildBalanceSheetSnapshot(
          allTrialBalance,
          periodEnd.toISOString().slice(0, 10),
          periodStart.toISOString().slice(0, 10)
        )
      : null;

  const fiscalYear = periodEnd.getFullYear();

  return {
    userId: params.userId,
    companyId: params.companyId,
    folderName: params.folderName,
    createdAt: new Date().toISOString(),
    fiscalYear,
    sourceFiles: params.files.map((file) => ({
      name: file.name,
      mimeType: file.mimeType,
      size: file.size,
      type: file.type,
    })),
    parsedData: [],
    rawData: { byVariableCode: {}, byLineCode: {}, byLabel: {} },
    mappedData,
    financialFacts: facts,
    kpis,
    quantisScore,
    uploadContext: {
      companySize: params.uploadContext?.companySize?.trim() || null,
      sector: params.uploadContext?.sector?.trim() || null,
      source: params.uploadContext?.source ?? "upload",
    },
    parserVersion: "v2",
    sourceMetadata: {
      type: "dynamic",
      provider: "fec",
      providerSub: null,
      connectionId: null,
      syncedAt: new Date().toISOString(),
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      currency: "EUR",
    },
    dailyAccounting,
    balanceSheetSnapshot,
  };
}

function mapParsedDataToFacts(item: ParsedFileData): FinancialFacts {
  const facts: FinancialFacts = {
    revenue: null, expenses: null, payroll: null,
    treasury: null, receivables: null, payables: null, inventory: null
  };
  item.metrics.forEach((metric) => { facts[metric.key] = metric.value; });
  return facts;
}

function inferFiscalYearFromText(rawText: string): number | null {
  // Délégation au helper central : il priorise les dates de clôture explicites
  // et exclut les numéros de formulaires Cerfa (2050, 2051, 2052, 2053, 2033,
  // 2065…) qu'une regex naïve /20\d{2}/ prenait pour des années.
  return extractFiscalYearFromText(rawText);
}

function inferFiscalYearFromMappedData(mapped: MappedFinancialData | null): number | null {
  if (!mapped?.n) return null;
  const year = mapped.n;
  return year >= 2015 && year <= new Date().getFullYear() + 1 ? year : null;
}
