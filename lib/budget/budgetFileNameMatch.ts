// File: lib/budget/budgetFileNameMatch.ts
// Helper PUR — décide si un nom de fichier importé semble correspondre à
// l'entreprise active OU à un de ses documents déjà importés. Si AUCUN
// match → l'UI affiche une modale de confirmation bloquante avant l'import,
// pour éviter d'importer un budget sur la MAUVAISE entreprise.
//
// La détection est volontairement TOLÉRANTE (pas d'égalité stricte) : on
// retire les mots génériques ("budget", années, "previsionnel", etc.), on
// normalise (accents, ponctuation), puis on cherche soit une inclusion
// soit un token significatif partagé. Mieux vaut un faux positif (import
// fluide) qu'un faux négatif (modale qui apparaît tout le temps).

/** Mots génériques retirés avant comparaison (ne portent aucune info entreprise). */
const GENERIC_TOKENS = new Set([
  "budget",
  "budgets",
  "previsionnel",
  "previsionnelle",
  "previsionnels",
  "previsionnelles",
  "comptes",
  "compte",
  "bilan",
  "bilans",
  "doc",
  "docs",
  "document",
  "documents",
  "fichier",
  "fichiers",
  "annexe",
  "annexes",
  "liasse",
  "liasses",
  "ca",
  "edition",
  "final",
  "draft",
  "v1",
  "v2",
  "v3",
]);

/** Tokens trop courts pour être discriminants (de/du/sa/la/le/co...). */
const MIN_TOKEN_LENGTH = 3;

/**
 * Normalise une chaîne pour comparaison :
 *  - minuscules
 *  - sans accents (NFD)
 *  - sans extension (.xlsx, .xls, .csv, .pdf)
 *  - sans ponctuation / underscores / tirets → remplacés par espaces
 *  - sans chiffres (années, "2026", etc.)
 *  - tokens génériques retirés
 *  - tokens < MIN_TOKEN_LENGTH retirés
 */
export function normalizeForMatch(input: string): string[] {
  if (!input) return [];
  let s = input.toLowerCase();
  // strip extension
  s = s.replace(/\.(xlsx|xls|csv|pdf|ods)$/i, "");
  // strip accents
  s = s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  // remove digits (years etc.)
  s = s.replace(/[0-9]+/g, " ");
  // punctuation → space
  s = s.replace(/[^a-z]/g, " ");
  const tokens = s
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= MIN_TOKEN_LENGTH)
    .filter((t) => !GENERIC_TOKENS.has(t));
  return tokens;
}

/** Concatène les tokens normalisés en une chaîne unique (pour inclusion test). */
function joinTokens(tokens: string[]): string {
  return tokens.join(" ");
}

/**
 * Tokens partagés entre 2 listes — match si un token est présent dans les
 * deux. Strictement basé sur l'égalité (les tokens sont déjà normalisés).
 */
function sharesToken(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const set = new Set(a);
  return b.some((t) => set.has(t));
}

/** Inclusion mutuelle : la chaîne A contient un token de B ou inversement. */
function includesAnyToken(haystackJoined: string, needles: string[]): boolean {
  if (!haystackJoined || needles.length === 0) return false;
  return needles.some((t) => haystackJoined.includes(t));
}

export type BudgetFileNameMatchParams = {
  /** Nom brut du fichier importé (avec extension). */
  fileName: string;
  /** Nom de l'entreprise active. */
  companyName: string;
  /** Noms des documents déjà importés pour cette entreprise. */
  existingDocumentNames?: ReadonlyArray<string>;
};

/**
 * `needsConfirmation = true` si le nom de fichier ne semble correspondre NI
 * à l'entreprise active, NI à aucun document déjà importé pour celle-ci.
 *
 * Garde-fou : si on a 0 token significatif après normalisation (ex: fichier
 * "Budget_2026.xlsx" sans nom), on demande confirmation par sécurité.
 */
export function needsBudgetImportConfirmation(
  params: BudgetFileNameMatchParams,
): boolean {
  const fileTokens = normalizeForMatch(params.fileName);
  if (fileTokens.length === 0) {
    // Aucun token discriminant — on ne peut pas valider la correspondance.
    return true;
  }

  const companyTokens = normalizeForMatch(params.companyName);
  const fileJoined = joinTokens(fileTokens);
  const companyJoined = joinTokens(companyTokens);

  // Match entreprise : inclusion mutuelle OU token partagé.
  if (companyTokens.length > 0) {
    if (
      includesAnyToken(fileJoined, companyTokens) ||
      includesAnyToken(companyJoined, fileTokens) ||
      sharesToken(fileTokens, companyTokens)
    ) {
      return false;
    }
  }

  // Match documents existants : si UN document partage un token avec le
  // fichier importé, c'est suffisant.
  for (const doc of params.existingDocumentNames ?? []) {
    const docTokens = normalizeForMatch(doc);
    if (sharesToken(fileTokens, docTokens)) {
      return false;
    }
  }

  return true;
}
