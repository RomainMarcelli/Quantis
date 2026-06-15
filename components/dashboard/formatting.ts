// File: components/dashboard/formatting.ts
// Role: centralise les helpers de formatage (EUR, %, nombres, mois) utilises par les composants dashboard.

/**
 * Label affiché à la place d'une valeur KPI absente (null). Remplace l'ancien
 * "N/D" pour signifier explicitement à l'utilisateur que le parsing/calcul
 * n'a pas produit de résultat — au lieu de laisser penser que la valeur est
 * vraiment indisponible. Centralisé pour éviter la dérive de wording entre
 * tuiles, tooltips et cartes de score.
 */
export const INSUFFICIENT_DATA_LABEL = "Données insuffisantes";

// Helper centralise pour formater les devises en EUR de maniere consistente.
export function formatCurrency(value: number | null): string {
  if (value === null) {
    return INSUFFICIENT_DATA_LABEL;
  }

  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0
  }).format(value);
}

/** Échelle de la valeur passée à `formatPercent` (jamais devinée). */
export type PercentInputScale = "percent" | "ratio";

/**
 * Formate un pourcentage. L'ÉCHELLE de la valeur est EXPLICITE, jamais devinée.
 *
 * L'ancienne heuristique « si |valeur| ≤ 1 alors ×100 » affichait au centuple
 * les valeurs DÉJÀ en pourcentage mais inférieures à 1 : une marge EBITDA réelle
 * de 0,8 % (stockée `0.8` par kpiEngine via `percent()`) devenait « 80,0 % ».
 *
 *   - "percent" (défaut) : la valeur est DÉJÀ un pourcentage (6.5 → « 6,5 % » ;
 *     0.8 → « 0,8 % »). C'est le cas de tous les KPI `unit:"percent"` du registre
 *     (stockés ×100) et de tous les formateurs qui dispatchent sur `unit`.
 *   - "ratio" : la valeur est un ratio 0–1 à convertir (0.085 → « 8,5 % »).
 *     Réservé aux rares appelants qui passent un ratio brut (TMSCV, solvabilité,
 *     ROE/ROCE via le benchmark) — ils l'indiquent EXPLICITEMENT.
 */
export function formatPercent(
  value: number | null,
  digits: number = 1,
  scale: PercentInputScale = "percent"
): string {
  if (value === null) {
    return INSUFFICIENT_DATA_LABEL;
  }

  const asPercent = scale === "ratio" ? value * 100 : value;
  return `${asPercent.toFixed(digits)}%`;
}

// Helper compact pour les nombres simples avec separateur FR.
export function formatNumber(value: number | null, digits: number = 1): string {
  if (value === null) {
    return INSUFFICIENT_DATA_LABEL;
  }

  return new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: digits
  }).format(value);
}

// Helper metier dedie runway (en mois).
export function formatMonths(value: number | null): string {
  if (value === null) {
    return INSUFFICIENT_DATA_LABEL;
  }

  return `${value.toFixed(1)} mois`;
}
