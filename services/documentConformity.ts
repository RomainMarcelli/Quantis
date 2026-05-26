// File: services/documentConformity.ts
// Role: valide qu'un document uploadé est bien un COMPTE SOCIAL réel (bilan /
// compte de résultat d'un exercice clos) et non un PRÉVISIONNEL (business plan,
// projection, budget) ou un document HORS SUJET (résultats électoraux, facture,
// document non financier). Appelé dans le pipeline d'analyse APRÈS l'extraction
// du contenu et AVANT le calcul des KPI (cf. AUDIT_UPLOAD_PIPELINE.md §5).
//
// ─── Logique ALLOWLIST (cf. FIX_CONFORMITY_ALLOWLIST.md) ────────────────────
// On est passé d'une logique "blocklist" (bloquer ce qui ressemble à un
// prévisionnel) à une logique "allowlist" : on n'accepte QUE ce qui présente
// suffisamment de marqueurs comptables POSITIFS. Motivation : un fichier hors
// sujet (ex. résultats électoraux) n'avait aucun marqueur prévisionnel donc
// passait, et l'extraction mappait des nombres au hasard (voix, %) sur des
// postes comptables → KPI hallucinés.
//
// Combine plusieurs couches de signaux :
//   A. Classification Claude Vision (signal principal sur PDF, gratuit)
//   B. Marqueurs PRÉVISIONNELS sur le texte brut (business plan)
//   C. Marqueurs comptables POSITIFS (allowlist) + marqueurs HORS SUJET
//   D. Signaux structurels (année fiscale future)
//
// IMPORTANT (anti-faux-positif PDF Vision) : la règle allowlist "trop peu de
// marqueurs comptables" ne s'applique QUE si on a effectivement du texte à
// analyser (rawText non vide). Sur le chemin PDF V2, rawText est souvent absent
// → on se repose alors sur la classification Claude. De même, la branche FEC
// (grand-livre réel) appelle sans rawText → jamais bloquée par l'allowlist.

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
  /** Texte brut extrait (V1 Document AI ; Excel: onglets + libellés de cellules). */
  rawText?: string | null;
  /** Données structurées issues du mapping. */
  mappedData: MappedFinancialData;
  /** Année fiscale détectée. */
  fiscalYear?: number | null;
};

// ─── Marqueurs lexicaux ───────────────────────────────────────────────────

// Marqueurs d'un document PRÉVISIONNEL / business plan.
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

// Marqueurs comptables POSITIFS attendus dans un vrai compte social / état
// financier. La présence d'au moins ACCOUNTING_MIN_MARKERS marqueurs distincts
// rend le document plausiblement comptable (allowlist).
const ACCOUNTING_MARKERS: string[] = [
  // Structurels
  "bilan",
  "compte de resultat",
  "actif",
  "passif",
  "capitaux propres",
  "exercice clos",
  "annexe",
  "liasse fiscale",
  // Postes
  "chiffre d'affaires",
  "resultat net",
  "resultat d'exploitation",
  "charges d'exploitation",
  "produits d'exploitation",
  "dettes",
  "creances",
  "immobilisations",
  "amortissements",
  // Identité légale / codes liasse
  "siren",
  "siret",
  "k-bis",
  "kbis",
  "2050",
  "2051",
  "2052",
  "2033",
];

// Marqueurs signalant un document HORS SUJET (catégorie "autre"). Ex. principal:
// résultats électoraux. + quelques documents non financiers fréquents.
const OFFTOPIC_MARKERS: string[] = [
  // Électoral
  "voix",
  "exprimes", // couvre "exprimés"
  "inscrits",
  "scrutin",
  "candidat",
  "commune", // couvre "communes"
  "canton",
  "nuance",
  "insee",
  "sieges", // pluriel — "siège social" (singulier) ne matche pas
  "tete de liste",
  // Autres documents non financiers fréquents
  "facture",
  "devis",
  "bon de commande",
  "bulletin de paie",
  "releve bancaire",
];

/** Confidence Claude minimale pour faire confiance à sa classification. */
const CLAUDE_TRUST_THRESHOLD = 0.6;
/** Nombre de mots-clés prévisionnels distincts → texte jugé prévisionnel. */
const KEYWORD_STRONG_COUNT = 2;
/** Nombre minimal de marqueurs comptables distincts pour accepter (allowlist). */
const ACCOUNTING_MIN_MARKERS = 3;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // retire les diacritiques combinants (accents)
    .replace(/[‘’]/g, "'"); // apostrophes typographiques → droites
}

/** Détecte des mentions d'années futures projetées (N+1/N+2/N+3, FY2027…). */
function detectFutureYearMarkers(normalizedText: string): string[] {
  const found: string[] = [];
  if (/\bn\s*\+\s*[123]\b/.test(normalizedText)) found.push("N+1/N+2/N+3");
  const currentYear = new Date().getFullYear();
  const fyMatches = normalizedText.match(/\bfy\s*20\d{2}\b/g) ?? [];
  const futureFy = fyMatches
    .map((m) => parseInt(m.replace(/[^0-9]/g, ""), 10))
    .filter((y) => y > currentYear);
  if (futureFy.length > 0) found.push(`FY future (${[...new Set(futureFy)].join(",")})`);
  return found;
}

/** Indique si des valeurs financières non triviales ont été extraites (mapping). */
function hasExtractedFinancials(mapped: MappedFinancialData): boolean {
  const probes: (number | null | undefined)[] = [
    mapped.total_prod_expl,
    mapped.total_charges_expl,
    mapped.total_actif,
    mapped.total_passif,
    mapped.resultat_exercice,
    mapped.ventes_march,
    mapped.prod_serv,
    mapped.salaires,
    mapped.dispo,
  ];
  return probes.some((v) => typeof v === "number" && Number.isFinite(v) && v !== 0);
}

export function validateDocumentConformity(input: ConformityInput): ConformityVerdict {
  const signals: string[] = [];
  const currentYear = new Date().getFullYear();

  const claudeType = input.documentType ?? null;
  const claudeConf =
    typeof input.documentTypeConfidence === "number" ? input.documentTypeConfidence : null;
  const claudeTrustsAccounting =
    claudeType === "comptes_sociaux" &&
    (claudeConf === null || claudeConf >= CLAUDE_TRUST_THRESHOLD);

  // ─── Signal A — Classification Claude (principal, prioritaire) ──────────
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
  if (claudeType === "previsionnel") {
    signals.push(`claude:previsionnel-faible(${claudeConf ?? "n/a"})`);
  }

  // ─── Analyse lexicale du texte brut ─────────────────────────────────────
  const normalized = input.rawText ? normalize(input.rawText) : "";
  const hasText = normalized.trim().length > 0;

  const matchedPrevisionnel = hasText
    ? PREVISIONNEL_KEYWORDS.filter((kw) => normalized.includes(kw))
    : [];
  if (matchedPrevisionnel.length > 0) signals.push(`keywords:${matchedPrevisionnel.join("|")}`);

  const futureMarkers = hasText ? detectFutureYearMarkers(normalized) : [];
  if (futureMarkers.length > 0) signals.push(`future-years:${futureMarkers.join("|")}`);

  const matchedAccounting = hasText
    ? ACCOUNTING_MARKERS.filter((kw) => normalized.includes(kw))
    : [];
  if (matchedAccounting.length > 0) signals.push(`accounting:${matchedAccounting.join("|")}`);

  const matchedOfftopic = hasText
    ? OFFTOPIC_MARKERS.filter((kw) => normalized.includes(kw))
    : [];
  if (matchedOfftopic.length > 0) signals.push(`offtopic:${matchedOfftopic.join("|")}`);

  // ─── Signal D — structurel ──────────────────────────────────────────────
  const futureFiscalYear = typeof input.fiscalYear === "number" && input.fiscalYear > currentYear;
  if (futureFiscalYear) signals.push(`fiscalYear-future:${input.fiscalYear}`);

  // ─── Décision combinée (allowlist) ──────────────────────────────────────
  const previsionnelScore = matchedPrevisionnel.length + (futureMarkers.length > 0 ? 1 : 0);
  const claudeLeansPrevisionnel = claudeType === "previsionnel"; // confiance basse ici

  // Règle 1 — Faisceau prévisionnel convaincant → bloquer prévisionnel.
  if (previsionnelScore >= KEYWORD_STRONG_COUNT) {
    return {
      ok: false,
      detectedType: "previsionnel",
      reason: buildPrevisionnelReason(),
      signals,
      confidence: Math.min(0.85, 0.5 + 0.15 * previsionnelScore),
    };
  }

  // Règle 2 — Claude penche prévisionnel (confiance basse) CORROBORÉ → bloquer.
  if (claudeLeansPrevisionnel && (previsionnelScore >= 1 || futureFiscalYear)) {
    return {
      ok: false,
      detectedType: "previsionnel",
      reason: buildPrevisionnelReason(),
      signals,
      confidence: 0.65,
    };
  }

  // ─── Allowlist : ne s'applique QUE si on a du texte à analyser ──────────
  // Sans texte (PDF Vision sans rawText, branche FEC, doc vide) on ne peut pas
  // juger la nature lexicale → on ne bloque pas ici (anti-faux-positif). Si
  // Claude a classé comptes_sociaux avec confiance, on accepte d'office.
  if (hasText && !claudeTrustsAccounting) {
    const accountingCount = matchedAccounting.length;
    const offtopicCount = matchedOfftopic.length;

    // Règle 3 — Marqueurs hors-sujet présents ET trop peu de comptable → autre.
    // Règle 4 — Trop peu de marqueurs comptables positifs → autre (le document
    // ne ressemble pas à un compte social / état financier).
    if (accountingCount < ACCOUNTING_MIN_MARKERS) {
      // Garde-fou anti-hallucination : des KPI extraits SANS contexte comptable
      // textuel = signal fort de mapping hasardeux (cas électoral).
      const hallucinated = hasExtractedFinancials(input.mappedData);
      if (hallucinated) signals.push("hallucination:financials-without-accounting-context");

      const strongOfftopic = offtopicCount >= 2;
      const confidence = strongOfftopic ? 0.85 : hallucinated ? 0.7 : 0.6;
      return {
        ok: false,
        detectedType: "autre",
        reason: buildAutreReason(),
        signals,
        confidence,
      };
    }
  }

  // Sinon : marqueurs comptables suffisants (ou pas de texte/Claude OK) → on
  // accepte. Le forçage (force=true) reste le filet de sécurité ultime.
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
    "Ce document ne ressemble pas à un compte social / état financier (bilan, " +
    "compte de résultat d'un exercice clos). Vyzor n'y trouve pas les marqueurs " +
    "comptables attendus et ne peut pas en extraire de KPI fiables. Vérifiez " +
    "qu'il s'agit bien d'une liasse fiscale ou de comptes annuels réels."
  );
}
