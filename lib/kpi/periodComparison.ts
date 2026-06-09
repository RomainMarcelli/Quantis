// File: lib/kpi/periodComparison.ts
// Role: calcul centralisé d'une comparaison entre une valeur courante et une
// valeur de référence (période précédente N-1 aujourd'hui, budget demain).
//
// CONCEPTION RÉUTILISABLE
// ───────────────────────
// La même fonction sert pour :
//   - comparaison N vs N-1 (cas actuel — kpiCard + dashboard)
//   - comparaison réel vs budget (futur — quand on ajoutera le budget prévisionnel)
//   - n'importe quelle comparaison "valeur observée vs valeur cible"
//
// Le sens (`higherIsBetter`) vient en paramètre — l'appelant le résout
// typiquement via `isHigherBetter(thresholds)` de `kpiDiagnostic.ts` (true
// pour CA / EBITDA / marges, false pour DSO / BFR / gearing / charges).
//
// La FONCTION ne fait PAS le formatage (€, %, jours). C'est le rôle du
// composant de rendu (KpiCardLayout) qui connaît l'unité du KPI.

/**
 * Résultat d'une comparaison.
 *
 * - `deltaAbs`  : variation en valeur absolue (current − reference). Toujours
 *   défini si les deux valeurs sont finies.
 * - `deltaPct`  : variation relative en POURCENTAGE (ex. -3.8 pour -3,8 %).
 *   `null` si la référence est 0 (division par zéro) — l'appelant doit alors
 *   afficher uniquement le volume.
 * - `isPositive` : true si la variation va dans le sens favorable au KPI,
 *   false si elle va dans le sens défavorable, `null` si la direction du KPI
 *   n'est pas définie OU si la variation est nulle (sens indéfinissable).
 *
 *   Ex. CA (higherIsBetter=true) : +5 % → isPositive=true ; -5 % → false.
 *   Ex. BFR (higherIsBetter=false) : +5 % → isPositive=false ; -5 % → true.
 *
 *   ⚠ Ce flag est INDÉPENDANT de la couleur de la flèche dans l'UI actuelle
 *   (cf. KpiCardLayout — choix produit "vue intuitive" : hausse=vert,
 *   baisse=rouge, indépendamment du sens du KPI). Il reste néanmoins utile
 *   pour : (a) l'analyse côté serveur (prompt IA, exports),
 *   (b) une variante future "vue qualitative" du dashboard.
 */
export type PeriodComparison = {
  deltaAbs: number;
  deltaPct: number | null;
  isPositive: boolean | null;
};

/**
 * Calcule la comparaison entre deux valeurs numériques.
 *
 * @param current        Valeur observée (période courante).
 * @param reference      Valeur de référence (période précédente, budget…).
 * @param higherIsBetter Direction favorable du KPI :
 *                       - true  → augmenter est bénéfique (CA, EBITDA, marge…)
 *                       - false → diminuer est bénéfique (DSO, BFR, gearing…)
 *                       - null  → direction non déterminable (KPI sans seuils
 *                         exploitables) — `isPositive` retournera `null`.
 *
 * @returns
 *   - `null` si l'une des deux valeurs n'est pas un nombre fini.
 *   - sinon `{ deltaAbs, deltaPct, isPositive }`.
 *
 * Note : `deltaPct` est calculé via `Math.abs(reference)` au dénominateur
 * (cohérent avec le helper historique `buildKpiTrend` et `computeVariation`
 * de `KpiCardLayout`) — préserve le signe de la variation tout en évitant
 * les inversions quand `reference` est négatif (ex. résultat net déficitaire).
 */
export function computePeriodComparison(
  current: number | null | undefined,
  reference: number | null | undefined,
  higherIsBetter: boolean | null
): PeriodComparison | null {
  if (
    typeof current !== "number" ||
    typeof reference !== "number" ||
    !Number.isFinite(current) ||
    !Number.isFinite(reference)
  ) {
    return null;
  }

  const deltaAbs = current - reference;

  // Garde-fou division par zéro : aucun pourcentage exploitable. L'appelant
  // affiche uniquement le delta absolu.
  const deltaPct =
    reference === 0 ? null : (deltaAbs / Math.abs(reference)) * 100;

  // Sens favorable : on a besoin de la direction du KPI ET d'un delta non nul.
  let isPositive: boolean | null = null;
  if (higherIsBetter !== null && deltaAbs !== 0) {
    isPositive = higherIsBetter ? deltaAbs > 0 : deltaAbs < 0;
  }

  return { deltaAbs, deltaPct, isPositive };
}
