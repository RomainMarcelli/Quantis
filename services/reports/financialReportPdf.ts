// File: services/reports/financialReportPdf.ts
// Role: orchestre la génération d'un rapport (PDF ou Word) financier
// modulaire. Le payload (synthèse 8 pages OU dashboard dynamique) est
// sérialisé en JSON et envoyé sur stdin à un script Python — le binaire
// (PDF ou DOCX) arrive sur stdout.
//
// Format = "pdf" → financial_report.py (reportlab)
// Format = "docx" → financial_report_docx.py (python-docx)

import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import type { AnalysisRecord } from "@/types/analysis";
import {
  buildSyntheseReportPayload,
  type CompanyInfo,
  type SyntheseReportPayload,
} from "@/services/reports/buildSyntheseReportPayload";
import type { DashboardLayout } from "@/types/dashboard";

export type ReportFormat = "pdf" | "docx";

// Résolution robuste du binaire Python. `PYTHON_BIN` (env) prime si fourni,
// sinon on sonde une liste de candidats et on garde le premier qui répond à
// `--version`. Indispensable sous Windows où `python3`/`python` peuvent être
// absents du PATH alors que le launcher `py` est présent (sinon spawn ENOENT
// → 500 « Échec de la génération du rapport »).
let resolvedPythonBin: string | null = null;

function resolvePythonBin(): string {
  if (resolvedPythonBin) return resolvedPythonBin;

  const candidates = process.env.PYTHON_BIN
    ? [process.env.PYTHON_BIN]
    : process.platform === "win32"
      ? ["py", "python", "python3"]
      : ["python3", "python"];

  for (const candidate of candidates) {
    try {
      const probe = spawnSync(candidate, ["--version"], { stdio: "ignore" });
      if (!probe.error && probe.status === 0) {
        resolvedPythonBin = candidate;
        return candidate;
      }
    } catch {
      // Candidat indisponible — on essaie le suivant.
    }
  }

  // Aucun candidat trouvé : on retombe sur le 1er (l'erreur de spawn remontera
  // un message explicite « Failed to spawn ... »).
  resolvedPythonBin = candidates[0];
  return resolvedPythonBin;
}

const SCRIPT_PDF = path.join(process.cwd(), "services", "reports", "python", "financial_report.py");
const SCRIPT_DOCX = path.join(process.cwd(), "services", "reports", "python", "financial_report_docx.py");
const LOGO_PATH = path.join(process.cwd(), "public", "images", "Logo", "vyzor_ribbon_v3.png");
const SUBPROCESS_TIMEOUT_MS = 30_000;

export const REPORT_MIME: Record<ReportFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export const REPORT_EXTENSION: Record<ReportFormat, string> = {
  pdf: "pdf",
  docx: "docx",
};

// ─── Spawn Python ───────────────────────────────────────────────────────────

function runPython(payload: object, format: ReportFormat): Promise<Buffer> {
  const scriptPath = format === "docx" ? SCRIPT_DOCX : SCRIPT_PDF;
  // Magic bytes pour valider la sortie : %PDF- pour PDF, PK\x03\x04 (zip) pour DOCX.
  const expectedMagic = format === "docx" ? "PK\x03\x04" : "%PDF-";

  const pythonBin = resolvePythonBin();

  return new Promise((resolve, reject) => {
    const proc = spawn(pythonBin, [scriptPath], { stdio: ["pipe", "pipe", "pipe"] });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    proc.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    proc.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error(`Python report generation timed out after ${SUBPROCESS_TIMEOUT_MS}ms`));
    }, SUBPROCESS_TIMEOUT_MS);

    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to spawn ${pythonBin}: ${err.message}`));
    });

    proc.on("close", (code) => {
      clearTimeout(timer);
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      if (code !== 0) {
        reject(new Error(`Python report process exited with code ${code}. Stderr: ${stderr.slice(0, 800)}`));
        return;
      }
      const buf = Buffer.concat(stdoutChunks);
      if (buf.length === 0) {
        reject(new Error("Python produced no output"));
        return;
      }
      if (buf.slice(0, expectedMagic.length).toString("binary") !== expectedMagic) {
        reject(new Error(`Python output does not match expected ${format} magic. Stderr: ${stderr.slice(0, 500)}`));
        return;
      }
      resolve(buf);
    });

    proc.stdin.write(JSON.stringify(payload), "utf8");
    proc.stdin.end();
  });
}

// ─── API publique ───────────────────────────────────────────────────────────

export type GenerateOptions = {
  companyName: string;
  companyInfo?: CompanyInfo;
  /** Layout synthèse de l'utilisateur — pour reproduire ses widgets KPI dans
   *  la grille "Indicateurs clés" du rapport. Null = layout par défaut. */
  syntheseLayout?: DashboardLayout | null;
  /**
   * Layouts des 4 onglets dashboard catégorisés. Servent à reproduire dans
   * le PDF EXACTEMENT les KPIs que l'utilisateur a placés sur ses dashboards
   * (Création de valeur / Investissement / Financement / Rentabilité). Si
   * un layout est null, fallback sur un set par défaut côté builder.
   */
  valueCreationLayout?: DashboardLayout | null;
  investmentLayout?: DashboardLayout | null;
  financingLayout?: DashboardLayout | null;
  rentabilityLayout?: DashboardLayout | null;
  /** Format de sortie (PDF par défaut). */
  format?: ReportFormat;
};

/**
 * Génère le rapport mode "synthèse" (8 pages fixes), au format PDF ou DOCX.
 */
export async function generateFinancialReportPdf(
  analysis: AnalysisRecord,
  options: GenerateOptions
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
  const buffer = await runPython(payload, format);
  return { buffer, format };
}

/**
 * Génère le rapport mode "dashboard" — cover + sommaire + une section
 * par tableau de bord sélectionné. Le payload est construit à part par
 * l'appelant (le service ne connaît pas le format des widgets).
 */
export async function generateDashboardReportPdf(
  payload: object,
  format: ReportFormat = "pdf",
): Promise<{ buffer: Buffer; format: ReportFormat }> {
  const buffer = await runPython(payload, format);
  return { buffer, format };
}

/**
 * Génère le rapport mode "statement" — cover + sommaire + bilan (actif +
 * passif) OU compte de résultat. Variante allégée pour la page États
 * financiers : pas de synthèse Vyzor, pas de pages d'analyse.
 */
export async function generateStatementReportPdf(
  payload: object,
  format: ReportFormat = "pdf",
): Promise<{ buffer: Buffer; format: ReportFormat }> {
  const buffer = await runPython(payload, format);
  return { buffer, format };
}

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
