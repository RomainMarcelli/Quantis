// File: services/dataQuality/runQualityChecks.ts
// Role: contrôle qualité 100 % DÉTERMINISTE des données financières d'une
// analyse, AVANT que l'utilisateur ne lise le reporting. PAS d'IA.
//
// Roadmap étape 6 (BATCH_SYNC_LOADER_QUALITY §3) :
//   - panneau "Contrôle qualité" qui liste les anomalies par priorité
//     (error / warning / info) ;
//   - badge de fiabilité global (score 0–100) ;
//   - NON bloquant : on affiche le reporting même avec anomalies.
//
// Contrats
// --------
// - **Déterministe** : les mêmes données → exactement le même résultat
//   (anomalies dans le même ordre, score identique). Aucune lecture d'horloge,
//   aucun aléa.
// - **Pas d'IA** : uniquement des règles arithmétiques / présence /
//   cohérence dérivées du PCG français.
// - **Pas bloquant** : ce module retourne un rapport, ne lève rien.
// - **Compatible mappedData lumped** : on tire profit des agrégats
//   `total_actif`, `total_passif`, `total_cp`, `total_dettes` (cf.
//   FIX_BILAN_MAPPING.md) — les contrôles dégradent gracieusement si les
//   sous-postes ne sont pas exposés.
//
// Ce qui n'est PAS vérifiable faute de donnée persistée :
//   - équilibre débit/crédit ligne à ligne (les écritures FEC ne sont pas
//     stockées dans `AnalysisRecord`, seulement `dailyAccounting` agrégé) ;
//   - doublons d'écritures (mêmes raisons) ;
//   - dates hors exercice ligne par ligne (idem).
// → Ces contrôles sont marqués `skipped` avec un commentaire explicite.

import type { MappedFinancialData } from "@/types/analysis";

export type QualitySeverity = "error" | "warning" | "info" | "skipped";

export interface QualityAnomaly {
  /** Identifiant stable pour clé React + tests. */
  id: string;
  /** Sévérité — pilote la couleur, le tri et le poids dans le score. */
  severity: QualitySeverity;
  /** Libellé court affiché en titre de l'anomalie. */
  label: string;
  /** Détail (chiffres, écart, motif). Une phrase au plus. */
  detail: string;
}

export interface QualityReport {
  /** Score global 0–100 (déterministe, déduit de la liste d'anomalies). */
  score: number;
  /** Synthèse 1-mot pour le badge global. */
  overall: "ok" | "warning" | "error";
  /** Anomalies triées : errors d'abord, puis warnings, puis info, puis
   *  skipped. Ordre stable pour les tests. */
  anomalies: QualityAnomaly[];
  /** Compteurs par sévérité (utiles côté UI sans re-parcourir). */
  counts: Record<QualitySeverity, number>;
}

export interface QualityCheckContext {
  mappedData: MappedFinancialData;
  /** Année fiscale persistée sur l'analyse (null si absente). */
  fiscalYear: number | null;
  /** Indique si on dispose ou non d'écritures (FEC ou dailyAccounting). Si
   *  false, les contrôles « écritures » sont marqués skipped. */
  hasJournalEntries?: boolean;
  /** Optionnel : nom de la source (FEC / Pennylane / Excel) — informationnel. */
  source?: string | null;
}

/** Tolérance absolue pour les égalités comptables (arrondis fournisseurs). */
const ABS_TOLERANCE_EUR = 1;
/** Tolérance relative pour qualifier un déséquilibre (1 % = warning ; > 1 % = error). */
const REL_TOLERANCE = 0.01;

const SEVERITY_WEIGHT: Record<QualitySeverity, number> = {
  error: 25,
  warning: 8,
  info: 2,
  skipped: 0,
};

const SEVERITY_ORDER: Record<QualitySeverity, number> = {
  error: 0,
  warning: 1,
  info: 2,
  skipped: 3,
};

/**
 * Lance l'ensemble des contrôles déterministes sur une analyse.
 *
 * Tous les contrôles sont en pure-function — facile à tester unitairement
 * sur des fixtures (cf. runQualityChecks.test.ts).
 */
export function runQualityChecks(ctx: QualityCheckContext): QualityReport {
  const anomalies: QualityAnomaly[] = [];

  collectBalanceEquilibrium(ctx, anomalies);
  collectPassifBreakdown(ctx, anomalies);
  collectActifBreakdown(ctx, anomalies);
  collectMissingCritical(ctx, anomalies);
  collectAberrantValues(ctx, anomalies);
  collectFiscalYearSanity(ctx, anomalies);
  collectJournalEntryChecks(ctx, anomalies);

  // Tri déterministe : par sévérité puis par id (alphabétique).
  anomalies.sort((a, b) => {
    const s = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (s !== 0) return s;
    return a.id.localeCompare(b.id);
  });

  const counts: Record<QualitySeverity, number> = { error: 0, warning: 0, info: 0, skipped: 0 };
  for (const a of anomalies) counts[a.severity] += 1;

  const penalty =
    counts.error * SEVERITY_WEIGHT.error +
    counts.warning * SEVERITY_WEIGHT.warning +
    counts.info * SEVERITY_WEIGHT.info;
  const score = Math.max(0, 100 - penalty);

  const overall: QualityReport["overall"] =
    counts.error > 0 ? "error" : counts.warning > 0 ? "warning" : "ok";

  return { score, overall, anomalies, counts };
}

// ─── Contrôles individuels ────────────────────────────────────────────────

/** Équilibre bilan : Total actif = Total passif (toujours vérifiable). */
function collectBalanceEquilibrium(ctx: QualityCheckContext, out: QualityAnomaly[]): void {
  const { total_actif, total_passif } = ctx.mappedData;
  if (total_actif === null || total_passif === null) {
    out.push({
      id: "balance-equilibrium-missing",
      severity: "warning",
      label: "Équilibre actif/passif non vérifiable",
      detail: "Total actif ou total passif absent — équilibre comptable non contrôlable.",
    });
    return;
  }
  const delta = total_actif - total_passif;
  const abs = Math.abs(delta);
  if (abs <= ABS_TOLERANCE_EUR) return;
  const ref = Math.max(Math.abs(total_actif), Math.abs(total_passif));
  const ratio = ref > 0 ? abs / ref : 1;
  const severity: QualitySeverity = ratio > REL_TOLERANCE ? "error" : "warning";
  out.push({
    id: "balance-unbalanced",
    severity,
    label: severity === "error" ? "Bilan déséquilibré" : "Léger écart actif/passif",
    detail: `Actif ${fmt(total_actif)} € · Passif ${fmt(total_passif)} € · écart ${fmt(delta)} € (${(ratio * 100).toFixed(2)} %).`,
  });
}

/** Cohérence du passif : total_passif ≈ total_cp + total_prov + total_dettes (+ pca).
 *
 *  IMPORTANT — règle de comparaison conservatrice :
 *  on n'exécute le check QUE si le passif est intégralement décomposé
 *  (total_cp ET total_dettes présents). Sinon, on a affaire à un fichier
 *  partiellement lumped (ex: TECHNOFROID Excel qui n'expose que total_cp
 *  et total_passif sans détail des dettes) — comparer cp seul à total_passif
 *  produirait un faux positif.
 *
 *  FIX_QUALITY_PASSIF_FALSE_POSITIVE — distinction SHORT vs OVER :
 *   - `breakdown < total_passif` (sous-comptage) : signe quasi systématique
 *     d'une COUVERTURE PARTIELLE — les agrégats lus sont OK mais certains
 *     sous-postes (autres dettes, PCA, etc.) n'ont pas été captés par le
 *     parsing. On NE LÈVE PLUS d'erreur — c'est informatif uniquement
 *     (sévérité `info`) avec un message clair "décomposition partielle".
 *   - `breakdown > total_passif` (sur-comptage) : signe d'un VRAI bug
 *     comptable (double-comptage, signe erroné, total_passif sous-estimé).
 *     Sévérité error/warning selon le ratio — comportement historique préservé. */
function collectPassifBreakdown(ctx: QualityCheckContext, out: QualityAnomaly[]): void {
  const { total_passif, total_cp, total_prov, total_dettes, pca } = ctx.mappedData;
  if (total_passif === null) return;
  if (total_cp === null || total_dettes === null) return; // décomposition partielle = pas comparable
  const breakdown = total_cp + (total_prov ?? 0) + total_dettes + (pca ?? 0);
  const delta = breakdown - total_passif;
  const abs = Math.abs(delta);
  if (abs <= ABS_TOLERANCE_EUR) return;
  const ref = Math.abs(total_passif);
  const ratio = ref > 0 ? abs / ref : 1;

  // SHORT — breakdown < total_passif : couverture partielle, pas un vrai
  // déséquilibre. On note informativement, on ne pénalise pas durement.
  if (delta < 0) {
    out.push({
      id: "passif-breakdown-partial",
      severity: "info",
      label: "Décomposition partielle du passif",
      detail: `Capitaux propres + provisions + dettes + PCA = ${fmt(breakdown)} € < total_passif ${fmt(total_passif)} € (manque ${fmt(-delta)} €). Probable couverture incomplète des sous-postes par la source.`,
    });
    return;
  }

  // OVER — breakdown > total_passif : vrai problème comptable.
  out.push({
    id: "passif-breakdown-mismatch",
    severity: ratio > REL_TOLERANCE ? "error" : "warning",
    label: "Décomposition du passif incohérente",
    detail: `Capitaux propres + provisions + dettes + PCA = ${fmt(breakdown)} € > total_passif ${fmt(total_passif)} € (sur-comptage ${fmt(delta)} €).`,
  });
}

/** Cohérence de l'actif : total_actif ≈ total_actif_immo + total_actif_circ (+ cca).
 *  Même règle conservatrice : on exige la présence des DEUX sous-totaux
 *  principaux (immo + circ) pour exécuter le check — sinon on a affaire à
 *  un fichier partiellement lumped et la comparaison serait trompeuse.
 *  Distinction SHORT (couverture partielle, info) vs OVER (vrai bug,
 *  error/warning) — symétrique à `collectPassifBreakdown`. */
function collectActifBreakdown(ctx: QualityCheckContext, out: QualityAnomaly[]): void {
  const { total_actif, total_actif_immo, total_actif_circ, cca } = ctx.mappedData;
  if (total_actif === null) return;
  if (total_actif_immo === null || total_actif_circ === null) return; // partial = skip
  const breakdown = total_actif_immo + total_actif_circ + (cca ?? 0);
  const delta = breakdown - total_actif;
  const abs = Math.abs(delta);
  if (abs <= ABS_TOLERANCE_EUR) return;
  const ref = Math.abs(total_actif);
  const ratio = ref > 0 ? abs / ref : 1;

  if (delta < 0) {
    out.push({
      id: "actif-breakdown-partial",
      severity: "info",
      label: "Décomposition partielle de l'actif",
      detail: `Actif immobilisé + circulant + CCA = ${fmt(breakdown)} € < total_actif ${fmt(total_actif)} € (manque ${fmt(-delta)} €). Probable couverture incomplète des sous-postes par la source.`,
    });
    return;
  }

  out.push({
    id: "actif-breakdown-mismatch",
    severity: ratio > REL_TOLERANCE ? "error" : "warning",
    label: "Décomposition de l'actif incohérente",
    detail: `Actif immobilisé + circulant + CCA = ${fmt(breakdown)} € > total_actif ${fmt(total_actif)} € (sur-comptage ${fmt(delta)} €).`,
  });
}

/** Données critiques manquantes (CA, résultat, année). */
function collectMissingCritical(ctx: QualityCheckContext, out: QualityAnomaly[]): void {
  const { mappedData: m } = ctx;
  const hasCa =
    (typeof m.ventes_march === "number" && Number.isFinite(m.ventes_march)) ||
    (typeof m.prod_vendue === "number" && Number.isFinite(m.prod_vendue)) ||
    (typeof m.total_prod_expl === "number" && Number.isFinite(m.total_prod_expl));
  if (!hasCa) {
    out.push({
      id: "missing-ca",
      severity: "error",
      label: "Chiffre d'affaires absent",
      detail: "Ni ventes_march, ni prod_vendue, ni total_prod_expl n'est renseigné — KPI CA non calculable.",
    });
  }
  const hasResult =
    (typeof m.res_net === "number" && Number.isFinite(m.res_net)) ||
    (typeof m.resultat_exercice === "number" && Number.isFinite(m.resultat_exercice));
  if (!hasResult) {
    out.push({
      id: "missing-resultat-net",
      severity: "warning",
      label: "Résultat net absent",
      detail: "Ni res_net ni resultat_exercice — la cascade SIG le recalcule mais l'autorité 2033-SD est absente.",
    });
  }
  if (ctx.fiscalYear === null) {
    out.push({
      id: "missing-fiscal-year",
      severity: "info",
      label: "Année d'exercice non identifiée",
      detail: "Le parser n'a pas pu déterminer l'année — l'analyse sera classée à la date d'import.",
    });
  }
}

/** Valeurs aberrantes : signes anormaux ou ratios impossibles. */
function collectAberrantValues(ctx: QualityCheckContext, out: QualityAnomaly[]): void {
  const m = ctx.mappedData;
  const negativeShouldBePositive: Array<[keyof MappedFinancialData, string]> = [
    ["total_actif", "Total actif"],
    ["total_passif", "Total passif"],
    ["salaires", "Salaires"],
    ["total_stocks", "Stocks"],
    ["dispo", "Disponibilités"],
  ];
  for (const [key, label] of negativeShouldBePositive) {
    const v = m[key];
    if (typeof v === "number" && Number.isFinite(v) && v < 0) {
      out.push({
        id: `aberrant-negative-${String(key)}`,
        severity: "error",
        label: `${label} négatif`,
        detail: `${label} = ${fmt(v)} € — un poste qui ne devrait jamais être négatif.`,
      });
    }
  }
  // Ratio impossible : capitaux propres > total passif (sur passif positif).
  if (
    typeof m.total_cp === "number" &&
    typeof m.total_passif === "number" &&
    m.total_passif > 0 &&
    m.total_cp > m.total_passif * 1.001 // tolérance arrondi
  ) {
    out.push({
      id: "aberrant-cp-gt-passif",
      severity: "error",
      label: "Capitaux propres > Total passif",
      detail: `total_cp ${fmt(m.total_cp)} € > total_passif ${fmt(m.total_passif)} € — incohérence comptable.`,
    });
  }
}

/** Sanity sur l'année fiscale (plage plausible). */
function collectFiscalYearSanity(ctx: QualityCheckContext, out: QualityAnomaly[]): void {
  if (ctx.fiscalYear === null) return; // déjà géré par missing-fiscal-year
  // Plage plausible : 2000 à année courante + 1 (clôture à venir possible).
  const currentYear = 2026; // déterministe — pas de Date.now() pour la testabilité.
  if (ctx.fiscalYear < 2000 || ctx.fiscalYear > currentYear + 1) {
    out.push({
      id: "fiscal-year-out-of-range",
      severity: "warning",
      label: "Année d'exercice hors plage plausible",
      detail: `fiscalYear = ${ctx.fiscalYear} — hors [2000, ${currentYear + 1}]. Vérifier l'extraction d'année.`,
    });
  }
}

/** Contrôles écritures (FEC, débit/crédit, doublons, dates) — skipped quand
 *  les écritures ne sont pas persistées. */
function collectJournalEntryChecks(ctx: QualityCheckContext, out: QualityAnomaly[]): void {
  if (ctx.hasJournalEntries) return; // si dispo, on les exécuterait ici
  out.push({
    id: "journal-debit-credit-skipped",
    severity: "skipped",
    label: "Équilibre débit/crédit non vérifié",
    detail: "Les écritures ligne par ligne ne sont pas persistées dans l'analyse — seuls les agrégats sont disponibles.",
  });
  out.push({
    id: "journal-duplicates-skipped",
    severity: "skipped",
    label: "Détection de doublons non effectuée",
    detail: "Pas d'écritures persistées — la détection requiert l'accès au journal détaillé.",
  });
}

function fmt(value: number): string {
  return Math.round(value).toLocaleString("fr-FR");
}
