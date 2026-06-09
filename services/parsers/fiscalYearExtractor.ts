// File: services/parsers/fiscalYearExtractor.ts
// Role: extraction robuste de l'année d'exercice à partir d'un texte brut
// (PDF ou Excel). Donne la priorité aux dates de clôture explicites
// ("exercice clos le JJ/MM/AAAA", "au 31/12/AAAA") et EXCLUT les nombres
// qui sont en réalité des numéros de formulaires Cerfa de la liasse fiscale
// française (2050, 2051, 2052, 2053, 2054-2059, 2033, 2031, 2035, 2065),
// historiquement confondus avec des années par une regex /20\d{2}/ naïve.

// Numéros de formulaires Cerfa de la liasse fiscale française à NE PAS
// confondre avec une année d'exercice. Source : impots.gouv.fr.
//  - 2050, 2051        : bilan (actif / passif)
//  - 2052, 2053        : compte de résultat
//  - 2054 → 2059       : annexes (immos, amortissements, provisions, etc.)
//  - 2033 (A à G)      : liasse régime simplifié BIC
//  - 2031              : déclaration BIC
//  - 2035              : déclaration BNC
//  - 2065              : déclaration IS
const FORM_NUMBERS = new Set<number>([
  2031, 2033, 2035,
  2050, 2051, 2052, 2053, 2054, 2055, 2056, 2057, 2058, 2059,
  2065,
]);

const FORM_CONTEXT_PATTERN =
  /(formulaire|cerfa|imprim[eé]|liasse|tableau|annexe|feuillet|n[°ºo]\s*|sd\b|-sd\b)/i;

const CLOSING_DATE_PATTERNS: RegExp[] = [
  // "exercice clos le 31/12/2025" (avec ou sans accent, jour/mois variable)
  /exercice\s+clos\s+(?:le\s+)?\d{1,2}[\/\-.]\d{1,2}[\/\-.](\d{4})/gi,
  // "clôture au 31/12/2025" / "cloture au 31-12-2025"
  /cl[oô]ture\s+(?:au\s+)?\d{1,2}[\/\-.]\d{1,2}[\/\-.](\d{4})/gi,
  // "période du JJ/MM/AAAA au JJ/MM/AAAA" → on prend la 2e date
  /p[eé]riode\s+du\s+\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}\s+au\s+\d{1,2}[\/\-.]\d{1,2}[\/\-.](\d{4})/gi,
  // "du JJ/MM/AAAA au 31/12/AAAA"
  /du\s+\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}\s+au\s+\d{1,2}[\/\-.]\d{1,2}[\/\-.](\d{4})/gi,
  // "au 31/12/2025" simple
  /\bau\s+\d{1,2}[\/\-.]\d{1,2}[\/\-.](\d{4})/gi,
  // "31/12/2025" en fin de phrase d'exercice (capture conservatrice).
  // (?<![0-9]) plutôt que \b pour autoriser les contextes type
  // "Quantis_Liasse_31-12-2025.xlsx" où "_31" n'a pas de word boundary.
  /(?<![0-9])31[\/\-.]12[\/\-.](\d{4})/g,
];

const EXERCICE_YEAR_PATTERN = /\b(?:exercice|ann[eé]e|fiscal(?:e)?)\s+(\d{4})/gi;

function isPlausibleYear(year: number, maxYear: number): boolean {
  return Number.isFinite(year) && year >= 2000 && year <= maxYear;
}

/**
 * Vrai si la position `index` dans `text` correspond à un numéro de formulaire
 * Cerfa (ex: "formulaire 2050", "liasse 2033", "n° 2052", "2050-SD"). On
 * inspecte une petite fenêtre de contexte avant ET après le nombre.
 */
function isFormNumberContext(text: string, index: number, length: number): boolean {
  const before = text.slice(Math.max(0, index - 24), index);
  const after = text.slice(index + length, index + length + 6);
  return FORM_CONTEXT_PATTERN.test(before) || /^-?sd\b/i.test(after);
}

/**
 * Extrait l'année d'exercice depuis un texte brut.
 *
 * Ordre de résolution :
 *  1. Date de clôture explicite ("exercice clos le 31/12/AAAA", "au 31/12/AAAA"...)
 *  2. Année près d'un marqueur d'exercice ("exercice AAAA", "année AAAA")
 *  3. Fallback générique /(20\d{2})/ filtré : on exclut les numéros de
 *     formulaires Cerfa, ainsi que tout nombre dont le contexte immédiat est
 *     un marqueur de formulaire.
 *
 * @param text       texte brut à analyser (PDF, Excel sérialisé…)
 * @param options.maxYear  borne supérieure de plausibilité (def. currentYear+1)
 * @returns l'année détectée ou null
 */
export function extractFiscalYearFromText(
  text: string,
  options: { maxYear?: number } = {}
): number | null {
  if (!text || typeof text !== "string") return null;
  const maxYear = options.maxYear ?? new Date().getFullYear() + 1;

  // 1) Date de clôture explicite — source la plus fiable.
  for (const pattern of CLOSING_DATE_PATTERNS) {
    pattern.lastIndex = 0;
    const candidates: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const y = Number(match[1]);
      if (isPlausibleYear(y, maxYear)) candidates.push(y);
    }
    if (candidates.length > 0) {
      // Plusieurs exercices clos peuvent être mentionnés dans un même doc
      // (ex: N et N-1 en comparatif). On prend le plus récent.
      return Math.max(...candidates);
    }
  }

  // 2) Année près d'un marqueur d'exercice.
  {
    const pattern = EXERCICE_YEAR_PATTERN;
    pattern.lastIndex = 0;
    const candidates: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const y = Number(match[1]);
      if (isPlausibleYear(y, maxYear)) candidates.push(y);
    }
    if (candidates.length > 0) return Math.max(...candidates);
  }

  // 3) Fallback : balayage /20\d{2}/ en excluant les n° de formulaires.
  const generic = /\b(20\d{2})\b/g;
  const filtered: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = generic.exec(text)) !== null) {
    const y = Number(m[1]);
    if (!isPlausibleYear(y, maxYear)) continue;
    if (FORM_NUMBERS.has(y) && isFormNumberContext(text, m.index, m[1].length)) continue;
    // Même hors plage des formulaires connus, si le contexte crie "formulaire",
    // on saute (garde-fou défensif pour les futurs ajouts Cerfa).
    if (isFormNumberContext(text, m.index, m[1].length)) continue;
    filtered.push(y);
  }
  if (filtered.length === 0) return null;
  return Math.max(...filtered);
}

/**
 * Variante pour une valeur unitaire (cellule Excel, nom de fichier, etc.) :
 * on accepte un nombre brut, une Date ou une chaîne. Les numéros de
 * formulaires en contexte sont déjà filtrés via {@link extractFiscalYearFromText}.
 */
export function extractFiscalYearFromValue(
  value: unknown,
  options: { maxYear?: number } = {}
): number | null {
  const maxYear = options.maxYear ?? new Date().getFullYear() + 1;

  if (typeof value === "number" && Number.isFinite(value)) {
    const rounded = Math.round(value);
    // Un nombre nu (cellule Excel) sans contexte textuel : on rejette les
    // n° de formulaires connus pour ne pas les confondre avec une année.
    if (FORM_NUMBERS.has(rounded)) return null;
    return isPlausibleYear(rounded, maxYear) ? rounded : null;
  }

  if (value instanceof Date) {
    const y = value.getUTCFullYear();
    return Number.isFinite(y) && y >= 2000 && y <= maxYear ? y : null;
  }

  if (typeof value !== "string") return null;
  return extractFiscalYearFromText(value, { maxYear });
}

export const __INTERNAL__ = { FORM_NUMBERS, FORM_CONTEXT_PATTERN };
