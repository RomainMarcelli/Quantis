// File: lib/financials/buildCashFlowStatement.ts
// Role: construit le Tableau de Flux de Trésorerie (TFT) en METHODE INDIRECTE
// à partir de deux `MappedFinancialData` : l'ouverture (N-1, snapshot de fin
// d'exercice précédent) et la fermeture (N, exercice courant).
//
// SOURCE DE VÉRITÉ — ALIGNEMENT KPI ENGINE / SYNTHÈSE
// ---------------------------------------------------
// Le TFT lit le RESULTAT NET dans le même champ que la Synthèse et la cascade
// SIG : `mapped.res_net ?? mapped.resultat_exercice` — strictement aligné sur
// computeResultatNet (kpiEngine.ts) et buildSigCascade. Si un développeur
// futur modifie l'une des couches, le test de cohérence
// `tft.resultatNet === sigCascade.resultatNet === kpis.resultat_net` casse.
//
// LECONS DES FIX PRECEDENTS (FIX_CASCADE_SIG_CA.md, FIX_BILAN_MAPPING.md) :
// les nouvelles features financières lisaient régulièrement dans les MAUVAIS
// champs `mappedData`. Pour le TFT, chaque poste est commenté avec le champ
// précis lu et son alignement (Excel "groupe" vs Vision détaillé).
//
// MÉTHODE INDIRECTE — 3 RUBRIQUES :
//   ACTIVITÉ
//     = Résultat net
//     + Dotations amortissements/provisions (charges non décaissables)
//     − Variation du BFR (Δclients + Δstocks − Δfournisseurs)
//
//   INVESTISSEMENT
//     = − Variation des immobilisations
//
//   FINANCEMENT
//     = Variation des emprunts + Variation du capital
//
// CONTROLE FONDAMENTAL :
//   Somme des 3 rubriques ≈ Variation réelle de trésorerie (Δdispo).
//   Si écart > tolérance, on l'affiche clairement plutôt que de le cacher.
//
// HONNETETÉ DES DONNÉES MANQUANTES :
//   Si un champ source est null (typique : dotations non isolables sur un
//   parsing Excel lumped), la ligne vaut null → l'UI affiche "—" + un message
//   "détail non disponible dans cette source". Pas d'invention.

import type { MappedFinancialData } from "@/types/analysis";

/** Tolérance pour le contrôle somme rubriques vs Δtrésorerie réelle (€). */
export const CASH_FLOW_TOLERANCE_EUR = 1;

export type CashFlowLine = {
  /** Identifiant stable pour clé React. */
  id: string;
  /** Libellé vulgarisé. */
  label: string;
  /** Valeur signée (positive = entrée de cash, négative = sortie). Null si
   *  les données sources sont manquantes — l'UI affichera "—". */
  value: number | null;
  /** Indication courte sur la provenance / les champs lus. */
  tooltip?: string;
  /** Quand true, la ligne n'a pas pu être calculée par manque de donnée. */
  unavailable?: boolean;
};

export type CashFlowSection = {
  id: "operating" | "investing" | "financing";
  title: string;
  lines: CashFlowLine[];
  /** Sous-total NET (somme des lignes non-null). Null si toutes les lignes
   *  sont null. */
  subtotal: number | null;
  /** True si au moins une ligne essentielle est manquante — le sous-total
   *  est alors une approximation (à signaler à l'UI). */
  partial: boolean;
};

export type CashFlowControl = {
  /** Somme des sous-totaux des 3 rubriques (null si l'une est null). */
  sumRubriques: number | null;
  /** Variation réelle de trésorerie = dispo fermeture − dispo ouverture. */
  variationTresorerie: number | null;
  /** Écart sumRubriques − variationTresorerie (null si non calculable). */
  ecart: number | null;
  /** "ok" si |écart| ≤ tolérance, "warning" si écart explicable, "error" si
   *  données suffisantes mais somme ≠ Δtrésorerie au-delà du raisonnable,
   *  "na" si une des deux valeurs manque. */
  status: "ok" | "warning" | "error" | "na";
};

export type CashFlowStatement = {
  fiscalYear: number | null;
  /** Dispo à l'ouverture (= bilan N-1 fermeture). */
  openingDispo: number | null;
  /** Dispo à la fermeture. */
  closingDispo: number | null;
  /** Résultat net consommé en haut de la rubrique ACTIVITÉ — exposé séparément
   *  pour le test de cohérence avec la Synthèse / cascade SIG. */
  resultatNet: number | null;
  operating: CashFlowSection;
  investing: CashFlowSection;
  financing: CashFlowSection;
  control: CashFlowControl;
  /** Vrai si l'ouverture est null/absente (= premier exercice) — l'UI doit
   *  expliquer qu'on ne peut pas calculer de variations sans N-1. */
  missingOpening: boolean;
};

// ─── Helpers ────────────────────────────────────────────────────────────

/** Somme partielle "à la kpiEngine" : ignore null, retourne null si tout null. */
function sumPartial(values: ReadonlyArray<number | null | undefined>): number | null {
  let acc = 0;
  let hasValue = false;
  for (const v of values) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    acc += v;
    hasValue = true;
  }
  return hasValue ? acc : null;
}

/** Variation closing − opening, null si l'une des deux manque. */
function delta(closing: number | null | undefined, opening: number | null | undefined): number | null {
  if (closing === null || closing === undefined || !Number.isFinite(closing)) return null;
  if (opening === null || opening === undefined || !Number.isFinite(opening)) return null;
  return closing - opening;
}

/** Résultat net aligné kpiEngine / cascade SIG : res_net en priorité, fallback resultat_exercice. */
function readResultatNet(m: MappedFinancialData): number | null {
  if (m.res_net !== null && Number.isFinite(m.res_net)) return m.res_net;
  if (m.resultat_exercice !== null && Number.isFinite(m.resultat_exercice)) return m.resultat_exercice;
  return null;
}

/** Total des immobilisations (priorité : net, sinon brut, sinon agrégat). */
function readImmobilisations(m: MappedFinancialData): number | null {
  if (m.total_actif_immo_net !== null && Number.isFinite(m.total_actif_immo_net)) return m.total_actif_immo_net;
  if (m.total_actif_immo !== null && Number.isFinite(m.total_actif_immo)) return m.total_actif_immo;
  if (m.total_actif_immo_brut !== null && Number.isFinite(m.total_actif_immo_brut)) return m.total_actif_immo_brut;
  return null;
}

// ─── Builder principal ──────────────────────────────────────────────────

export type BuildCashFlowParams = {
  closing: MappedFinancialData;
  /** Ouverture = mappedData de l'analyse N-1 (snapshot fermeture). Null si
   *  premier exercice → toutes les variations sont indisponibles. */
  opening: MappedFinancialData | null;
  fiscalYear?: number | null;
};

export function buildCashFlowStatement({
  closing,
  opening,
  fiscalYear = null,
}: BuildCashFlowParams): CashFlowStatement {
  const missingOpening = opening === null;
  const resultatNet = readResultatNet(closing);

  // ── ACTIVITÉ ───────────────────────────────────────────────────────────
  // Résultat net (kpiEngine.computeResultatNet — même source que Synthèse)
  const ligneResultatNet: CashFlowLine = {
    id: "op-resultat-net",
    label: "Résultat net de l'exercice",
    value: resultatNet,
    tooltip: "mapped.res_net ?? mapped.resultat_exercice — aligné Synthèse",
  };

  // Dotations amortissements & provisions (charges non décaissables).
  // dap + dprov sont déclarés isolables dans MappedFinancialData mais pas
  // toujours renseignés (Excel lumped : null/null typique). Honnêteté =
  // ligne unavailable si AUCUN des deux n'est renseigné.
  const dotations = sumPartial([closing.dap, closing.dprov]);
  const ligneDotations: CashFlowLine = {
    id: "op-dotations",
    label: "+ Dotations aux amortissements et provisions",
    value: dotations,
    tooltip: "mapped.dap + mapped.dprov — charges non décaissables réintégrées",
    unavailable: dotations === null,
  };

  // Variation du BFR — signe inversé pour le cash :
  //   Δclients > 0  → on a vendu mais pas encaissé → sortie de cash
  //   Δstocks > 0   → on a stocké → sortie de cash
  //   Δfourn > 0    → on a différé le paiement → entrée de cash
  // Donc impact cash = − (Δclients + Δstocks − Δfourn) = Δfourn − Δclients − Δstocks
  const dClients = opening ? delta(closing.clients, opening.clients) : null;
  const dStocks = opening ? delta(closing.total_stocks, opening.total_stocks) : null;
  const dFourn = opening ? delta(closing.fournisseurs, opening.fournisseurs) : null;

  const ligneVarClients: CashFlowLine = {
    id: "op-var-clients",
    label: "− Variation des créances clients",
    value: dClients === null ? null : -dClients,
    tooltip: "−(clients_N − clients_N−1) — une hausse de créances consomme du cash",
    unavailable: dClients === null,
  };
  const ligneVarStocks: CashFlowLine = {
    id: "op-var-stocks",
    label: "− Variation des stocks",
    value: dStocks === null ? null : -dStocks,
    tooltip: "−(total_stocks_N − total_stocks_N−1) — un gonflement de stock consomme du cash",
    unavailable: dStocks === null,
  };
  const ligneVarFourn: CashFlowLine = {
    id: "op-var-fourn",
    label: "+ Variation des dettes fournisseurs",
    value: dFourn === null ? null : dFourn,
    tooltip: "+(fournisseurs_N − fournisseurs_N−1) — différer un paiement génère du cash",
    unavailable: dFourn === null,
  };

  const operatingLines: CashFlowLine[] = [
    ligneResultatNet,
    ligneDotations,
    ligneVarClients,
    ligneVarStocks,
    ligneVarFourn,
  ];
  const operatingSubtotal = sumPartial(operatingLines.map((l) => l.value));
  const operatingPartial = operatingLines.some((l) => l.unavailable);

  const operating: CashFlowSection = {
    id: "operating",
    title: "Flux de trésorerie liés à l'activité",
    lines: operatingLines,
    subtotal: operatingSubtotal,
    partial: operatingPartial,
  };

  // ── INVESTISSEMENT ─────────────────────────────────────────────────────
  // Acquisitions nettes d'immobilisations.
  //
  // FIX_TFT_MAPPING_ET_NAV — recalibrage des amortissements
  // ------------------------------------------------------
  // Le bilan expose `total_actif_immo_net` = immob_brut − amortissements
  // cumulés. La variation NETTE entre deux exercices inclut donc :
  //   Δimmob_net = (acquisitions − cessions_brut) − dap_periode
  //   ⇔ Δimmob_brut = Δimmob_net + dap_periode  (acquisitions effectives)
  //
  // L'identité cash-flow correcte est donc :
  //   Cash investissement = −Δimmob_brut = −Δimmob_net − dap_periode
  //
  // Avant ce fix, le builder se contentait de −Δimmob_net : le dap réintégré
  // dans l'activité (charges non décaissables) n'était PAS neutralisé côté
  // investissement, ce qui creusait un écart de +dap sur le contrôle. Sur
  // ATLANTIQUE 2026 (dap=210k), l'écart résiduel approchait 250k €.
  //
  // On expose désormais DEUX lignes distinctes pour rester lisible :
  //   1. "Variation des immobilisations nettes" = −Δimmob_net
  //   2. "Reprise des dotations amortissements"  = −dap_periode (si connu)
  // → leur somme reconstitue les acquisitions effectives, et le dap
  // s'annule mathématiquement entre l'activité (+dap) et l'investissement
  // (−dap). Sur fichier complet et équilibré, l'écart tend vers 0.
  const immobClosing = readImmobilisations(closing);
  const immobOpening = opening ? readImmobilisations(opening) : null;
  const dImmob = opening ? delta(immobClosing, immobOpening) : null;

  const ligneAcquisitions: CashFlowLine = {
    id: "inv-immobilisations",
    label: "− Variation des immobilisations nettes",
    value: dImmob === null ? null : -dImmob,
    tooltip:
      "−(immobilisations_N − immobilisations_N−1). Champ : total_actif_immo_net ?? total_actif_immo. " +
      "Compte la variation nette d'amortissements cumulés ; la réintégration ci-dessous neutralise les dotations.",
    unavailable: dImmob === null,
  };

  // Réintégration des dotations amortissements : annule l'effet d'amortissement
  // baked dans immob_net pour reconstituer le vrai flux d'acquisitions/cessions.
  // Note : seul `dap` (compte 681) entre ici — `dprov` (compte 687) ne touche
  // pas le poste immobilisations mais le poste provisions au passif.
  //
  // Pré-requis : `opening` doit être présent. Sans N-1, on ne peut pas former
  // une variation d'immobilisations donc la réintégration n'a pas de sens →
  // ligne unavailable plutôt qu'une valeur orpheline.
  const dapAvailable =
    opening !== null && closing.dap !== null && Number.isFinite(closing.dap);
  const ligneReintegrationAmort: CashFlowLine = {
    id: "inv-reintegration-amort",
    label: "− Reprise des dotations amortissements (déjà déduites de l'actif)",
    value: dapAvailable ? -(closing.dap as number) : null,
    tooltip:
      "−closing.dap : neutralise l'amortissement cumulé déjà reflété dans immob_net. " +
      "Indispensable pour reconstituer Δimmob_brut (acquisitions effectives).",
    unavailable: !dapAvailable,
  };

  const investingLines: CashFlowLine[] = [ligneAcquisitions, ligneReintegrationAmort];
  const investingSubtotal = sumPartial(investingLines.map((l) => l.value));
  const investing: CashFlowSection = {
    id: "investing",
    title: "Flux de trésorerie liés à l'investissement",
    lines: investingLines,
    subtotal: investingSubtotal,
    partial: investingLines.some((l) => l.unavailable),
  };

  // ── FINANCEMENT ────────────────────────────────────────────────────────
  // Δemprunts > 0 → nouvel endettement → entrée de cash.
  // Δcapital > 0 → apport en capital → entrée de cash.
  const dEmprunts = opening ? delta(closing.emprunts, opening.emprunts) : null;
  const dCapital = opening ? delta(closing.capital, opening.capital) : null;

  const ligneEmprunts: CashFlowLine = {
    id: "fin-emprunts",
    label: "Variation des emprunts",
    value: dEmprunts,
    tooltip: "+(emprunts_N − emprunts_N−1) — augmentation = nouveau financement encaissé",
    unavailable: dEmprunts === null,
  };
  const ligneCapital: CashFlowLine = {
    id: "fin-capital",
    label: "Variation du capital",
    value: dCapital,
    tooltip: "+(capital_N − capital_N−1) — augmentation = apport en capital",
    unavailable: dCapital === null,
  };

  const financingLines: CashFlowLine[] = [ligneEmprunts, ligneCapital];
  const financingSubtotal = sumPartial(financingLines.map((l) => l.value));
  const financing: CashFlowSection = {
    id: "financing",
    title: "Flux de trésorerie liés au financement",
    lines: financingLines,
    subtotal: financingSubtotal,
    partial: financingLines.some((l) => l.unavailable),
  };

  // ── CONTROLE ───────────────────────────────────────────────────────────
  const sumRubriques = sumPartial([
    operatingSubtotal,
    investingSubtotal,
    financingSubtotal,
  ]);
  const openingDispo = opening ? (opening.dispo ?? null) : null;
  const closingDispo = closing.dispo ?? null;
  const variationTresorerie = opening ? delta(closingDispo, openingDispo) : null;

  let ecart: number | null = null;
  let status: CashFlowControl["status"] = "na";
  if (sumRubriques !== null && variationTresorerie !== null) {
    ecart = sumRubriques - variationTresorerie;
    if (Math.abs(ecart) <= CASH_FLOW_TOLERANCE_EUR) {
      status = "ok";
    } else if (operatingPartial || investing.partial || financing.partial) {
      // Une rubrique est partielle (ex: dotations non isolées) → l'écart est
      // attendu, on signale "warning" pour l'utilisateur.
      status = "warning";
    } else {
      status = "error";
    }
  }

  const control: CashFlowControl = {
    sumRubriques,
    variationTresorerie,
    ecart,
    status,
  };

  return {
    fiscalYear,
    openingDispo,
    closingDispo,
    resultatNet,
    operating,
    investing,
    financing,
    control,
    missingOpening,
  };
}
