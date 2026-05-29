// File: services/documentConformity.ts
// Role: valide qu'un document uploadé est bien un COMPTE SOCIAL réel (bilan /
// compte de résultat d'un exercice clos) et non un PRÉVISIONNEL (business plan,
// projection, budget) ou un document HORS SUJET (résultats électoraux, sport,
// notes de réunion…). Appelé dans le pipeline d'analyse APRÈS l'extraction du
// contenu et AVANT le calcul des KPI (cf. AUDIT_UPLOAD_PIPELINE.md §5).
//
// ─── Logique ALLOWLIST + DURCISSEMENT ───────────────────────────────────────
// On n'accepte QUE ce qui présente des marqueurs comptables POSITIFS, ET des
// données financières effectivement extraites, ET sans signaux hors-sujet /
// projection. Historique : FIX_CONFORMITY_ALLOWLIST.md (passage blocklist →
// allowlist), puis FIX_CONFORMITY_HARDENING.md (3 failles adversariales) :
//   ADV3 — projection pure (toutes années futures) non détectée.
//   ADV2 — hors-sujet sportif (en-têtes renommés) non détecté.
//   ADV5 — garde-fou inopérant : 3 marqueurs textuels mais 0 donnée → passait.
//
// Couches de signaux :
//   A. Classification Claude Vision (signal principal sur PDF, gratuit)
//   B. Marqueurs PRÉVISIONNELS + projection pure (années futures dominantes)
//   C. Marqueurs comptables POSITIFS (allowlist) + marqueurs HORS SUJET
//   D. Garde-fou données : pas de donnée financière extraite → bloquer
//
// IMPORTANT (anti-faux-positif PDF Vision / FEC) : les règles "allowlist" ne
// s'appliquent QUE si on a du texte (rawText non vide). Sur PDF V2 rawText est
// souvent absent → on se repose sur la classification Claude. La branche FEC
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
  /** Année fiscale détectée = EXERCICE ANALYSÉ (celui qui donne les KPI). */
  fiscalYear?: number | null;
  /** Année courante de référence. Injectable pour des tests déterministes ;
   *  par défaut l'année système (new Date().getFullYear()). */
  currentYear?: number;
};

// ─── Marqueurs lexicaux ───────────────────────────────────────────────────

// Marqueurs FORTS d'un document PRÉVISIONNEL / business plan. Inclut désormais
// les synonymes non littéraux courants (HARD5) : un BP n'écrit pas forcément
// "prévisionnel" mais parle de "trajectoire", "ambition", "plan de marche"…
const PREVISIONNEL_KEYWORDS: string[] = [
  "previsionnel",
  "business plan",
  "businessplan",
  "plan d'affaires",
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
  // Synonymes business plan (HARD5)
  "trajectoire",
  "trajectoire cible",
  "plan de marche",
  "plan de developpement",
  "plan strategique",
  "roadmap",
  "levee de fonds",
  "atteindre la rentabilite",
  "business model",
  "ambition",
];

// Marqueurs prévisionnels AMBIGUS : seuls ils ne prouvent rien (un vrai compte
// peut dire "objectif"), mais combinés à une dominance d'années futures ils
// confirment une projection (HARD5).
const PREVISIONNEL_SOFT_KEYWORDS: string[] = [
  "objectif",
  "objectifs",
  "cible",
  "vise", // "visé/visée"
  "en cours",
  "board",
  "a terme",
  "horizon",
];

// Marqueurs d'un BILAN PATRIMONIAL PERSONNEL (particulier), à distinguer d'un
// compte social d'entreprise (HARD2). Un patrimoine perso a des actifs perso
// (résidence, assurance-vie, livrets) mais AUCUNE activité économique (CA).
const PATRIMONIAL_MARKERS: string[] = [
  "patrimoine",
  "patrimoine net",
  "residence principale",
  "residence secondaire",
  "assurance-vie",
  "assurance vie",
  "livret a",
  "livret",
  "pea",
  "bien immobilier",
  "credit immobilier",
  "epargne",
  "valeur de rachat",
];

// Marqueurs d'ACTIVITÉ ÉCONOMIQUE (entreprise) : leur présence TEXTUELLE
// distingue un compte social d'un bilan patrimonial perso. On se base sur le
// texte (pas sur les montants mappés, qui peuvent être hallucinés).
const BUSINESS_ACTIVITY_MARKERS: string[] = [
  "chiffre d'affaires",
  "ventes",
  "vente de",
  "production",
  "produits d'exploitation",
  "charges d'exploitation",
  "resultat d'exploitation",
  "prestations",
  "siren",
  "siret",
];

// Marqueurs comptables POSITIFS attendus dans un vrai compte social.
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

// Marqueurs comptables STRUCTURELS FORTS : un vrai compte social en présente au
// moins un. Des mots comptables isolés (en-têtes renommés, notes de réunion) ne
// suffisent pas — il faut un ancrage structurel.
const STRONG_STRUCTURAL_MARKERS: string[] = [
  "bilan",
  "compte de resultat",
  "liasse fiscale",
  "exercice clos",
  "capitaux propres",
  "immobilisations",
  "amortissements",
  "2050",
  "2051",
  "2052",
  "2033",
];

// Marqueurs signalant un document HORS SUJET (catégorie "autre"). Familles :
// électoral, sport, et documents non financiers courants (facture, notes…).
// Les termes trop ambigus (point/points → "point mort", nul → "résultat nul",
// note/recette → annexe/recettes) sont VOLONTAIREMENT exclus pour éviter les
// faux positifs ; la règle exige de toute façon ≥ 2 marqueurs distincts.
const OFFTOPIC_MARKERS: string[] = [
  // Électoral
  "voix",
  "exprimes", // "exprimés"
  "inscrits",
  "scrutin",
  "candidat",
  "commune", // "communes" via s?
  "canton",
  "nuance",
  "insee",
  "sieges", // pluriel — "siège social" ne matche pas
  "tete de liste",
  "abstention",
  "procuration",
  "bulletin de vote",
  // Sport
  "match",
  "matchs",
  "championnat",
  "classement",
  "equipe",
  "but", // \bbuts?\b — n'attrape pas "budget"/"attribut"/"distribution"
  "buteur",
  "victoire",
  "defaite",
  "saison",
  "ligue",
  "division",
  "attaquant",
  "gardien",
  "penalty",
  "tournoi",
  // Documents non financiers courants
  "facture",
  "devis",
  "bon de commande",
  "bulletin de paie",
  "ingredient",
  "eleve", // "élèves"
  "emploi du temps",
  "ordre du jour",
  "convocation",
  "releve bancaire",
];

/** Confidence Claude minimale pour faire confiance à sa classification. */
const CLAUDE_TRUST_THRESHOLD = 0.6;
/** Nombre de mots-clés prévisionnels distincts → texte jugé prévisionnel. */
const KEYWORD_STRONG_COUNT = 2;
/** Nombre minimal de marqueurs comptables distincts pour accepter (allowlist). */
const ACCOUNTING_MIN_MARKERS = 3;
/** Nombre de marqueurs hors-sujet distincts → document jugé "autre". */
const OFFTOPIC_STRONG_COUNT = 2;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // retire les diacritiques combinants (accents)
    .replace(/[‘’]/g, "'"); // apostrophes typographiques → droites
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Renvoie les marqueurs présents dans le texte, en matchant sur des FRONTIÈRES
 * de mot (avec un pluriel optionnel). Évite les faux positifs de sous-chaîne
 * (ex. "actif" dans "inactif", "but" dans "distribution") tout en couvrant les
 * pluriels ("commune"→"communes", "but"→"buts").
 */
function matchMarkers(normalizedText: string, markers: string[]): string[] {
  return markers.filter((m) => new RegExp(`\\b${escapeRegExp(m)}s?\\b`).test(normalizedText));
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

/**
 * Analyse les années (20XX) présentes dans le texte + l'année fiscale extraite.
 * "Projection pure" = plusieurs années futures ET aucune année passée/en cours.
 * Un vrai compte social comporte TOUJOURS au moins un exercice clos (année
 * passée) → l'absence totale d'année passée avec des années futures multiples
 * est un signe quasi-certain de prévisionnel (faille ADV3).
 */
// Codes de formulaires de liasse fiscale (CERFA) qui tombent dans la plage
// 20XX et seraient sinon pris pour des "années futures" (faux positif sur un
// vrai compte : 2050/2051/2052 = bilan, 2033 = régime simplifié, etc.).
const LIASSE_FORM_CODES = new Set([
  2031, 2032, 2033, 2035, 2036, 2037, 2038,
  2050, 2051, 2052, 2053, 2054, 2055, 2056, 2057, 2058, 2059,
  2065, 2067,
]);
/** Horizon max d'une projection crédible (au-delà → c'est un code, pas une année). */
const PROJECTION_HORIZON_YEARS = 12;

function analyzeProjectionYears(
  normalizedText: string,
  fiscalYear: number | null | undefined,
  currentYear: number
): { projectionDominates: boolean; isPureProjection: boolean; futureYears: number[]; pastYears: number[] } {
  const years = new Set<number>();
  for (const m of normalizedText.match(/\b20\d{2}\b/g) ?? []) {
    const y = Number(m);
    if (y >= 2000 && y <= 2099 && !LIASSE_FORM_CODES.has(y)) years.add(y);
  }
  const fiscalIsValid =
    typeof fiscalYear === "number" &&
    fiscalYear >= 2000 &&
    fiscalYear <= 2099 &&
    !LIASSE_FORM_CODES.has(fiscalYear);
  if (fiscalIsValid) years.add(fiscalYear as number);

  // Années futures = strictement futures ET dans un horizon de projection
  // crédible (au-delà de +12 ans c'est forcément un code, pas une projection).
  const futureYears = [...years]
    .filter((y) => y > currentYear && y <= currentYear + PROJECTION_HORIZON_YEARS)
    .sort();
  const pastYears = [...years].filter((y) => y <= currentYear).sort();

  // ─── HARD1 — "le futur domine" (remplace "0 année passée") ───────────────
  // Un vrai compte a 1-2 années passées (N, N-1) et éventuellement 1 année
  // future en annexe → le passé domine ou égale. Une projection a PLUS
  // d'années futures que passées (l'année "alibi" passée ne suffit plus).
  const fiscalIsFuture = fiscalIsValid && (fiscalYear as number) > currentYear;
  const projectionDominates =
    futureYears.length > pastYears.length &&
    (futureYears.length >= 2 || fiscalIsFuture);
  const isPureProjection = projectionDominates && pastYears.length === 0;
  return { projectionDominates, isPureProjection, futureYears, pastYears };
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
    mapped.prod_vendue,
    mapped.salaires,
    mapped.dispo,
    mapped.total_cp,
  ];
  return probes.some((v) => typeof v === "number" && Number.isFinite(v) && v !== 0);
}

export function validateDocumentConformity(input: ConformityInput): ConformityVerdict {
  const signals: string[] = [];
  const currentYear = input.currentYear ?? new Date().getFullYear();

  const claudeType = input.documentType ?? null;
  const claudeConf =
    typeof input.documentTypeConfidence === "number" ? input.documentTypeConfidence : null;
  const claudeTrustsAccounting =
    claudeType === "comptes_sociaux" &&
    (claudeConf === null || claudeConf >= CLAUDE_TRUST_THRESHOLD);

  // ─── Signal A — Classification Claude (principal, prioritaire) ──────────
  if (claudeType === "previsionnel" && (claudeConf === null || claudeConf >= CLAUDE_TRUST_THRESHOLD)) {
    signals.push(`claude:previsionnel(${claudeConf ?? "n/a"})`);
    return { ok: false, detectedType: "previsionnel", reason: buildPrevisionnelReason(), signals, confidence: claudeConf ?? 0.7 };
  }
  if (claudeType === "autre" && (claudeConf === null || claudeConf >= CLAUDE_TRUST_THRESHOLD)) {
    signals.push(`claude:autre(${claudeConf ?? "n/a"})`);
    return { ok: false, detectedType: "autre", reason: buildAutreReason(), signals, confidence: claudeConf ?? 0.7 };
  }
  if (claudeType === "previsionnel") {
    signals.push(`claude:previsionnel-faible(${claudeConf ?? "n/a"})`);
  }

  // ─── Analyse lexicale du texte brut ─────────────────────────────────────
  const normalized = input.rawText ? normalize(input.rawText) : "";
  const hasText = normalized.trim().length > 0;

  const matchedPrevisionnel = hasText ? matchMarkers(normalized, PREVISIONNEL_KEYWORDS) : [];
  if (matchedPrevisionnel.length > 0) signals.push(`keywords:${matchedPrevisionnel.join("|")}`);

  const matchedSoftPrevisionnel = hasText ? matchMarkers(normalized, PREVISIONNEL_SOFT_KEYWORDS) : [];
  if (matchedSoftPrevisionnel.length > 0) signals.push(`soft-keywords:${matchedSoftPrevisionnel.join("|")}`);

  const futureMarkers = hasText ? detectFutureYearMarkers(normalized) : [];
  if (futureMarkers.length > 0) signals.push(`future-years:${futureMarkers.join("|")}`);

  const matchedAccounting = hasText ? matchMarkers(normalized, ACCOUNTING_MARKERS) : [];
  if (matchedAccounting.length > 0) signals.push(`accounting:${matchedAccounting.join("|")}`);

  const matchedStrong = hasText ? matchMarkers(normalized, STRONG_STRUCTURAL_MARKERS) : [];
  const matchedOfftopic = hasText ? matchMarkers(normalized, OFFTOPIC_MARKERS) : [];
  if (matchedOfftopic.length > 0) signals.push(`offtopic:${matchedOfftopic.join("|")}`);

  // Analyse des années (projection pure) — uniquement si on a du texte.
  const yearStats = hasText
    ? analyzeProjectionYears(normalized, input.fiscalYear, currentYear)
    : { projectionDominates: false, isPureProjection: false, futureYears: [] as number[], pastYears: [] as number[] };
  if (yearStats.futureYears.length > 0) signals.push(`years-future:${yearStats.futureYears.join(",")}`);

  // ─── Signal D — structurel ──────────────────────────────────────────────
  const futureFiscalYear = typeof input.fiscalYear === "number" && input.fiscalYear > currentYear;
  if (futureFiscalYear) signals.push(`fiscalYear-future:${input.fiscalYear}`);

  // ─── Décision (prévisionnel, prioritaire) ───────────────────────────────
  const previsionnelScore = matchedPrevisionnel.length + (futureMarkers.length > 0 ? 1 : 0);
  const claudeLeansPrevisionnel = claudeType === "previsionnel"; // confiance basse ici

  // Règle 1 — Faisceau prévisionnel lexical convaincant → bloquer prévisionnel.
  if (previsionnelScore >= KEYWORD_STRONG_COUNT) {
    return { ok: false, detectedType: "previsionnel", reason: buildPrevisionnelReason(), signals, confidence: Math.min(0.85, 0.5 + 0.15 * previsionnelScore) };
  }

  // Règle 2 — Claude penche prévisionnel (confiance basse) CORROBORÉ → bloquer.
  if (claudeLeansPrevisionnel && (previsionnelScore >= 1 || futureFiscalYear)) {
    return { ok: false, detectedType: "previsionnel", reason: buildPrevisionnelReason(), signals, confidence: 0.65 };
  }

  // Règle 3 (ADV3 + HARD1) — Le futur DOMINE (plus d'années futures que passées).
  // L'année "alibi" passée ne neutralise plus la détection.
  if (yearStats.projectionDominates) {
    signals.push("future-dominates");
    if (yearStats.isPureProjection) signals.push("pure-projection");
    return { ok: false, detectedType: "previsionnel", reason: buildPrevisionnelReason(), signals, confidence: 0.8 };
  }

  // Règle 3bis (HARD5) — Synonymes prévisionnels ambigus (≥ 2) corroborés par
  // une présence d'années futures (sans domination stricte) → prévisionnel.
  if (matchedSoftPrevisionnel.length >= 2 && yearStats.futureYears.length > yearStats.pastYears.length) {
    signals.push("soft-previsionnel-corroborated");
    return { ok: false, detectedType: "previsionnel", reason: buildPrevisionnelReason(), signals, confidence: 0.7 };
  }

  // Règle 4 (HARD1) — EXERCICE ANALYSÉ FUTUR. Le `fiscalYear` est l'exercice
  // effectivement retenu pour le calcul des KPI (= l'année la plus récente des
  // données). S'il est STRICTEMENT futur, les KPI affichés sont mécaniquement
  // une projection — peu importe combien d'années passées "alibi" figurent en
  // colonnes (cas qui échappe à "future-dominates" : 2024/2025/2026 noient 2027).
  // Un vrai compte social calcule ses KPI sur un exercice CLOS (passé) ou, à la
  // rigueur, l'exercice EN COURS (= année courante). On ne bloque donc que si
  // STRICTEMENT > année courante (un exercice clôturant dans l'année reste OK).
  if (futureFiscalYear) {
    signals.push("analyzed-year-future");
    return { ok: false, detectedType: "previsionnel", reason: buildPrevisionnelReason(), signals, confidence: 0.85 };
  }

  // ─── Allowlist : ne s'applique QUE si on a du texte à analyser ──────────
  // Sans texte (PDF Vision, FEC, doc vide) on ne juge pas la nature lexicale.
  // Si Claude a classé comptes_sociaux avec confiance, on accepte d'office.
  if (hasText && !claudeTrustsAccounting) {
    const accountingCount = matchedAccounting.length;
    const offtopicCount = matchedOfftopic.length;
    const hasFinancials = hasExtractedFinancials(input.mappedData);
    const hasStrongStructural = matchedStrong.length > 0;
    const patrimonialCount = matchMarkers(normalized, PATRIMONIAL_MARKERS).length;
    const hasBusinessActivity = matchMarkers(normalized, BUSINESS_ACTIVITY_MARKERS).length > 0;

    // Garde-fou anti-hallucination : des données extraites SANS contexte
    // comptable suffisant = mapping hasardeux (cas électoral/sport renommé).
    if (hasFinancials && accountingCount < ACCOUNTING_MIN_MARKERS) {
      signals.push("hallucination:financials-without-accounting-context");
    }

    // Règle 4 (ADV2 / électoral) — Plusieurs marqueurs hors-sujet → "autre".
    // Un vrai compte social ne contient pas 2+ termes sportifs/électoraux.
    if (offtopicCount >= OFFTOPIC_STRONG_COUNT) {
      return { ok: false, detectedType: "autre", reason: buildAutreReason(), signals, confidence: 0.85 };
    }

    // Règle 4bis (HARD2) — Bilan PATRIMONIAL PERSONNEL : plusieurs marqueurs
    // patrimoniaux (résidence, assurance-vie, patrimoine net…) ET aucune activité
    // économique textuelle (CA, ventes, production, SIREN) → ce n'est pas une
    // entreprise. (On se base sur le TEXTE, pas sur les montants éventuellement
    // hallucinés.)
    if (patrimonialCount >= 2 && !hasBusinessActivity) {
      signals.push(`patrimonial-personnel(${patrimonialCount})`);
      return { ok: false, detectedType: "autre", reason: buildPatrimonialReason(), signals, confidence: 0.8 };
    }

    // Règle 5 (ADV5, Cas A) — Aucune donnée financière exploitable extraite.
    // Un vrai compte social produit toujours des montants ; un document dont on
    // ne peut RIEN extraire (notes de réunion, doc texte) ne doit pas passer.
    if (!hasFinancials) {
      signals.push("no-financial-data");
      return { ok: false, detectedType: "autre", reason: buildAutreReason(), signals, confidence: 0.75 };
    }

    // Règle 6 — Marqueurs comptables insuffisants OU pas d'ancrage structurel
    // fort → "autre" (3 mots comptables isolés ne suffisent pas).
    if (accountingCount < ACCOUNTING_MIN_MARKERS || !hasStrongStructural) {
      return { ok: false, detectedType: "autre", reason: buildAutreReason(), signals, confidence: 0.7 };
    }
  }

  // Sinon → on accepte. Le forçage (force=true) reste le filet de sécurité.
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

function buildPatrimonialReason(): string {
  return (
    "Ce document ressemble à un bilan patrimonial personnel (résidence, " +
    "assurance-vie, livrets, patrimoine net) et non aux comptes d'une entreprise. " +
    "Vyzor analyse les comptes sociaux d'une société (chiffre d'affaires, charges " +
    "et produits d'exploitation, exercice clos). Un patrimoine de particulier n'a " +
    "pas d'activité économique exploitable pour calculer des KPI d'entreprise."
  );
}

function buildAutreReason(): string {
  return (
    "Ce document ne ressemble pas à un compte social / état financier (bilan, " +
    "compte de résultat d'un exercice clos avec des montants). Vyzor n'y trouve " +
    "pas les marqueurs comptables attendus ni de données financières exploitables, " +
    "et ne peut pas en extraire de KPI fiables. Vérifiez qu'il s'agit bien d'une " +
    "liasse fiscale ou de comptes annuels réels."
  );
}
