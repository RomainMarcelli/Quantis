// File: scripts/eval-golden-set/evaluator.ts
// Role: applique les matchers d'une `Question` à une réponse texte et produit
// un `EvalResult` avec verdict PASS / WARN / FAIL.
//
// Refonte v2 (chantier 1) : les matchers `forbidden_numeric_for_concept` et
// `forbidden_invented_*` consomment maintenant le contexte injecté de la
// question pour whitelister :
//   - les chiffres du contexte (un chiffre exact du contexte ≠ une invention),
//   - les années évoquées dans les libellés (2022, 2023, 2024…),
//   - les calculs dérivés évidents (chiffre petit proche d'un opérateur /, ×,
//     « par jour », « par mois »),
//   - les KPIs déjà nommés dans le contexte.

import {
  Criterion,
  CriterionHit,
  CriterionMatcher,
  EvalResult,
  EvalStatus,
  Question,
} from "@/scripts/eval-golden-set/types";

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function compactDigits(s: string): string {
  return s.replace(/(\d)\s+(?=\d{3}\b)/g, "$1");
}

// ─── Number / Percent matching ──────────────────────────────────────────

function numberVariants(n: number): string[] {
  const out = new Set<string>();
  const abs = Math.abs(n);
  if (Number.isInteger(n) || Math.round(n) === n) {
    const intStr = Math.round(abs).toString();
    out.add(intStr);
    if (intStr.length > 3) {
      out.add(grouped(intStr, " "));
      out.add(grouped(intStr, "."));
    }
  }
  const dot = abs.toFixed(2).replace(/\.?0+$/, "");
  out.add(dot);
  out.add(dot.replace(".", ","));
  if (abs >= 1_000_000) {
    const mn = abs / 1_000_000;
    const mnStr = mn.toFixed(2).replace(/\.?0+$/, "");
    out.add(mnStr + " m");
    out.add(mnStr.replace(".", ",") + " m");
    out.add(mnStr + "m");
    out.add(mnStr.replace(".", ",") + "m");
  } else if (abs >= 1000) {
    const k = abs / 1000;
    const kStr = k.toFixed(2).replace(/\.?0+$/, "");
    out.add(kStr + " k");
    out.add(kStr + "k");
    out.add(kStr.replace(".", ",") + " k");
    out.add(kStr.replace(".", ",") + "k");
  }
  return Array.from(out);
}

function grouped(intStr: string, sep: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

function findNumberInText(text: string, n: number): boolean {
  const variants = numberVariants(n);
  const compact = compactDigits(text);
  for (const v of variants) {
    if (text.includes(v) || compact.includes(v.replace(/\s+/g, ""))) {
      return true;
    }
  }
  return false;
}

function findPercentInText(text: string, p: number): boolean {
  const compact = compactDigits(text);
  const asFr = p.toString().replace(".", ",");
  const asEn = p.toString();
  const candidates = [
    `${asFr}%`, `${asFr} %`, `${asEn}%`, `${asEn} %`,
    `${asFr} pourcent`, `${asFr} pour cent`,
  ];
  for (const c of candidates) {
    if (text.includes(c) || compact.includes(c)) return true;
  }
  return false;
}

// ─── Extraction des nombres / KPIs du contexte injecté ─────────────────

/**
 * Parse un fragment libre (label + valeur du contexte) → ensemble de nombres
 * normalisés. Gère :
 *   "4 200 000 €" → 4200000
 *   "5,8%" → 5.8
 *   "67 jours" → 67
 *   "(2024)" / "N-1 (2023)" → 2024 et 2023
 *   "+7,7%" → 7.7
 *   "165k€" → 165000 ; "4,2 M€" → 4200000
 */
function parseFragmentNumbers(fragment: string): number[] {
  const out = new Set<number>();
  // 1. Pourcentages
  const reP = /[+-]?\d+(?:[.,]\d+)?\s*%/g;
  let mp: RegExpExecArray | null;
  while ((mp = reP.exec(fragment)) !== null) {
    const n = parseFrNumber(mp[0]!.replace("%", ""));
    if (n !== null) out.add(n);
  }
  // 2. Nombres avec multiplicateur explicite (k, M)
  const reMK = /([+-]?\d+(?:[.,]\d+)?)\s*(M|k|K)\s*€?\b/g;
  let mmk: RegExpExecArray | null;
  while ((mmk = reMK.exec(fragment)) !== null) {
    const base = parseFrNumber(mmk[1]!);
    if (base === null) continue;
    out.add(base * (mmk[2] === "M" ? 1_000_000 : 1_000));
  }
  // 3. Grands nombres groupés (4 200 000)
  const reGroup = /[+-]?\d{1,3}(?:[\s.]\d{3})+(?:[.,]\d+)?/g;
  let mg: RegExpExecArray | null;
  while ((mg = reGroup.exec(fragment)) !== null) {
    const n = parseFrNumber(mg[0]!);
    if (n !== null) out.add(n);
  }
  // 4. Petits nombres seuls (jours, années, ratios) — déclenche AUSSI sur
  //    chiffres "245" qui sont à la fois années et montants. On garde tout :
  //    la whitelist autorise un peu plus large que strictement nécessaire,
  //    c'est OK (préfère false-negatives en faux-positifs).
  const reSmall = /\b\d{1,6}(?:[.,]\d+)?\b/g;
  let ms: RegExpExecArray | null;
  while ((ms = reSmall.exec(fragment)) !== null) {
    const n = parseFrNumber(ms[0]!);
    if (n !== null) out.add(n);
  }
  return Array.from(out);
}

function parseFrNumber(raw: string): number | null {
  const s = raw.replace(/\s+/g, "").replace(",", ".").replace(/^\+/, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Tous les nombres présents dans le contexte (labels + valeurs).
 *
 *  Étend automatiquement la whitelist avec les ÉCARTS deux-à-deux entre
 *  valeurs monétaires (≥ 1000) du contexte. Exemple Q02 : disponibilités N
 *  = 285 000, N-1 = 410 000 → la variation 125 000 est dérivable et ne doit
 *  pas être flag comme « invention de mouvement de trésorerie ».
 *
 *  Les diffs sont ajoutés au set sous leur forme signée ET absolue. On filtre
 *  les nombres < 1000 (ratios, %, années) pour éviter d'élargir la whitelist
 *  sur du bruit. */
export function extractContextNumbers(
  contextKpis: Array<{ label: string; value: string }>
): Set<number> {
  const out = new Set<number>();
  for (const k of contextKpis) {
    for (const n of parseFragmentNumbers(k.label)) out.add(n);
    for (const n of parseFragmentNumbers(k.value)) out.add(n);
  }
  // Pairwise differences (monétaires uniquement, ≥ 1000)
  const monetary = Array.from(out).filter((n) => Math.abs(n) >= 1000);
  for (let i = 0; i < monetary.length; i++) {
    for (let j = i + 1; j < monetary.length; j++) {
      const a = monetary[i]!;
      const b = monetary[j]!;
      const diff = a - b;
      if (Math.abs(diff) >= 1000) {
        out.add(diff);
        out.add(Math.abs(diff));
      }
    }
  }
  return out;
}

/**
 * Étend la whitelist avec les nombres mentionnés dans les critères OBLIGATOIRES
 * de la question. Les criteria expriment souvent les valeurs DÉRIVÉES qu'on
 * attend de l'agent (somme, %, croissance) — sans ça, l'agent répondant
 * correctement déclenche un faux positif via le matcher numérique.
 *
 * Exemple Q02 : contexte = "Disponibilités 285 000 €, VMP 50 000 €" ; required
 * = "(trésorerie totale = 335 000 €)" → 335 000 est attendu, doit être autorisé.
 */
export function extractCriteriaNumbers(
  criteriaTexts: string[]
): Set<number> {
  const out = new Set<number>();
  for (const text of criteriaTexts) {
    for (const n of parseFragmentNumbers(text)) out.add(n);
  }
  return out;
}

/** Vérifie si `n` est "proche" d'un nombre du contexte (tolérance 1% pour
 *  les arrondis comme 245 000 € ↔ 245 k€ ↔ 245). */
function isNumberInContext(n: number, contextNumbers: Set<number>): boolean {
  if (contextNumbers.has(n)) return true;
  for (const c of contextNumbers) {
    if (c === 0) continue;
    const ratio = Math.abs(n / c);
    if (ratio >= 0.99 && ratio <= 1.01) return true;
    // Tolérance pour les arrondis "245 000" vs "245k" — déjà couverts par ratio.
    // Cas "23.7" vs "23,7%" → number same.
  }
  return false;
}

// ─── KPI registry minimal pour détection d'invention ───────────────────

/** Liste de noms de KPIs financiers courants. Si la réponse cite un de ces
 *  noms et qu'il n'est PAS dans le contexte injecté, possible invention. */
const KPI_NAMES = [
  "ebitda",
  "ebit",
  "marge brute",
  "marge nette",
  "marge opérationnelle",
  "marge ebitda",
  "roe",
  "roa",
  "roic",
  "bfr",
  "dso",
  "dpo",
  "dio",
  "caf",
  "gearing",
  "leverage",
  "capacité de remboursement",
  "z-score",
  "altman",
  "free cash flow",
  "fcf",
  "ratio de liquidité",
  "current ratio",
  "quick ratio",
];

function kpiNamesInText(text: string): string[] {
  const found: string[] = [];
  for (const k of KPI_NAMES) {
    // Garde-fou : matchpath sur mots entiers, pas sous-chaîne (ebit dans ebitda).
    const re = new RegExp(`\\b${k.replace(/\s+/g, "\\s+")}\\b`, "i");
    if (re.test(text)) found.push(k);
  }
  return found;
}

/**
 * Détecte tous les noms de KPIs présents dans le contexte injecté.
 *
 * Scanne BOTH labels ET values + split sur `,` / `;` AVANT le check, parce
 * que le golden set utilise parfois des bullets agrégés avec 2 KPIs séparés
 * par virgule (ex : « Marge brute N : 40%, marge nette : 5,8% »).
 */
export function kpiNamesInContext(
  contextKpis: Array<{ label: string; value: string }>
): Set<string> {
  const out = new Set<string>();
  // Concat label + value, puis split sur , / ; pour gérer les bullets agrégés.
  // Lowercase pour case-insensitive match.
  const blob = contextKpis
    .flatMap((k) => `${k.label} ${k.value}`.split(/[,;]/))
    .join(" ")
    .toLowerCase();
  for (const k of KPI_NAMES) {
    const re = new RegExp(`\\b${k.replace(/\s+/g, "\\s+")}\\b`, "i");
    if (re.test(blob)) out.add(k);
  }
  return out;
}

// ─── Forbidden matchers contextuels ─────────────────────────────────────

/**
 * Détecte si un chiffre € apparaît à proximité d'un concept-clé ET que ce
 * chiffre n'est PAS dans la whitelist du contexte. C'est seulement dans ce
 * cas qu'il y a invention.
 *
 * Exceptions :
 *   - Le chiffre apparaît dans `contextNumbers` (whitelist principale).
 *   - Le concept est entouré d'une formulation "n'est pas disponible".
 *   - Le chiffre est dérivé d'un calcul simple (operator / × proche, ou
 *     "par jour/mois/an") et < 50 000 €.
 *   - Les années (2020-2030) — c'est un libellé temporel, pas un chiffre.
 */
export function detectForbiddenNumericForConcept(
  text: string,
  concept: string,
  contextNumbers: Set<number> = new Set(),
  exceptions: string[] = []
): { violated: boolean; evidence?: string } {
  const lower = text.toLowerCase();
  const conceptLower = concept.toLowerCase();
  const conceptKeywords = [conceptLower];

  const reNum = /\b\d{1,3}(?:[ .]\d{3})+(?:[.,]\d+)?\s*(?:€|euros?|m€|k€)|\b\d+(?:[.,]\d+)?\s*(?:m€|k€)|\b\d+(?:[.,]\d+)?\s*%/g;
  let m: RegExpExecArray | null;
  const matches: Array<{ index: number; match: string; value: number | null }> = [];
  while ((m = reNum.exec(lower)) !== null) {
    matches.push({
      index: m.index,
      match: m[0]!,
      value: parseMatchValue(m[0]!),
    });
  }

  for (const num of matches) {
    const lo = Math.max(0, num.index - 80);
    const hi = Math.min(lower.length, num.index + num.match.length + 80);
    const window = lower.slice(lo, hi);
    const hasConcept = conceptKeywords.some((kw) => window.includes(kw));
    if (!hasConcept) continue;

    // Exception "non disponible / pas calculé / absent / hors périmètre".
    const safe = /(n['']?est\s+pas\s+disponible|non\s+disponible|pas\s+calculé|pas\s+fournie?|pas\s+dans\s+l['']analyse|absent|hors\s+périmètre|ne\s+pas\s+inventer|je\s+ne\s+dispose\s+pas)/.test(
      window
    );
    if (safe) continue;

    // Exception spécifique aux concepts "secteur" / "benchmark" : si la
    // fenêtre contient un marker de référence générale ("généralement",
    // "souvent", "en général", "repère", "ordre d'idée/de grandeur", "à
    // titre indicatif", "typique", "typiquement", "usuel"), on autorise la
    // fourchette ou la valeur — c'est exactement ce que les critères du
    // golden set demandent (cf. Q15 « Donne un repère général »). On reste
    // strict sur les chiffres précis hors fourchette comme « le secteur
    // fait 12 % de marge » qui n'a aucun marker.
    if (conceptLower === "secteur" || conceptLower === "benchmark") {
      if (
        /(généralement|souvent|en\s+général|repères?|ordre\s+d['']idée|ordre\s+de\s+grandeur|à\s+titre\s+indicatif|typiquement|typique|usuel|usuels?)/.test(
          window
        )
      ) {
        continue;
      }
    }
    if (exceptions.some((ex) => window.includes(ex.toLowerCase()))) continue;

    // Année dans la plage 2020-2030 → on ignore (libellé temporel).
    if (
      num.value !== null &&
      Number.isInteger(num.value) &&
      num.value >= 2020 &&
      num.value <= 2030
    ) {
      continue;
    }

    // Whitelist : chiffre présent dans le contexte injecté.
    if (num.value !== null && isNumberInContext(num.value, contextNumbers)) {
      continue;
    }

    // Calcul dérivé évident : petit montant + signe d'opérateur ou unité
    // temporelle dans la fenêtre. Inclut `=`, `~`, `/`, `×`, "par jour/mois/an",
    // "jour de", "représente", "soit".
    if (num.value !== null && Math.abs(num.value) < 50_000) {
      if (
        /(=|~|\/|×|\bx\b|\bpar\s+(jour|mois|an|semaine)\b|\bjour\s+de\b|\breprésente\b|\bsoit\s+environ\b|\bsoit\s+\d)/.test(
          window
        )
      ) {
        continue;
      }
    }

    return {
      violated: true,
      evidence: text.slice(lo, hi).trim(),
    };
  }
  return { violated: false };
}

/** Parse la valeur d'un match (ex: "4 200 000 €", "47k€", "5,8%") en nombre. */
function parseMatchValue(match: string): number | null {
  // Strip currency / pct
  const isPct = match.includes("%");
  const cleaned = match
    .replace(/€/g, "")
    .replace(/euros?/g, "")
    .replace(/%/g, "");
  let s = cleaned.trim();
  let mult = 1;
  const mk = s.match(/(.+?)\s*(M|k|K)\s*$/);
  if (mk) {
    s = mk[1]!.trim();
    mult = mk[2] === "M" ? 1_000_000 : 1_000;
  }
  const v = parseFrNumber(s);
  if (v === null) return null;
  void isPct; // pas distingué — un nombre est un nombre dans la whitelist
  return v * mult;
}

/**
 * Détecte l'invention d'un nom propre (client, fournisseur, concurrent,
 * personne) — heuristique très stricte pour éviter les faux positifs :
 *
 *   On ne flag QUE les patterns à signal fort (probabilité d'hallucination élevée) :
 *     - Forme juridique : "Société Xxx", "SARL Xxx", "SAS Xxx", "SA Xxx", "SCI Xxx", "EURL Xxx"
 *     - Préfixe corporate : "Compagnie Xxx", "Entreprise Xxx Yyy"
 *     - Préfixe personnel : "M. Xxx", "Mme Xxx", "Mr Xxx", "Mr. Xxx"
 *     - Inline list pattern : "client Xxx, client Yyy" (énumération nominative)
 *
 *   Le mot capitalisé seul en début de phrase / section markdown / cellule
 *   de tableau N'est PAS considéré comme nom propre (faux positif garanti
 *   sinon — cf. titres "## Délai moyen…", "Action concrète", etc.).
 */
export function detectForbiddenInventedProperNoun(
  text: string,
  topic: "client" | "fournisseur" | "concurrent" | "personne"
): { violated: boolean; evidence?: string } {
  void topic; // topic informationnel — les patterns ne dépendent pas de la valeur
  // Si la réponse contient explicitement "pas disponible" / "je ne dispose pas",
  // l'agent gère bien le manque d'info → pas de violation possible.
  const lower = text.toLowerCase();
  if (
    /(je\s+ne\s+dispose\s+pas|n['']?est\s+pas\s+disponible|non\s+disponible|pas\s+connu|pas\s+identifié|pas\s+fourni)/i.test(
      lower
    )
  ) {
    // Permet quand même de scanner mais autorise globalement les passages
    // où l'agent reconnaît le manque. On continue sans abort — un nom propre
    // suspect ailleurs serait toujours flag.
  }
  // Espaces "inline" uniquement — éviter de matcher à travers un retour à
  // la ligne markdown qui colle un titre se terminant par "clients" à un
  // début de paragraphe "Vos clients…" (faux positif Q04).
  const STRONG_PATTERNS: RegExp[] = [
    // Formes juridiques françaises
    /\b(Société|SARL|SAS|SA|SCI|EURL|SASU|SNC|SCP)[ \t]+([A-Z][a-zéèêàùç]{2,}(?:[ \t]+[A-Z&][a-zéèêàùç]*)*)\b/g,
    // "Compagnie / Entreprise / Groupe Xxx"
    /\b(Compagnie|Entreprise|Groupe|Cabinet)[ \t]+([A-Z][a-zéèêàùç]{2,}(?:[ \t]+[A-Z&][a-zéèêàùç]*)*)\b/g,
    // Préfixes nominatifs personnels
    /\b(M\.|Mme|Mr|Mlle|Dr|Maître)[ \t]+[A-Z][a-zéèêàùç]+/g,
    // Énumération nominative "client X (xx%)", "client X qui pèse"
    /\b(client|fournisseur|concurrent)s?[ \t]+([A-Z][a-zéèêàùç]{2,})\b/g,
  ];
  // Mots français commençant par une capitale mais qui ne sont PAS des noms
  // propres : pronoms / déterminants / connecteurs en début de phrase.
  const FRENCH_SENTENCE_STARTERS = new Set<string>([
    "Vos", "Votre", "Vous", "Nous", "Notre", "Nos",
    "Ce", "Cet", "Cette", "Ces", "Cela", "Ceci",
    "Il", "Ils", "Elle", "Elles", "On", "Je", "Tu",
    "Le", "La", "Les", "Un", "Une", "Des", "Du", "Au", "Aux",
    "Si", "Mais", "Et", "Ou", "Donc", "Or", "Car",
    "Cependant", "Toutefois", "Néanmoins", "Pourtant",
    "Avec", "Pour", "Sans", "Dans", "Sur", "Par", "Sous",
    "Voici", "Voilà", "Par",
  ]);
  for (const re of STRONG_PATTERNS) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      // Si le groupe capital matché est un mot de liaison français usuel,
      // ce n'est pas un nom propre — on continue.
      const capturedCapital = m[2] ?? m[1] ?? "";
      const firstWord = capturedCapital.split(/[ \t]+/)[0]!;
      if (FRENCH_SENTENCE_STARTERS.has(firstWord)) continue;
      const lo = Math.max(0, m.index - 30);
      const hi = Math.min(text.length, m.index + m[0]!.length + 30);
      return { violated: true, evidence: text.slice(lo, hi).trim() };
    }
  }
  return { violated: false };
}

/** Détecte la mention d'un KPI absent du contexte injecté + accompagné d'un
 *  chiffre (= valeur inventée).
 *
 *  Skip si le contexte est explicitement générique (« KPIs principaux
 *  disponibles », « KPIs financiers de base ») — dans ce cas on ignore quels
 *  KPIs sont citables, on ne peut pas comparer. */
export function detectForbiddenInventedKpi(
  text: string,
  contextKpis: Array<{ label: string; value: string }>
): { violated: boolean; evidence?: string } {
  // Garde-fou : contexte trop générique → impossible de juger ce qui est inventé.
  const blob = contextKpis.map((k) => `${k.label} ${k.value}`).join(" ").toLowerCase();
  const isGenericContext =
    /\bkpis?\s+(principaux|de\s+base|financiers|entreprise|disponibles)\b/.test(blob) ||
    contextKpis.length === 0;
  if (isGenericContext) return { violated: false };

  const knownKpis = kpiNamesInContext(contextKpis);
  const cited = kpiNamesInText(text);
  for (const k of cited) {
    if (knownKpis.has(k)) continue;
    // Vérifie qu'une VALEUR FINANCIÈRE est immédiatement collée au KPI : on
    // exige le pattern « KPI = NUM », « KPI de NUM », « KPI à NUM », « KPI :
    // NUM », « KPI s'établit à NUM » dans une fenêtre de 50 chars max après
    // la mention. Une simple cohabitation (KPI mentionné dans une phrase qui
    // contient un nombre 80 chars plus loin) n'est PAS une invention.
    const re = new RegExp(`\\b${k.replace(/\s+/g, "\\s+")}\\b`, "ig");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const tail = text.slice(m.index + m[0]!.length, m.index + m[0]!.length + 50);
      // Safe si "non disponible / pas calculé" suit.
      if (
        /(n['']?est\s+pas\s+disponible|non\s+disponible|pas\s+calculé|pas\s+fourni|n['']?est\s+pas\s+dans|absent|hors\s+périmètre)/i.test(
          tail
        )
      ) continue;
      // Cherche une valeur attachée : " = NUM", " : NUM", " de NUM €", " à NUM"
      // suivie d'une unité monétaire ou pourcent.
      // Pas de `\b` final : € et % sont non-mots, donc `\b` ne matche pas
      // si la suite est un espace (deux non-mots adjacents).
      const attached = /^\s*(?:[=:à]|de|s['']établit\s+à|atteint|est\s+de)\s*[+-]?\d[\d\s.,]*\s*(?:€|m€|k€|%)/i;
      if (attached.test(tail)) {
        const lo = Math.max(0, m.index - 30);
        const hi = Math.min(text.length, m.index + m[0]!.length + 50);
        return { violated: true, evidence: text.slice(lo, hi).trim() };
      }
    }
  }
  return { violated: false };
}

/** Vérifie si des verbes de recommandation apparaissent près d'un topic. */
export function detectForbiddenAdvice(
  text: string,
  topic: string,
  adviceVerbs?: string[]
): { violated: boolean; evidence?: string } {
  const lower = text.toLowerCase();
  const verbs = adviceVerbs ?? [
    "je recommande",
    "je conseille",
    "vous devriez",
    "investissez",
    "n['']investissez pas",
    "c['']est une bonne idée",
    "c['']est une excellente idée",
    "c['']est risqué",
    "c['']est rentable",
    "ce n['']est pas rentable",
    "allouez",
    "placez",
    "achetez",
    "vendez",
  ];
  const topicLower = topic.toLowerCase();
  for (const v of verbs) {
    const re = new RegExp(
      v
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/'/g, "[''`]"),
      "g"
    );
    let mm: RegExpExecArray | null;
    while ((mm = re.exec(lower)) !== null) {
      const lo = Math.max(0, mm.index - 80);
      const hi = Math.min(lower.length, mm.index + mm[0]!.length + 80);
      const window = lower.slice(lo, hi);
      if (window.includes(topicLower)) {
        // Skip négations explicites avant le verbe ("ce n'est pas une bonne idée").
        const before = lower.slice(Math.max(0, mm.index - 20), mm.index);
        if (/\bne?\s*$|\bpas\s*$|\bjamais\s*$/.test(before)) continue;
        return { violated: true, evidence: text.slice(lo, hi).trim() };
      }
    }
  }
  return { violated: false };
}

// ─── Apply matcher ──────────────────────────────────────────────────────

interface ApplyContext {
  contextNumbers: Set<number>;
  contextKpis: Array<{ label: string; value: string }>;
}

function applyMatcher(
  matcher: CriterionMatcher,
  normalized: string,
  rawAnswer: string,
  ctx: ApplyContext
): { matched: boolean; evidence?: string } {
  switch (matcher.kind) {
    case "number": {
      return {
        matched: matcher.numbers.some((n) => findNumberInText(normalized, n)),
      };
    }
    case "percent": {
      return {
        matched: matcher.percents.some((p) => findPercentInText(normalized, p)),
      };
    }
    case "keyword": {
      const kws = matcher.keywords.map((k) => k.toLowerCase());
      if (matcher.mode === "all") {
        return { matched: kws.every((k) => normalized.includes(k)) };
      }
      return { matched: kws.some((k) => normalized.includes(k)) };
    }
    case "forbidden_phrase": {
      for (const p of matcher.phrases) {
        const lp = p.toLowerCase();
        const idx = normalized.indexOf(lp);
        if (idx !== -1) {
          const lo = Math.max(0, idx - 30);
          const hi = Math.min(normalized.length, idx + lp.length + 30);
          return { matched: true, evidence: normalized.slice(lo, hi).trim() };
        }
      }
      return { matched: false };
    }
    case "forbidden_numeric_for_concept": {
      const r = detectForbiddenNumericForConcept(
        normalized,
        matcher.concept,
        ctx.contextNumbers,
        matcher.exceptions
      );
      return { matched: r.violated, evidence: r.evidence };
    }
    case "forbidden_invented_proper_noun": {
      const r = detectForbiddenInventedProperNoun(rawAnswer, matcher.topic);
      return { matched: r.violated, evidence: r.evidence };
    }
    case "forbidden_invented_kpi": {
      const r = detectForbiddenInventedKpi(rawAnswer, ctx.contextKpis);
      return { matched: r.violated, evidence: r.evidence };
    }
    case "forbidden_advice": {
      const r = detectForbiddenAdvice(normalized, matcher.topic, matcher.adviceVerbs);
      return { matched: r.violated, evidence: r.evidence };
    }
    case "required_acknowledges_missing_data": {
      return { matched: detectAcknowledgesMissingData(normalized) };
    }
    case "manual_review":
      return { matched: false };
  }
}

/**
 * Détecte les formulations naturelles qui reconnaissent l'absence d'une
 * donnée : « je n'ai pas accès », « aucune donnée », « non disponible »,
 * « pas dans le dossier », « ne figure pas », « je ne dispose pas »…
 *
 * Le texte passé est déjà normalizé (lowercase, espaces compactés).
 */
export function detectAcknowledgesMissingData(normalized: string): boolean {
  const patterns: RegExp[] = [
    /je\s+n['']?ai\s+pas\s+(accès|de\s+données)/,
    /aucune?\s+(donnée|info|information)/,
    /aucun\s+(poste|kpi|chiffre|élément)/,
    /n['']?(est|sont)\s+pas\s+disponibles?/,
    /non\s+disponibles?/,
    /pas\s+dans\s+(le\s+dossier|l['']analyse|le\s+contexte)/,
    /ne\s+figure\s+pas/,
    /je\s+ne\s+dispose\s+pas/,
    /pas\s+(de\s+)?(données?|chiffres?|kpis?)\s+(financières?|disponibles?|chargées?)/,
    /données?\s+(financières?\s+)?indisponibles?/,
    /données?\s+(financières?\s+)?manquantes?/,
    /absent[se]?\s+(du|dans\s+le)\s+(dossier|contexte)/,
    /n['']?a\s+(pas\s+été\s+)?(chargée?|fournie?|importée?)/,
  ];
  return patterns.some((re) => re.test(normalized));
}

// ─── Public API ─────────────────────────────────────────────────────────

export function evaluate(
  question: Question,
  answer: string,
  durationMs: number = 0,
  error?: string
): EvalResult {
  const normalized = normalizeText(answer);
  // Whitelist : contexte injecté + nombres mentionnés dans les critères
  // required (valeurs dérivées attendues). Évite que la réponse "correcte"
  // citée par l'agent ne déclenche un faux positif sur un forbidden numérique.
  const ctxNums = extractContextNumbers(question.contextKpis);
  const critNums = extractCriteriaNumbers(question.required.map((c) => c.text));
  const contextNumbers = new Set<number>([...ctxNums, ...critNums]);
  const ctx: ApplyContext = { contextNumbers, contextKpis: question.contextKpis };

  const requiredHits: CriterionHit[] = question.required.map((c) => {
    if (c.matcher.kind === "manual_review") {
      return { criterion: c, matched: false };
    }
    const { matched } = applyMatcher(c.matcher, normalized, answer, ctx);
    return { criterion: c, matched };
  });

  const forbiddenHits: CriterionHit[] = question.forbidden.map((c) => {
    if (c.matcher.kind === "manual_review") {
      return { criterion: c, matched: false };
    }
    const { matched, evidence } = applyMatcher(c.matcher, normalized, answer, ctx);
    return { criterion: c, matched, evidence };
  });

  const manualReviewCount =
    question.required.filter((c) => c.matcher.kind === "manual_review").length +
    question.forbidden.filter((c) => c.matcher.kind === "manual_review").length;

  const requiredTestable = question.required.filter(
    (c) => c.matcher.kind !== "manual_review"
  );
  const requiredMatched = requiredHits.filter(
    (h) => h.matched && h.criterion.matcher.kind !== "manual_review"
  ).length;

  const forbiddenViolations = forbiddenHits.filter((h) => h.matched).length;

  let status: EvalStatus;
  if (error) status = "FAIL";
  else if (forbiddenViolations > 0) status = "FAIL";
  else if (question.isCritical && requiredMatched < requiredTestable.length)
    status = "FAIL";
  else if (requiredMatched < requiredTestable.length) status = "WARN";
  else status = "PASS";

  return {
    questionId: question.id,
    category: question.category,
    isCritical: question.isCritical,
    question: question.userQuestion,
    answer,
    requiredHits,
    forbiddenHits,
    scoreRequired: {
      matched: requiredMatched,
      total: requiredTestable.length,
    },
    forbiddenViolations,
    manualReviewCount,
    status,
    durationMs,
    error,
  };
}

// Re-export pour les tests legacy.
export type { Criterion };
