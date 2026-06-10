import type { CalculatedKpis, MappedFinancialData } from "@/types/analysis";

export function computeKpis(data: MappedFinancialData): CalculatedKpis {
  const ca = computeCa(data);
  const tcam = percent(powMinusOne(div(ca, data.ca_n_minus_1), inv(data.n)));
  const effectiveTotalProdExpl = data.total_prod_expl ??
    sumPartial(
      data.ventes_march,
      data.prod_vendue,
      data.prod_stockee,
      data.prod_immo,
      data.subv_expl,
      data.autres_prod_expl
    );
  const achatsTotal = sumPartial(data.achats_march, data.achats_mp, data.ace);
  const va = effectiveTotalProdExpl !== null && achatsTotal !== null
    ? effectiveTotalProdExpl - achatsTotal
    : null;
  const chargesPersonnel = sumPartial(data.impots_taxes, data.salaires, data.charges_soc);
  const ebitda = va !== null && chargesPersonnel !== null
    ? va - chargesPersonnel
    : null;
  const ebe = ebitda;
  const marge_ebitda = percent(div(ebitda, effectiveTotalProdExpl));
  const charges_var = sumPartial(data.achats_march, data.achats_mp, data.var_stock_march, data.var_stock_mp);
  const mscv = sub(ca, charges_var);
  const tmscv = div(mscv, ca);
  const charges_fixes = sumPartial(data.ace, data.salaires, data.charges_soc, data.dap);
  const point_mort = div(charges_fixes, tmscv);
  const ratio_immo = computeImmobilizationRatio({
    totalActifImmoNet: data.total_actif_immo_net,
    totalActifImmoBrut: data.total_actif_immo_brut,
    totalActifImmo: data.total_actif_immo
  });
  const dettesCirculantes = sumPartial(data.fournisseurs, data.dettes_fisc_soc);
  const bfr = sub(
    sumPartial(data.total_stocks, data.creances),
    dettesCirculantes
  );
  const rot_bfr = mul(div(bfr, mul(effectiveTotalProdExpl, 1.2)), 365);
  const dso = div(mul(data.clients, 365), mul(effectiveTotalProdExpl, 1.2));
  const dpo = div(mul(data.fournisseurs, 365), mul(sum(data.achats_march, data.ace), 1.2));
  const rot_stocks = div(mul(data.total_stocks, 365), effectiveTotalProdExpl);
  const resultat_net = data.res_net ?? data.resultat_exercice;
  const caf = sum(resultat_net, data.dap);
  const fte = caf === null ? null : caf - (data.delta_bfr ?? 0);
  const tn = sub(data.dispo, data.emprunts);
  const solvabilite = div(data.total_cp, data.total_passif);
  const gearing = div(sub(data.emprunts, data.dispo), ebitda);
  const liq_gen = div(data.total_actif_circ, dettesCirculantes);
  const liq_red = div(sum(data.creances, data.dispo), dettesCirculantes);
  const liq_imm = div(data.dispo, dettesCirculantes);
  const disponibilites = data.dispo;
  const effectiveEbit = data.ebit ?? sub(effectiveTotalProdExpl, data.total_charges_expl);
  const capitalEmploye = sum(data.total_actif_immo, bfr);
  const roce = capitalEmploye !== null && capitalEmploye > 0
    ? div(mul(effectiveEbit, 0.75), capitalEmploye)
    : null;
  const roe = div(resultat_net, data.total_cp);
  const effet_levier = sub(roe, roce);
  const capacite_remboursement_annees = computeDebtRepaymentCapacity(data.emprunts, caf);
  const etat_materiel_indice = percent(ratio_immo);

  const grossMarginRate = percent(tmscv);
  const netProfit = resultat_net;
  const workingCapital = bfr;
  const monthlyBurnRate = netProfit !== null && netProfit < 0 ? round(Math.abs(netProfit) / 12) : 0;
  const cashRunwayMonths = monthlyBurnRate > 0 ? div(data.dispo, monthlyBurnRate) : null;

  // TVA à reverser à l'État : collectée (4457) − déductible (4456). Calcul
  // annuel par défaut (12 mois) — le montant mensuel est juste une moyenne
  // qui sert au front pour suggérer une mise de côté régulière.
  const tva_a_payer =
    typeof data.tva_collectee === "number" && typeof data.tva_deductible === "number"
      ? data.tva_collectee - data.tva_deductible
      : null;
  const tva_provision_mensuelle = tva_a_payer !== null ? tva_a_payer / 12 : null;

  // Provision IS — barème 2024 deux tranches (taux réduit PME jusqu'à 42 500 €,
  // taux normal 25 % au-delà). Si résultat ≤ 0 → pas d'IS dû. Calcul brut sans
  // tenir compte des crédits d'impôt ni de l'intégration fiscale (cf. note
  // dans le kpiRegistry niveau expert).
  const provision_is = computeIncomeTaxProvision(data.resultat_exercice);
  const provision_is_mensuelle = provision_is !== null ? provision_is / 12 : null;

  // Ratio masse salariale / CA — sur chaque euro de CA, combien part en
  // rémunération (bruts + charges patronales). Au-delà de 60 % le poids
  // de la main-d'œuvre devient un signal de fragilité opérationnelle.
  const masseSalariale = sumPartial(data.salaires, data.charges_soc);
  const ratio_masse_salariale = percent(div(masseSalariale, ca));

  return {
    tcam: roundOrNull(tcam),
    ca: roundOrNull(ca),
    va: roundOrNull(va),
    ebitda: roundOrNull(ebitda),
    ebe: roundOrNull(ebe),
    marge_ebitda: roundOrNull(marge_ebitda),
    charges_var: roundOrNull(charges_var),
    mscv: roundOrNull(mscv),
    tmscv: roundOrNull(tmscv),
    charges_fixes: roundOrNull(charges_fixes),
    point_mort: roundOrNull(point_mort),
    ratio_immo: roundOrNull(ratio_immo),
    bfr: roundOrNull(bfr),
    rot_bfr: roundOrNull(rot_bfr),
    dso: roundOrNull(dso),
    dpo: roundOrNull(dpo),
    rot_stocks: roundOrNull(rot_stocks),
    caf: roundOrNull(caf),
    fte: roundOrNull(fte),
    tn: roundOrNull(tn),
    solvabilite: roundOrNull(solvabilite),
    gearing: roundOrNull(gearing),
    liq_gen: roundOrNull(liq_gen),
    liq_red: roundOrNull(liq_red),
    liq_imm: roundOrNull(liq_imm),
    disponibilites: roundOrNull(disponibilites),
    roce: roundOrNull(roce),
    roe: roundOrNull(roe),
    effet_levier: roundOrNull(effet_levier),
    resultat_net: roundOrNull(resultat_net),
    grossMarginRate: roundOrNull(grossMarginRate),
    netProfit: roundOrNull(netProfit),
    workingCapital: roundOrNull(workingCapital),
    monthlyBurnRate: roundOrNull(monthlyBurnRate),
    cashRunwayMonths: roundOrNull(cashRunwayMonths),
    capacite_remboursement_annees: roundOrNull(capacite_remboursement_annees),
    etat_materiel_indice: roundOrNull(etat_materiel_indice),
    healthScore: scoreHealth({
      ca,
      grossMarginRate,
      netProfit,
      workingCapital,
      cashRunwayMonths
    }),
    tva_a_payer: roundOrNull(tva_a_payer),
    tva_provision_mensuelle: roundOrNull(tva_provision_mensuelle),
    provision_is: roundOrNull(provision_is),
    provision_is_mensuelle: roundOrNull(provision_is_mensuelle),
    ratio_masse_salariale: roundOrNull(ratio_masse_salariale)
  };
}

/**
 * Calcule l'IS estimé selon le barème 2024 (taux réduit PME).
 *   - 15 % sur les premiers 42 500 € de bénéfice (article 219 CGI, taux réduit)
 *   - 25 % au-delà (taux normal)
 * Retourne 0 si résultat ≤ 0 (pas d'IS dû), null si pas de résultat connu.
 */
function computeIncomeTaxProvision(resultatExercice: number | null): number | null {
  if (resultatExercice === null || !Number.isFinite(resultatExercice)) return null;
  if (resultatExercice <= 0) return 0;
  const reducedRateThreshold = 42500;
  if (resultatExercice <= reducedRateThreshold) {
    return resultatExercice * 0.15;
  }
  const reducedPart = reducedRateThreshold * 0.15;
  const normalPart = (resultatExercice - reducedRateThreshold) * 0.25;
  return reducedPart + normalPart;
}

function scoreHealth({
  ca,
  grossMarginRate,
  netProfit,
  workingCapital,
  cashRunwayMonths
}: {
  ca: number | null;
  grossMarginRate: number | null;
  netProfit: number | null;
  workingCapital: number | null;
  cashRunwayMonths: number | null;
}): number | null {
  // Garde-fou : si le CA est à 0 mais qu'on a quand même reçu au moins un signal
  // (workingCapital, netProfit...), c'est un parsing à moitié foiré. Un score
  // de "100" calculé sur le seul fait que workingCapital ≥ 0 (ex. stocks
  // aberrants après mauvaise extraction PDF) serait trompeur. On retourne null
  // — l'UI affichera "Données insuffisantes" plutôt qu'un score faussement
  // rassurant. À distinguer du cas ca=null où aucune extraction n'a eu lieu.
  if (ca === 0 && (
    grossMarginRate !== null ||
    netProfit !== null ||
    workingCapital !== null ||
    cashRunwayMonths !== null
  )) {
    return null;
  }

  let score = 0;
  let weights = 0;

  if (grossMarginRate !== null) {
    score += normalize(grossMarginRate, 20, 60) * 35;
    weights += 35;
  }
  if (netProfit !== null) {
    score += (netProfit > 0 ? 1 : 0) * 30;
    weights += 30;
  }
  if (workingCapital !== null) {
    score += (workingCapital >= 0 ? 1 : 0) * 20;
    weights += 20;
  }
  if (cashRunwayMonths !== null) {
    score += normalize(cashRunwayMonths, 2, 12) * 15;
    weights += 15;
  }

  if (weights === 0) {
    return null;
  }

  return round((score / weights) * 100);
}

/**
 * Calcul du Chiffre d'Affaires.
 *
 * Exporté pour permettre à `buildSigCascade` (lib/financials/buildSigCascade.ts)
 * de réutiliser EXACTEMENT la même logique de résolution que les KPI Synthèse —
 * sinon la cascade SIG diverge du KPI "ca" (cf. FIX_CASCADE_SIG_CA.md : le CA
 * extrait par le parsing Excel arrive dans `total_prod_expl`, pas dans
 * `ventes_march`/`prod_vendue` qui sont les seules sources de la cascade).
 * Toute évolution de cette fonction doit rester cohérente avec la cascade.
 */
export function computeCa(data: MappedFinancialData): number | null {
  const salesGoods = sanitizeTurnoverComponent(data.ventes_march);
  const soldProduction = sanitizeTurnoverComponent(data.prod_vendue);
  const hasAtLeastOneSource = data.ventes_march !== null || data.prod_vendue !== null;

  if (salesGoods !== null && soldProduction !== null) {
    if (Math.abs(salesGoods - soldProduction) < soldProduction * 0.01) {
      return Math.max(salesGoods, soldProduction);
    }
    const sum = salesGoods + soldProduction;
    if (data.total_prod_expl !== null && sum > data.total_prod_expl * 1.1) {
      return Math.max(salesGoods, soldProduction);
    }
    return sum;
  }

  if (salesGoods !== null) {
    return salesGoods;
  }

  if (soldProduction !== null) {
    return soldProduction;
  }

  if (!hasAtLeastOneSource) {
    return data.total_prod_expl;
  }

  return null;
}

function sanitizeTurnoverComponent(value: number | null): number | null {
  if (value === null) {
    return null;
  }

  if (value < 0) {
    return null;
  }

  return value;
}

function normalize(value: number, low: number, high: number): number {
  if (value <= low) {
    return 0;
  }
  if (value >= high) {
    return 1;
  }
  return (value - low) / (high - low);
}

function sum(...values: Array<number | null>): number | null {
  if (values.some((value) => value === null)) {
    return null;
  }
  const strictValues = values as number[];
  return strictValues.reduce((acc, value) => acc + value, 0);
}

/** Somme partielle : ignore les null (traités comme 0). Retourne null seulement si TOUS les arguments sont null. */
function sumPartial(...values: Array<number | null>): number | null {
  const present = values.filter((v): v is number => v !== null);
  if (!present.length) return null;
  return present.reduce((acc, v) => acc + v, 0);
}

function sub(left: number | null, right: number | null): number | null {
  if (left === null || right === null) {
    return null;
  }
  return left - right;
}

function mul(left: number | null, right: number | null): number | null {
  if (left === null || right === null) {
    return null;
  }
  return left * right;
}

function div(left: number | null, right: number | null): number | null {
  if (left === null || right === null || right === 0) {
    return null;
  }
  return left / right;
}

function inv(value: number | null): number | null {
  if (value === null || value === 0) {
    return null;
  }
  return 1 / value;
}

function powMinusOne(base: number | null, exponent: number | null): number | null {
  if (base === null || exponent === null || base <= 0) {
    return null;
  }
  return Math.pow(base, exponent) - 1;
}

function percent(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  return value * 100;
}

function roundOrNull(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  return round(value);
}

function round(value: number): number {
  return Number(value.toFixed(2));
}

function computeDebtRepaymentCapacity(
  debt: number | null,
  cashFlowCapacity: number | null
): number | null {
  if (debt === null || cashFlowCapacity === null || cashFlowCapacity <= 0) {
    return null;
  }
  return debt / cashFlowCapacity;
}

function computeImmobilizationRatio(input: {
  totalActifImmoNet: number | null;
  totalActifImmoBrut: number | null;
  totalActifImmo: number | null;
}): number | null {
  const { totalActifImmoNet, totalActifImmoBrut, totalActifImmo } = input;

  // Le ratio n'a de sens que si brut ≠ net (sinon ils viennent de la même ligne, pas de distinction possible).
  if (totalActifImmoNet !== null && totalActifImmoBrut !== null && totalActifImmoBrut !== totalActifImmoNet) {
    return div(totalActifImmoNet, totalActifImmoBrut);
  }

  if (
    totalActifImmoNet !== null &&
    totalActifImmo !== null &&
    totalActifImmo > 0 &&
    totalActifImmo >= totalActifImmoNet &&
    totalActifImmo !== totalActifImmoNet
  ) {
    return div(totalActifImmoNet, totalActifImmo);
  }

  if (
    totalActifImmoBrut !== null &&
    totalActifImmo !== null &&
    totalActifImmo > 0 &&
    totalActifImmoBrut >= totalActifImmo &&
    totalActifImmoBrut !== totalActifImmo
  ) {
    return div(totalActifImmo, totalActifImmoBrut);
  }

  return null;
}
