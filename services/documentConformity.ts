// File: services/documentConformity.ts
// Role: valide qu'un document uploadé est bien un COMPTE SOCIAL réel (bilan /
// compte de résultat d'un exercice clos) et non un PRÉVISIONNEL (business plan,
// projection, budget) ou un document hors sujet. Appelé dans le pipeline
// d'analyse APRÈS l'extraction du contenu et AVANT le calcul des KPI
// (cf. claude-code-reports/AUDIT_UPLOAD_PIPELINE.md §5).
//
// Combine 3 couches de signaux :
//   A. Classification Claude Vision (signal principal, gratuit — Partie 1)
//   B. Mots-clés sur le texte brut (couche 2, dispo surtout en V1 Document AI)
//   C. Signaux structurels (couche 1 : année fiscale future)
//
// Philosophie anti-faux-positif : on ne bloque QUE si le faisceau de signaux
// est convaincant. En cas de doute léger, on laisse passer — le mécanisme de
// forçage (force=true) côté pipeline/UI est le filet de sécurité ultime.

import type { MappedFinancialData } from "@/types/analysis";

export type ConformityVerdict = {
  ok: boolean;
  /** Message pédagogique destiné à l'utilisateur (si bloqué). */
  reason?: string;
  /** Type détecté ("previsionnel" | "autre" | ...). */
  detectedType?: string;
  /** Signaux ayant déclenché la décision (debug / log). */
  signals: string[];
  /** Niveau de certitude du blocage (0 → 1). */
  confidence: number;
};

export type ConformityInput = {
  /** Classification renvoyée par Claude Vision (Partie 1). */
  documentType?: string | null;
  documentTypeConfidence?: number | null;
  /** Texte brut extrait (dispo en V1 Document AI ; souvent absent en V2). */
  rawText?: string | null;
  /** Données structurées issues du mapping. */
  mappedData: MappedFinancialData;
  /** Année fiscale détectée. */
  fiscalYear?: number | null;
};

// Marqueurs lexicaux d'un document prévisionnel / business plan. Normalisés
// (minuscule, sans accent) avant comparaison.
const PREVISIONNEL_KEYWORDS: string[] = [
  "previsionnel",
  "business plan",
  "businessplan",
  "projection",
  "projections",
  "hypothese", // couvre "hypothèses"
  "scenario", // couvre "scénario(s)"
  "previsions", // couvre "prévisions"
  "budget previsionnel",
  "churn",
  "arpa",
  "arpu",
  "taux de croissance",
  "plan de financement previsionnel",
  "compte de resultat previsionnel",
  "bilan previsionnel",
];

/** Confidence Claude minimale pour faire confiance à sa classification. */
const CLAUDE_TRUST_THRESHOLD = 0.6;
/** Nombre de mots-clés distincts à partir duquel le texte est jugé prévisionnel. */
const KEYWORD_STRONG_COUNT = 2;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, ""); // retire les diacritiques combinants (accents)
}

/** Détecte des mentions d'années futures projetées (N+1/N+2/N+3, FY2027…). */
function detectFutureYearMarkers(normalizedText: string): string[] {
  const found: string[] = [];
  if (/\bn\s*\+\s*[123]\b/.test(normalizedText)) found.push("N+1/N+2/N+3");
  const currentYear = new Date().getFullYear();
  // "fy2027" / "fy 2027" ou années 20XX strictement futures mentionnées
  const fyMatches = normalizedText.match(/\bfy\s*20\d{2}\b/g) ?? [];
  const futureFy = fyMatches
    .map((m) => parseInt(m.replace(/[^0-9]/g, ""), 10))
    .filter((y) => y > currentYear);
  if (futureFy.length > 0) found.push(`FY future (${[...new Set(futureFy)].join(",")})`);
  return found;
}

export function validateDocumentConformity(input: ConformityInput): ConformityVerdict {
  const signals: string[] = [];
  const currentYear = new Date().getFullYear();

  // ─── Signal A — Classification Claude (principal) ───────────────────────
  const claudeType = input.documentType ?? null;
  const claudeConf = typeof input.documentTypeConfidence === "number" ? input.documentTypeConfidence : null;

  if (claudeType === "previsionnel" && (claudeConf === null || claudeConf >= CLAUDE_TRUST_THRESHOLD)) {
    signals.push(`claude:previsionnel(${claudeConf ?? "n/a"})`);
    return {
      ok: false,
      detectedType: "previsionnel",
      reason: buildPrevisionnelReason(),
      signals,
      confidence: claudeConf ?? 0.7,
    };
  }
  if (claudeType === "autre" && (claudeConf === null || claudeConf >= CLAUDE_TRUST_THRESHOLD)) {
    signals.push(`claude:autre(${claudeConf ?? "n/a"})`);
    return {
      ok: false,
      detectedType: "autre",
      reason: buildAutreReason(),
      signals,
      confidence: claudeConf ?? 0.7,
    };
  }
  // Claude "previsionnel" mais peu sûr → on note le signal sans bloquer seul.
  if (claudeType === "previsionnel") {
    signals.push(`claude:previsionnel-faible(${claudeConf ?? "n/a"})`);
  }

  // ─── Signal B — Mots-clés sur le texte brut (couche 2) ──────────────────
  const normalized = input.rawText ? normalize(input.rawText) : "";
  const matchedKeywords = normalized
    ? PREVISIONNEL_KEYWORDS.filter((kw) => normalized.includes(kw))
    : [];
  if (matchedKeywords.length > 0) {
    signals.push(`keywords:${matchedKeywords.join("|")}`);
  }

  const futureMarkers = normalized ? detectFutureYearMarkers(normalized) : [];
  if (futureMarkers.length > 0) {
    signals.push(`future-years:${futureMarkers.join("|")}`);
  }

  // ─── Signal C — Signaux structurels (couche 1) ──────────────────────────
  const futureFiscalYear = typeof input.fiscalYear === "number" && input.fiscalYear > currentYear;
  if (futureFiscalYear) {
    signals.push(`fiscalYear-future:${input.fiscalYear}`);
  }

  // ─── Décision combinée ──────────────────────────────────────────────────
  // Bloc fort par mots-clés : ≥ 2 marqueurs distincts (texte + années futures).
  const keywordScore = matchedKeywords.length + (futureMarkers.length > 0 ? 1 : 0);
  const claudeLeansPrevisionnel = claudeType === "previsionnel"; // faible confiance ici

  // Cas 1 : faisceau lexical convaincant → bloquer.
  if (keywordScore >= KEYWORD_STRONG_COUNT) {
    return {
      ok: false,
      detectedType: "previsionnel",
      reason: buildPrevisionnelReason(),
      signals,
      confidence: Math.min(0.85, 0.5 + 0.15 * keywordScore),
    };
  }

  // Cas 2 : Claude penche prévisionnel (confiance basse) CONFIRMÉ par ≥ 1
  // marqueur lexical OU une année fiscale future → bloquer (corroboration).
  if (claudeLeansPrevisionnel && (keywordScore >= 1 || futureFiscalYear)) {
    return {
      ok: false,
      detectedType: "previsionnel",
      reason: buildPrevisionnelReason(),
      signals,
      confidence: 0.65,
    };
  }

  // Sinon : on laisse passer (anti-faux-positif). Le forçage reste un filet,
  // mais ici on considère le document comme suffisamment plausible.
  return { ok: true, signals, confidence: 0 };
}

function buildPrevisionnelReason(): string {
  return (
    "Ce document semble être un prévisionnel / business plan (projections, " +
    "hypothèses, années futures), et non des comptes sociaux réels. Vyzor " +
    "analyse les comptes d'un exercice clos (bilan et compte de résultat " +
    "officiels). Importer un prévisionnel fausserait les KPI (CA, EBE, marges…)."
  );
}

function buildAutreReason(): string {
  return (
    "Ce document ne ressemble pas à des comptes sociaux (bilan / compte de " +
    "résultat d'un exercice clos). Vyzor a besoin d'une liasse fiscale ou de " +
    "comptes annuels réels pour calculer des KPI fiables."
  );
}
