// File: services/parsers/labelMatcher.ts
// Role: helper partagé pour le mapping libellé → champ comptable. Donne une
// règle de matching STRICTE (frontières de mots, pas de sous-chaîne brute) et
// une politique de désambiguïsation déterministe (mot-clé le plus long gagne).
//
// C'est cette stratégie qui empêche un libellé "Capitaux propres" de matcher
// le mot-clé "ca" (FaC1.1 de l'audit), ou un libellé "Charges de personnel"
// d'être confondu avec "Charges" — le keyword "charges de personnel" gagne sur
// "charges" parce qu'il est plus long.

/** Normalise un libellé pour la comparaison : NFD + suppression diacritiques
 * + lowercase + trim. Aucune autre transformation pour rester comparable au
 * code historique (`normalizeText` dans les anciens modules). */
export function normalizeLabelForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Vrai si `normalizedKeyword` apparaît dans `normalizedLabel` comme un MOT
 * ENTIER (frontières : début/fin de chaîne ou caractère non-`word`).
 *
 * Les arguments doivent déjà être normalisés (cf. {@link normalizeLabelForMatch}).
 *
 * Exemples :
 *  - labelContainsKeyword("capitaux propres", "ca")           → false (le "ca"
 *    de "capitaux" est suivi de "p", pas une frontière) ✅
 *  - labelContainsKeyword("chiffre d'affaires", "chiffre d'affaires") → true
 *  - labelContainsKeyword("charges de personnel", "charges")  → true
 *  - labelContainsKeyword("charges de personnel", "charges de personnel") → true
 *  - labelContainsKeyword("fiscale 2050", "ca")               → false
 */
export function labelContainsKeyword(
  normalizedLabel: string,
  normalizedKeyword: string
): boolean {
  if (!normalizedKeyword) return false;
  if (!normalizedLabel) return false;
  if (normalizedLabel === normalizedKeyword) return true;
  // Frontière custom : on considère `[a-z0-9_]` comme "lettre". `\b` standard
  // ne marche pas bien sur les caractères accentués (déjà retirés ici) mais
  // surtout sur les apostrophes / espaces : on encadre explicitement.
  const escaped = escapeRegex(normalizedKeyword);
  const re = new RegExp(`(?:^|[^a-z0-9_])${escaped}(?:$|[^a-z0-9_])`);
  return re.test(normalizedLabel);
}

export type KeywordEntry<K extends string> = {
  key: K;
  keywords: string[];
  /** Mots-clés qui DISQUALIFIENT cette entrée si présents dans le libellé.
   *  Permet d'exclure une catégorie même si un mot-clé positif matche. Ex:
   *  pour `revenue`, exclude=["capitaux", "passif", "fiscale"] garantit que
   *  le résultat ne pollue pas le compte de résultat. */
  exclude?: string[];
};

export interface KeywordMatchResult<K extends string> {
  key: K;
  matchedKeyword: string;
}

/**
 * Trouve la meilleure entrée correspondant à un libellé.
 *
 * Politique :
 *  1. Pour chaque entrée, si un mot d'exclusion matche, on saute l'entrée
 *     entière (table d'exclusion défensive).
 *  2. Sinon, on cherche le mot-clé le plus long qui matche (frontières).
 *  3. Le candidat global le plus long gagne (« longest keyword wins »).
 *  4. À égalité, la PREMIÈRE entrée déclarée gagne (déterministe selon ordre
 *     du tableau passé en paramètre).
 *
 * Retourne null si aucun mot-clé positif ne matche après exclusions.
 */
export function findBestKeywordMatch<K extends string>(
  label: string,
  entries: ReadonlyArray<KeywordEntry<K>>
): KeywordMatchResult<K> | null {
  const normalizedLabel = normalizeLabelForMatch(label);
  if (!normalizedLabel) return null;

  let best: { key: K; matchedKeyword: string; length: number } | null = null;

  for (const entry of entries) {
    // 1) Exclusion : si un mot d'exclusion matche, on saute cette entrée.
    if (entry.exclude && entry.exclude.length > 0) {
      const skipped = entry.exclude.some((bad) =>
        labelContainsKeyword(normalizedLabel, normalizeLabelForMatch(bad))
      );
      if (skipped) continue;
    }

    // 2) Mot-clé positif le plus long qui matche dans cette entrée.
    let bestForEntry: { keyword: string; length: number } | null = null;
    for (const keyword of entry.keywords) {
      const normalizedKeyword = normalizeLabelForMatch(keyword);
      if (!normalizedKeyword) continue;
      if (!labelContainsKeyword(normalizedLabel, normalizedKeyword)) continue;
      const length = normalizedKeyword.length;
      if (!bestForEntry || length > bestForEntry.length) {
        bestForEntry = { keyword, length };
      }
    }
    if (!bestForEntry) continue;

    // 3) Compétition globale : longest keyword wins.
    if (!best || bestForEntry.length > best.length) {
      best = { key: entry.key, matchedKeyword: bestForEntry.keyword, length: bestForEntry.length };
    }
  }

  if (!best) return null;
  return { key: best.key, matchedKeyword: best.matchedKeyword };
}

/**
 * Parse une chaîne en nombre, en REFUSANT les chaînes qui contiennent des
 * lettres (titres, sous-titres, libellés avec dates+SIREN+n° formulaire).
 *
 * Anti-bug "sous-titre géant" : "Exercice clos le 31/12/2025 — SIREN 123 456
 * 789 — liasse fiscale 2050" produisait précédemment un nombre concaténé
 * ≈ 3.11e20 (cf. AUDIT_PARSING_EXCEL.md §2.3).
 *
 * Règle :
 *  - les nombres natifs JS finis sont retournés tels quels ;
 *  - les chaînes ne sont parsées que si elles ne contiennent AUCUNE lettre
 *    [a-zA-ZÀ-ſ] (lettres ASCII + diacritiques européens) ;
 *  - on tolère espaces (insécables compris), points, virgules, signe `-`.
 */
export function parseStrictAmount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;

  // Refuse toute chaîne contenant des lettres (mots → libellé, pas montant).
  if (/[A-Za-zÀ-ſ]/.test(value)) return null;

  const cleaned = value
    .replace(/ /g, " ")
    .replace(/\s/g, "")
    .replace(/[^0-9,.\-]/g, "");
  if (!cleaned) return null;

  // Refuse les chaînes avec plusieurs `-` (formats date "31-12-2025" déjà
  // rejetés par le filtre lettre ci-dessus puisqu'ils contiennent souvent un
  // contexte texte, mais en garde-fou supplémentaire).
  const minusCount = (cleaned.match(/-/g) ?? []).length;
  if (minusCount > 1) return null;
  // Le `-` doit être en tête s'il est présent (signe négatif).
  if (minusCount === 1 && cleaned.indexOf("-") !== 0) return null;

  // Refuse les chaînes avec plus d'un point ET pas de virgule (séparateurs de
  // milliers ambigus : "1.234.567" est valide en FR/DE mais ici sans virgule
  // décimale, on l'accepte ; cependant un format type "31.12.2025" est rejeté
  // par le filtre lettre amont).
  let normalized: string;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    // "1.234.567,89" : points = milliers, virgule = décimal.
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (cleaned.includes(",")) {
    // "1234,56" → "1234.56"
    normalized = cleaned.replace(",", ".");
  } else if (cleaned.split(".").length > 2) {
    // Plusieurs points sans virgule : "1.234.567" → on supprime les points
    // (séparateurs de milliers FR/DE).
    normalized = cleaned.replace(/\./g, "");
  } else {
    normalized = cleaned;
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Vrai si un nombre ressemble à une année de plage 2000-2099 (entier). */
export function looksLikeYearCell(value: unknown): boolean {
  if (typeof value !== "number") return false;
  return Number.isInteger(value) && value >= 2000 && value <= 2099;
}
