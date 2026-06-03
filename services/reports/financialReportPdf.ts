// File: services/reports/financialReportPdf.ts
// Role: orchestre la génération des 3 modes de rapports financiers (synthèse,
// statement, dashboard) au format PDF ou DOCX.
//
// 100 % JS/TS — PDF via @react-pdf/renderer, Word via la lib `docx`. AUCUNE
// dépendance Python ni binaire système, indispensable pour Vercel serverless
// (anciennement : `spawn python3` → ENOENT → 500 en prod).
//
// Les renderers sont importés DYNAMIQUEMENT (bundle splitting + chargés
// uniquement à l'export).

import path from "node:path";
import type { AnalysisRecord } from "@/types/analysis";
import {
  buildSyntheseReportPayload,
  type CompanyInfo,
  type SyntheseReportPayload,
} from "@/services/reports/buildSyntheseReportPayload";
import type { StatementReportPayload } from "@/services/reports/buildStatementReportPayload";
import type { DashboardReportPayload } from "@/services/reports/buildDashboardReportPayload";
import type { DashboardLayout } from "@/types/dashboard";

export type ReportFormat = "pdf" | "docx";

// `logoPath` est conservé pour la signature historique du builder synthèse,
// mais N'EST PAS dessiné par les renderers JS (la marque est le wordmark
// texte « VYZOR » or — comme dans les anciens scripts Python). Inoffensif sur
// Vercel : le chemin n'est jamais lu côté rendu.
const LOGO_PATH = path.join(process.cwd(), "public", "images", "Logo", "vyzor_ribbon_v3.png");

export const REPORT_MIME: Record<ReportFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export const REPORT_EXTENSION: Record<ReportFormat, string> = {
  pdf: "pdf",
  docx: "docx",
};

// ─── Mode SYNTHÈSE ──────────────────────────────────────────────────────────

export type GenerateOptions = {
  companyName: string;
  companyInfo?: CompanyInfo;
  /** Layout synthèse de l'utilisateur — pour reproduire ses widgets KPI dans
   *  la grille "Indicateurs clés" du rapport. Null = layout par défaut. */
  syntheseLayout?: DashboardLayout | null;
  /** Layouts des 4 onglets dashboard catégorisés (création de valeur,
   *  investissement, financement, rentabilité). Null → set par défaut. */
  valueCreationLayout?: DashboardLayout | null;
  investmentLayout?: DashboardLayout | null;
  financingLayout?: DashboardLayout | null;
  rentabilityLayout?: DashboardLayout | null;
  /** Format de sortie (PDF par défaut). */
  format?: ReportFormat;
};

/**
 * Génère le rapport mode "synthèse" (8 pages fixes), au format PDF ou DOCX.
 * Le payload (mêmes données qu'avant) reste construit par
 * `buildSyntheseReportPayload`.
 */
export async function generateFinancialReportPdf(
  analysis: AnalysisRecord,
  options: GenerateOptions,
): Promise<{ buffer: Buffer; format: ReportFormat }> {
  const format: ReportFormat = options.format ?? "pdf";
  const payload: SyntheseReportPayload = buildSyntheseReportPayload(analysis, {
    companyName: options.companyName,
    logoPath: LOGO_PATH,
    companyInfo: options.companyInfo,
    syntheseLayout: options.syntheseLayout ?? null,
    valueCreationLayout: options.valueCreationLayout ?? null,
    investmentLayout: options.investmentLayout ?? null,
    financingLayout: options.financingLayout ?? null,
    rentabilityLayout: options.rentabilityLayout ?? null,
  });

  if (format === "docx") {
    const { renderSyntheseDocx } = await import("@/services/reports/render/syntheseReportDocx");
    return { buffer: await renderSyntheseDocx(payload), format };
  }
  const { renderSynthesePdf } = await import("@/services/reports/render/syntheseReportPdf");
  return { buffer: await renderSynthesePdf(payload), format };
}

// ─── Mode DASHBOARD ─────────────────────────────────────────────────────────

/**
 * Génère le rapport mode "dashboard" — cover + sommaire + une section par
 * tableau de bord sélectionné. Le payload est construit en amont par le
 * caller (la route) via `buildDashboardReportPayload`. 100 % JS/TS.
 */
export async function generateDashboardReportPdf(
  payload: DashboardReportPayload,
  format: ReportFormat = "pdf",
): Promise<{ buffer: Buffer; format: ReportFormat }> {
  if (format === "docx") {
    const { renderDashboardDocx } = await import("@/services/reports/render/dashboardReportDocx");
    return { buffer: await renderDashboardDocx(payload), format };
  }
  const { renderDashboardPdf } = await import("@/services/reports/render/dashboardReportPdf");
  return { buffer: await renderDashboardPdf(payload), format };
}

// ─── Mode STATEMENT ─────────────────────────────────────────────────────────

/**
 * Génère le rapport mode "statement" — cover + sommaire + bilan (actif +
 * passif) OU compte de résultat. Variante allégée pour la page États
 * financiers. 100 % JS/TS.
 */
export async function generateStatementReportPdf(
  payload: StatementReportPayload,
  format: ReportFormat = "pdf",
): Promise<{ buffer: Buffer; format: ReportFormat }> {
  if (format === "docx") {
    const { renderStatementDocx } = await import("@/services/reports/render/statementReportDocx");
    return { buffer: await renderStatementDocx(payload), format };
  }
  const { renderStatementPdf } = await import("@/services/reports/render/statementReportPdf");
  return { buffer: await renderStatementPdf(payload), format };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Nom de fichier suggéré : rapport-financier-YYYY-MM.{pdf|docx}. */
export function suggestReportFilename(analysis: AnalysisRecord, format: ReportFormat = "pdf"): string {
  const meta = analysis.sourceMetadata;
  const ref = meta?.periodEnd ?? analysis.createdAt;
  const ext = REPORT_EXTENSION[format];
  const d = new Date(ref);
  if (Number.isNaN(d.getTime())) return `rapport-financier.${ext}`;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `rapport-financier-${yyyy}-${mm}.${ext}`;
}
