// File: services/parsers/financialFactsExtractor.ts
// Role: extraction des "legacy facts" (revenue/expenses/payroll/treasury/
// receivables/payables/inventory) depuis une feuille Excel sérialisée ou un
// texte brut (PDF V1 fallback).
//
// Refonte du 2026-06-09 — Couche 2 du fix EXCEL :
//  - matching libellé STRICT (frontières de mots, plus de `includes` brut) ;
//  - politique "longest keyword wins" pour départager (cf. labelMatcher) ;
//  - table d'EXCLUSION pour `revenue` (capitaux/passif/fiscale) afin d'éviter
//    le bug pivot "CA = CA + Capitaux propres" ;
//  - assignation `=` (la PREMIÈRE ligne pertinente gagne) au lieu de l'ancien
//    `+=` qui produisait des sommes silencieuses ;
//  - parseAmount strict (cf. parseStrictAmount) qui refuse les chaînes mêlant
//    texte et chiffres (anti "Exercice clos le 31/12/2025 … liasse 2050") ;
//  - sélection de la colonne N (année la plus récente) quand l'en-tête donne
//    un indice (clés "2025"/"2024"…). Sinon : premier numérique non-année.
//
// Aucune cellule numérique n'est jamais sommée à travers les lignes : ce
// module n'agrège PLUS, il sélectionne. Les agrégations restent de la
// responsabilité de mapRawDataToMappedFinancialData / kpiEngine.

import {
  findBestKeywordMatch,
  labelContainsKeyword,
  normalizeLabelForMatch,
  parseStrictAmount,
  type KeywordEntry,
} from "@/services/parsers/labelMatcher";
import type { FinancialFacts, ParsedMetric } from "@/types/analysis";

type FactKey = keyof FinancialFacts;

/** Table de mots-clés stricte pour les "legacy facts" simplifiés.
 *
 *  Notes de design :
 *   - on a RETIRÉ le mot-clé `"ca"` (2 lettres, source du bug pivot) ;
 *   - `revenue` exclut explicitement les libellés bilan ("capitaux", "passif",
 *     "fiscale", "actif") qui n'ont rien à voir avec le CA ;
 *   - `expenses` garde `"charges"` mais sera surclassé par les keywords plus
 *     longs (`"charges de personnel"` → payroll, `"charges d'exploitation"`
 *     → expenses spécifique, etc.) via la politique longest-wins. */
const KEYWORD_ENTRIES: ReadonlyArray<KeywordEntry<FactKey>> = [
  {
    key: "revenue",
    keywords: [
      "chiffre d'affaires",
      "chiffre d affaires",
      "ventes",
      "produits d'exploitation",
      "produits d exploitation",
      "total des produits d'exploitation",
      "revenue",
    ],
    exclude: ["capitaux", "passif", "fiscale", "actif"],
  },
  {
    key: "expenses",
    keywords: [
      "charges d'exploitation",
      "charges d exploitation",
      "total des charges",
      "total charges",
      "depenses",
      "expenses",
      "charges",
    ],
    // "Charges de personnel" → battu par `payroll` (mot-clé plus long), donc
    // pas besoin d'exclure ici. "Charges sociales" → idem battu par payroll.
  },
  {
    key: "payroll",
    keywords: [
      "charges de personnel",
      "remunerations du personnel",
      "remunerations",
      "remuneration",
      "salaires et traitements",
      "salaires",
      "paie",
      "payroll",
    ],
    exclude: ["capitaux", "passif", "actif"],
  },
  {
    key: "treasury",
    keywords: [
      "tresorerie",
      "disponibilites",
      "banque",
      "cash",
      "tresorerie nette",
    ],
  },
  {
    key: "receivables",
    keywords: [
      "creances clients",
      "clients et comptes rattaches",
      "creances",
      "receivables",
    ],
  },
  {
    key: "payables",
    keywords: [
      "dettes fournisseurs",
      "fournisseurs et comptes rattaches",
      "fournisseurs",
      "payables",
    ],
  },
  {
    key: "inventory",
    keywords: ["stocks", "stock", "inventaire", "inventory"],
  },
];

const FACT_KEYS: FactKey[] = [
  "revenue",
  "expenses",
  "payroll",
  "treasury",
  "receivables",
  "payables",
  "inventory",
];

/**
 * Extrait les facts depuis une liste de rows déjà mises en objet par
 * sheet_to_json (sans `header:1`).
 *
 * Algorithme par ligne :
 *  1. Identifier la cellule "label" : c'est la première valeur de type string
 *     qui contient au moins une lettre. Si pas de label utilisable → skip.
 *  2. Identifier l'amount : on regarde d'abord les clés qui ressemblent à
 *     une année (2000-2099) et on prend la plus récente. Sinon, premier
 *     numérique non-année. Les chaînes texte ne sont parsées par
 *     parseStrictAmount QUE si elles ne contiennent aucune lettre.
 *  3. Match strict libellé → fact key. Premier hit gagnant non écrasé par
 *     un nouveau hit (politique "first wins") pour éviter les sommes.
 */
export function extractFinancialFactsFromRows(
  rows: Record<string, unknown>[]
): { facts: FinancialFacts; metrics: ParsedMetric[] } {
  const facts: Partial<Record<FactKey, number>> = {};
  // Mémorise pour chaque fact la longueur du keyword qui l'a gagné, afin de
  // permettre un éventuel "upgrade" si une ligne ultérieure matche un keyword
  // plus spécifique (rare mais utile pour les liasses où l'ordre des lignes
  // varie).
  const matchedKeywordLen: Partial<Record<FactKey, number>> = {};

  // Pour le choix de la colonne N, on regarde l'ensemble des clés de la
  // première row qui ressemblent à des années — la max est notre "colonne N".
  const preferredYearKey = detectPreferredYearKey(rows);

  for (const row of rows) {
    const { label, amount } = extractLabelAndAmount(row, preferredYearKey);
    if (!label || amount === null) continue;

    const match = findBestKeywordMatch(label, KEYWORD_ENTRIES);
    if (!match) continue;

    const keywordLen = normalizeLabelForMatch(match.matchedKeyword).length;
    const previousLen = matchedKeywordLen[match.key];
    if (typeof facts[match.key] === "number" && typeof previousLen === "number" && previousLen >= keywordLen) {
      // On garde la 1re occurrence (ou la plus spécifique déjà vue).
      continue;
    }
    facts[match.key] = amount;
    matchedKeywordLen[match.key] = keywordLen;
  }

  return buildFactsAndMetrics(facts);
}

/**
 * Extrait les facts depuis un texte brut (PDF V1 fallback). Recherche pour
 * chaque keyword sa première occurrence en frontière de mot, puis capture
 * la première séquence numérique qui suit.
 *
 * Politique : premier hit gagnant (`=` non écrasé).
 */
export function extractFinancialFactsFromText(
  text: string
): { facts: FinancialFacts; metrics: ParsedMetric[] } {
  if (!text || typeof text !== "string") return buildFactsAndMetrics({});
  const normalized = normalizeLabelForMatch(text);
  const facts: Partial<Record<FactKey, number>> = {};
  const matchedKeywordLen: Partial<Record<FactKey, number>> = {};

  for (const entry of KEYWORD_ENTRIES) {
    // Garde-fou exclusions : si une des balises d'exclusion est extrêmement
    // proche du keyword, on saute. Trop coûteux à implémenter proprement
    // sur du texte libre — pour le V1 PDF, on s'appuie sur le tri longest-wins
    // déjà fait par findBestKeywordMatch côté tabulaire et on prend ici
    // simplement le premier match net.
    for (const keyword of entry.keywords) {
      const normalizedKeyword = normalizeLabelForMatch(keyword);
      if (!normalizedKeyword) continue;
      const escaped = normalizedKeyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(
        `(?:^|[^a-z0-9_])${escaped}(?:$|[^a-z0-9_])[^\\d-]{0,40}(-?[\\d\\s.,]+)`,
        "i"
      );
      const match = normalized.match(re);
      if (!match?.[1]) continue;
      const amount = parseStrictAmount(match[1].trim());
      if (amount === null) continue;
      const previousLen = matchedKeywordLen[entry.key];
      if (typeof facts[entry.key] === "number" && typeof previousLen === "number" && previousLen >= normalizedKeyword.length) {
        continue;
      }
      facts[entry.key] = Math.abs(amount);
      matchedKeywordLen[entry.key] = normalizedKeyword.length;
      break; // un seul keyword suffit par entrée — premier match net
    }
  }

  return buildFactsAndMetrics(facts);
}

/** Fusionne plusieurs FinancialFacts en sommant chaque champ (utilisé en
 *  amont du pipeline pour combiner les facts de plusieurs fichiers). */
export function mergeFinancialFacts(items: FinancialFacts[]): FinancialFacts {
  const merged: Partial<Record<FactKey, number>> = {};
  for (const item of items) {
    for (const key of FACT_KEYS) {
      const v = item[key];
      if (v === null) continue;
      merged[key] = (merged[key] ?? 0) + v;
    }
  }
  return toFinancialFacts(merged);
}

// ─── Helpers ───────────────────────────────────────────────────────────────

const LABEL_RE = /[A-Za-zÀ-ſ]/;

/** Identifie la clé "année" parmi les colonnes (clés des objets row) qui
 *  contient l'année la plus récente — on prendra cette colonne comme valeur
 *  prioritaire ("colonne N"). Retourne null si pas de clé année trouvée. */
function detectPreferredYearKey(rows: Record<string, unknown>[]): string | null {
  if (rows.length === 0) return null;
  // Cherche les clés qui sont des entiers dans [2000, 2099] (sous forme string
  // ou nombre — JS keys sont des strings).
  const candidates: Array<{ key: string; year: number }> = [];
  for (const row of rows.slice(0, 3)) {
    for (const key of Object.keys(row)) {
      const trimmed = key.trim();
      if (!/^20\d{2}$/.test(trimmed)) continue;
      const year = Number(trimmed);
      if (year >= 2000 && year <= 2099) {
        candidates.push({ key, year });
      }
    }
    if (candidates.length > 0) break;
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.year - a.year);
  return candidates[0]!.key;
}

/** Extrait le couple (label, amount) d'une row.
 *  - label = première valeur string contenant des lettres
 *  - amount = valeur de la `preferredYearKey` si dispo ; sinon premier
 *    numérique non-année rencontré */
function extractLabelAndAmount(
  row: Record<string, unknown>,
  preferredYearKey: string | null
): { label: string | null; amount: number | null } {
  let label: string | null = null;
  for (const v of Object.values(row)) {
    if (typeof v === "string" && LABEL_RE.test(v)) {
      label = v;
      break;
    }
  }
  if (!label) return { label: null, amount: null };

  if (preferredYearKey && Object.prototype.hasOwnProperty.call(row, preferredYearKey)) {
    const raw = row[preferredYearKey];
    const v = parseStrictAmount(raw);
    if (v !== null && !isYearLike(v)) {
      return { label, amount: v };
    }
  }

  // Fallback : premier numérique non-année dans la row.
  for (const v of Object.values(row)) {
    const parsed = parseStrictAmount(v);
    if (parsed === null) continue;
    if (isYearLike(parsed)) continue;
    return { label, amount: parsed };
  }
  return { label, amount: null };
}

function isYearLike(value: number): boolean {
  return Number.isInteger(value) && value >= 2000 && value <= 2099;
}

function buildFactsAndMetrics(
  facts: Partial<Record<FactKey, number>>
): { facts: FinancialFacts; metrics: ParsedMetric[] } {
  const metrics: ParsedMetric[] = [];
  for (const key of FACT_KEYS) {
    const v = facts[key];
    if (typeof v !== "number") continue;
    metrics.push({ key, label: LABELS[key], value: v, confidence: "medium" });
  }
  return { facts: toFinancialFacts(facts), metrics };
}

function toFinancialFacts(facts: Partial<Record<FactKey, number>>): FinancialFacts {
  return {
    revenue: facts.revenue ?? null,
    expenses: facts.expenses ?? null,
    payroll: facts.payroll ?? null,
    treasury: facts.treasury ?? null,
    receivables: facts.receivables ?? null,
    payables: facts.payables ?? null,
    inventory: facts.inventory ?? null,
  };
}

const LABELS: Record<FactKey, string> = {
  revenue: "Chiffre d'affaires",
  expenses: "Charges",
  payroll: "Masse salariale",
  treasury: "Tresorerie",
  receivables: "Creances clients",
  payables: "Dettes fournisseurs",
  inventory: "Stocks",
};

// Re-export pour les anciens consommateurs qui pouvaient en avoir besoin.
export { labelContainsKeyword };
