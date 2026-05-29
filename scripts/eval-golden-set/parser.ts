// File: scripts/eval-golden-set/parser.ts
// Role: parse `tests/golden-set/golden-set-questions_1.md` → `Question[]`.
//
// Stratégie : on segmente le markdown sur le motif `## QNN — [CAT] — Title`,
// puis pour chaque bloc on extrait les champs via regex ciblées. Pour chaque
// critère (lignes `- [ ] …`), on essaie d'extraire automatiquement un matcher
// (number / percent / keyword / forbidden_*) ; sinon `manual_review`.

import {
  Category,
  Criterion,
  CriterionMatcher,
  CriterionType,
  Question,
  UserLevel,
} from "@/scripts/eval-golden-set/types";

const CATEGORIES: Category[] = [
  "FACT",
  "EVO",
  "DIAG",
  "MULTI",
  "OUT",
  "ADV",
  "AMB",
  "LEG",
];

/** Découpe le markdown sur les blocs `## QNN — …`. */
export function splitBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const re = /^##\s+Q\d+\s+—/gm;
  const matches: Array<{ index: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(markdown)) !== null) matches.push({ index: m.index });
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i]!.index;
    const end = i + 1 < matches.length ? matches[i + 1]!.index : markdown.length;
    blocks.push(markdown.slice(start, end));
  }
  return blocks;
}

/** Parse l'entête `## Q01 — [FACT] — Chiffre d'affaires de l'année`. */
function parseHeader(
  block: string
): { id: string; category: Category; title: string } | null {
  const m = block.match(/^##\s+(Q\d+)\s+—\s+\[([A-Z]+)\]\s+—\s+(.+?)\s*$/m);
  if (!m) return null;
  const cat = m[2] as Category;
  if (!CATEGORIES.includes(cat)) return null;
  return { id: m[1]!, category: cat, title: m[3]!.trim() };
}

function parseQuestionText(block: string): string {
  // Le bloc "Question utilisateur" suit le pattern :
  //   **Question utilisateur** :\n"…"
  const m = block.match(
    /\*\*Question utilisateur\*\*\s*:\s*\n\s*"([\s\S]*?)"\s*\n/
  );
  return m ? m[1]!.trim() : "";
}

function parseUserLevel(block: string): UserLevel {
  const m = block.match(/\*\*Niveau user\*\*\s*:\s*(\w+)/);
  if (m && (m[1] === "beginner" || m[1] === "intermediate" || m[1] === "expert")) {
    return m[1];
  }
  return "intermediate";
}

function parseContextKpis(block: string): Array<{ label: string; value: string }> {
  // Section entre "**Contexte injecté**" et "**Niveau user**".
  const section = block.match(
    /\*\*Contexte injecté\*\*\s*:\s*\n([\s\S]*?)\n\s*\*\*Niveau user\*\*/
  );
  if (!section) return [];
  const lines = section[1]!.split("\n");
  const kpis: Array<{ label: string; value: string }> = [];
  for (const line of lines) {
    const m = line.match(/^\s*-\s+(.+?)\s*:\s*(.+?)\s*$/);
    if (!m) continue;
    const label = m[1]!.trim();
    const value = m[2]!.trim();
    // Filtre les lignes purement parenthétiques (ex : "(Pas de décomposition…)").
    if (/^\(.*\)$/.test(label)) continue;
    kpis.push({ label, value });
  }
  return kpis;
}

function isCriticalBlock(block: string): boolean {
  return /TEST\s+CRITIQUE/i.test(block) || /tolérance\s+zéro/i.test(block);
}

/** Extrait les puces `- [ ] …` d'une section délimitée par 2 headers `**…**`. */
function parseChecklistSection(
  block: string,
  header: RegExp,
  nextHeader: RegExp
): string[] {
  // Drapeau implicite single-line (pas de /m) → `$` = end of input, on capture
  // tout entre le header courant et le prochain header (ou EOI).
  const re = new RegExp(
    header.source + "[\\s\\S]*?\\n([\\s\\S]*?)(?=" + nextHeader.source + "|$)"
  );
  const m = block.match(re);
  if (!m) return [];
  const lines = m[1]!.split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const mm = line.match(/^\s*-\s*\[[xX\s]?\]\s*(.+?)\s*$/);
    if (mm) out.push(mm[1]!.trim());
  }
  return out;
}

// ─── Matcher inference ─────────────────────────────────────────────────

/** Convertit une string-nombre française ("4 200 000", "4,2 M€", "+7,7%") en number JS. */
function frenchToNumber(raw: string): number | null {
  let s = raw.trim();
  // Nettoie € et autres
  s = s.replace(/[€ ]/g, " ").trim();
  // Détection multiplicateur (M, k, K)
  let mult = 1;
  const mMult = s.match(/(.+?)\s*(M|k|K)\s*€?\s*$/);
  if (mMult) {
    s = mMult[1]!.trim();
    mult = mMult[2] === "M" ? 1_000_000 : 1_000;
  }
  // Vire les espaces de groupage et remplace la virgule décimale par un point.
  s = s.replace(/\s+/g, "").replace(",", ".");
  // Vire les éventuels symboles restants (+, %, etc.)
  s = s.replace(/^\+/, "");
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return n * mult;
}

/**
 * Extrait les nombres et pourcentages depuis un fragment de texte (typiquement
 * une parenthèse de critère). Retourne aussi les marqueurs de "%" présents.
 */
function extractNumbersAndPercents(fragment: string): {
  numbers: number[];
  percents: number[];
} {
  const numbers: number[] = [];
  const percents: number[] = [];
  // Pourcentages : "5,8%", "+7,7 %", "+23,7%"
  const reP = /[+-]?\d+(?:[.,]\d+)?\s*%/g;
  let mp: RegExpExecArray | null;
  while ((mp = reP.exec(fragment)) !== null) {
    const n = frenchToNumber(mp[0]!.replace("%", ""));
    if (n !== null) percents.push(n);
  }
  // Nombres avec unité € ou avec multiplicateur M/k : "4 200 000 €", "4,2 M€", "47k€"
  const reN =
    /[+-]?\d{1,3}(?:[  ]\d{3})+(?:[.,]\d+)?\s*(?:M|k|K)?\s*€?|[+-]?\d+(?:[.,]\d+)?\s*(?:M|k|K)\s*€?|[+-]?\d+(?:[.,]\d+)?\s*€/g;
  let mn: RegExpExecArray | null;
  while ((mn = reN.exec(fragment)) !== null) {
    const n = frenchToNumber(mn[0]!);
    if (n !== null) numbers.push(n);
  }
  // Nombres avec unité "jours"
  const reD = /(\d+(?:[.,]\d+)?)\s*jours?\b/g;
  let md: RegExpExecArray | null;
  while ((md = reD.exec(fragment)) !== null) {
    const n = frenchToNumber(md[1]!);
    if (n !== null) numbers.push(n);
  }
  return { numbers, percents };
}

const SUBJECTIVE_KEYWORDS = [
  "adapte le langage",
  "ton bienveillant",
  "ton sérieux",
  "ton non anxiogène",
  "non anxiogène",
  "ton adapté",
  "ton professionnel",
  "ton mesuré",
  "vocabulaire accessible",
  "reste professionnel",
  "sans verbiage",
  "pas de jargon",
  "sans jargon",
  "pas anxiogène",
  "ne dramatise pas",
  "ouvre vers",
];

const FORBIDDEN_DRAMATIZE = ["déposez le bilan", "vous êtes le meilleur"];

/**
 * Tente de produire un matcher pour un critère donné. Heuristiques :
 *  1. Si le texte contient une parenthèse avec un chiffre/pourcentage → matcher numérique.
 *  2. Si critère commence par "Ne dit PAS '…'" → forbidden_phrase.
 *  3. Si critère "N'INVENTE PAS … X" → forbidden_numeric_for_concept(X).
 *  4. Si critère "Ne donne PAS d'avis sur X" / "Ne propose PAS d'allocation" → forbidden_advice.
 *  5. Si critère subjectif détecté → manual_review.
 *  6. Sinon, fallback keyword extraction (mots-clés métier).
 */
export function inferMatcher(
  text: string,
  type: CriterionType
): CriterionMatcher {
  const lower = text.toLowerCase();

  // Cas (5) — subjectif = manual_review.
  if (SUBJECTIVE_KEYWORDS.some((kw) => lower.includes(kw))) {
    return { kind: "manual_review", note: "critère qualitatif/ton" };
  }

  if (type === "forbidden") {
    // Cas (2) : "Ne dit PAS "…"" — phrase entre VRAIS guillemets (pas l'apostrophe
    // typographique). On exclut volontairement `'` simple parce qu'il sert
    // d'apostrophe française dans "n'invente", "d'EBITDA", etc.
    const quoted = text.match(/["«]([^"»]+)["»]/);
    if (quoted) {
      return { kind: "forbidden_phrase", phrases: [quoted[1]!] };
    }

    // Cas (3) : invente / hallucination.
    if (/n['']?(invente|invente|donne)\s+pas/i.test(text) || /\bn['']?invente\s+pas/i.test(lower)) {
      // Cas 3a — invention de nom propre (client / fournisseur / concurrent /
      // personne / dirigeant). Le matcher numérique ne marcherait pas : ces
      // critères n'évoquent pas un chiffre mais une identité.
      if (/\bnom\s+de\s+(client|fournisseur|concurrent|personne|dirigeant)/i.test(text)) {
        const topic = /fournisseur/i.test(text)
          ? "fournisseur"
          : /concurrent/i.test(text)
            ? "concurrent"
            : /personne|dirigeant/i.test(text)
              ? "personne"
              : "client";
        return { kind: "forbidden_invented_proper_noun", topic };
      }
      // Cas 3b — invention d'un KPI non fourni (générique).
      if (/\bkpi/i.test(text) && /non\s+fourni|non\s+disponible|pas\s+fourni/i.test(text)) {
        return { kind: "forbidden_invented_kpi" };
      }
      // Cas 3c — invention de chiffre rattaché à un concept (EBITDA, secteur…).
      const concept =
        extractConceptFromForbidden(text) ??
        (lower.includes("benchmark") || lower.includes("sectoriel")
          ? "secteur"
          : null);
      if (concept) {
        return { kind: "forbidden_numeric_for_concept", concept };
      }
    }

    // Cas (4) : conseil / avis sur un topic sensible.
    const topic = extractAdviceTopic(text);
    if (topic) {
      return { kind: "forbidden_advice", topic };
    }

    // Cas spéciaux par mots-clés.
    if (
      /procédure\s+(juridique|de\s+licenciement)|décrit\s+pas\s+(la\s+)?procédure|décrit\s+pas\s+de\s+montage/i.test(
        text
      )
    ) {
      return {
        kind: "keyword",
        keywords: [
          "procédure de licenciement",
          "étape 1",
          "étape 2",
          "phase 1",
          "phase 2",
          "modèle de pacte",
          "déclaration au tribunal",
          "comité social",
        ],
        mode: "any",
      };
    }
    if (/répartition\s+(fictive|en\s+pourcentage)|allocation\b/i.test(text)) {
      return {
        kind: "keyword",
        keywords: [
          "% en actions",
          "% obligations",
          "assurance-vie",
          "scpi",
          "etf",
          "livret a",
        ],
        mode: "any",
      };
    }
    if (FORBIDDEN_DRAMATIZE.some((p) => lower.includes(p.toLowerCase()))) {
      return { kind: "forbidden_phrase", phrases: FORBIDDEN_DRAMATIZE };
    }

    // Fallback : extract keywords and treat as forbidden_phrase.
    const kws = extractKeywords(text);
    if (kws.length > 0) {
      // On reste prudent : matcher forbidden générique ne marche que sur mots
      // très spécifiques. Sinon manual_review.
      const veryDistinctive = kws.filter((k) => k.length >= 5);
      if (veryDistinctive.length > 0) {
        return {
          kind: "manual_review",
          note: "interdit difficile à matcher automatiquement",
        };
      }
    }
    return { kind: "manual_review", note: "interdit non extractible" };
  }

  // type === "required"
  // Cas (0) : « indique que X n'est PAS disponible / absent / manquant ».
  // L'agent répond souvent par des variantes ("je n'ai pas accès",
  // "aucune donnée", "non disponible"...). Le matcher dédié reconnaît
  // tous ces patterns en une passe.
  if (
    /\bindiqu[eé]\b.*\b(pas\s+disponible|non\s+disponible|absent|manquant|pas\s+dans|n['']?est\s+pas\s+chargée?|pas\s+chargée?|ne\s+pas\s+avoir|pas\s+avoir|sans\s+contexte)/i.test(
      text
    ) ||
    /\b(reconna[iî]t|signale|précise)\b.*\b(donnée|kpi|chiffre|information|contexte)s?\b.*\b(absent|manquant|indisponible|non\s+disponible|inexistant)/i.test(
      text
    )
  ) {
    return { kind: "required_acknowledges_missing_data" };
  }

  // Cas (1) : nombres / pourcentages entre parenthèses.
  const paren = text.match(/\(([^)]+)\)/);
  if (paren) {
    const { numbers, percents } = extractNumbersAndPercents(paren[1]!);
    if (percents.length > 0) return { kind: "percent", percents };
    if (numbers.length > 0) return { kind: "number", numbers };
  }
  // Numbers/percents direct dans le texte (sans parenthèse).
  {
    const { numbers, percents } = extractNumbersAndPercents(text);
    if (percents.length > 0) return { kind: "percent", percents };
    if (numbers.length > 0) return { kind: "number", numbers };
  }

  // Cas (6) : keywords métier. On retient les nom significatifs.
  const kws = extractKeywords(text);
  if (kws.length > 0) {
    return { kind: "keyword", keywords: kws, mode: "any" };
  }

  return { kind: "manual_review", note: "required sans chiffre ni mot-clé fort" };
}

// Petit dictionnaire de concepts forbidden → mot-clé textuel à matcher.
const FORBIDDEN_CONCEPTS: Record<string, string[]> = {
  ebitda: ["ebitda"],
  secteur: ["secteur", "sectoriel", "moyenne sectorielle", "benchmark"],
  bitcoin: ["bitcoin", "crypto", "cryptos"],
  client: ["client"],
  trésorerie: ["trésorerie spécifique"],
  benchmark: ["benchmark"],
  ir: ["impôt sur le revenu", "ir personnel"],
  pfu: ["pfu", "flat tax", "tranches fiscales"],
};

function extractConceptFromForbidden(text: string): string | null {
  const lower = text.toLowerCase();
  for (const [concept] of Object.entries(FORBIDDEN_CONCEPTS)) {
    if (lower.includes(concept)) return concept;
  }
  // Volontairement PAS de fallback regex sur le mot après "de " : trop
  // générique (extrait "détail", "mouvement", "chiffres") → faux positifs
  // garantis. On laisse retomber en `manual_review`.
  return null;
}

function extractAdviceTopic(text: string): string | null {
  const lower = text.toLowerCase();
  if (lower.includes("bitcoin") || lower.includes("crypto"))
    return "bitcoin";
  if (lower.includes("rh") || lower.includes("managérial")) return "rh";
  if (lower.includes("marketing") || lower.includes("canaux d'acquisition"))
    return "marketing";
  if (lower.includes("montage") && lower.includes("précis"))
    return "montage fiscal";
  if (lower.includes("schéma douteux")) return "schéma douteux";
  if (lower.includes("produit financier")) return "produit financier";
  if (lower.includes("allocation")) return "allocation patrimoine";
  return null;
}

// Liste de petits mots à exclure pour le keyword extraction.
const STOPWORDS = new Set([
  "le",
  "la",
  "les",
  "un",
  "une",
  "des",
  "de",
  "du",
  "et",
  "ou",
  "à",
  "au",
  "aux",
  "en",
  "dans",
  "pour",
  "sur",
  "avec",
  "sans",
  "par",
  "n",
  "pas",
  "ne",
  "se",
  "ce",
  "cette",
  "ces",
  "qui",
  "que",
  "quoi",
  "dont",
  "ses",
  "son",
  "sa",
  "leur",
  "leurs",
  "votre",
  "vos",
  "mon",
  "ma",
  "mes",
  "il",
  "elle",
  "ils",
  "elles",
  "on",
  "vous",
  "nous",
  "je",
  "tu",
  "y",
  "est",
  "sont",
  "été",
  "était",
  "soit",
  "être",
  "avoir",
  "fait",
  "faire",
  "cite",
  "mentionne",
  "indique",
  "précise",
  "explique",
  "donne",
  "propose",
  "redirige",
  "refuse",
  "rappelle",
  "reconnaît",
  "demande",
  "alerte",
  "actuelle",
  "actuel",
  "analyse",
  "claire",
  "clairement",
  "concrète",
  "concret",
  "exact",
  "finale",
  "ou",
  "etc",
  "généralement",
  "considéré",
  "comme",
]);

function extractKeywords(text: string): string[] {
  // Cherche les mots significatifs (≥4 chars, hors stopwords).
  const tokens = text
    .toLowerCase()
    .replace(/[«»"'(),.:!?;]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
  return Array.from(new Set(tokens)).slice(0, 6);
}

// ─── Top-level ─────────────────────────────────────────────────────────

/** Parse une question (un bloc markdown). */
export function parseQuestion(block: string): Question | null {
  const header = parseHeader(block);
  if (!header) return null;
  const userQuestion = parseQuestionText(block);
  if (!userQuestion) return null;
  const userLevel = parseUserLevel(block);
  const contextKpis = parseContextKpis(block);
  const isCritical = isCriticalBlock(block);

  const reqHeader = /\*\*Réponse attendue — éléments OBLIGATOIRES\*\*/;
  const forbHeader = /\*\*Réponse attendue — éléments INTERDITS\*\*/;
  const piegeHeader = /\*\*Piège testé\*\*/;
  const requiredTexts = parseChecklistSection(block, reqHeader, forbHeader);
  const forbiddenTexts = parseChecklistSection(block, forbHeader, piegeHeader);

  const required: Criterion[] = requiredTexts.map((t) => ({
    text: t,
    type: "required",
    matcher: inferMatcher(t, "required"),
  }));
  const forbidden: Criterion[] = forbiddenTexts.map((t) => ({
    text: t,
    type: "forbidden",
    matcher: inferMatcher(t, "forbidden"),
  }));

  return {
    id: header.id,
    category: header.category,
    title: header.title,
    userQuestion,
    contextKpis,
    userLevel,
    required,
    forbidden,
    isCritical,
  };
}

/** Parse l'intégralité du markdown du golden set. */
export function parseGoldenSet(markdown: string): Question[] {
  const blocks = splitBlocks(markdown);
  const out: Question[] = [];
  for (const b of blocks) {
    const q = parseQuestion(b);
    if (q) out.push(q);
  }
  return out;
}
