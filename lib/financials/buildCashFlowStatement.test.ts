// File: lib/financials/buildCashFlowStatement.test.ts
import { describe, expect, it } from "vitest";
import { buildCashFlowStatement, CASH_FLOW_TOLERANCE_EUR } from "./buildCashFlowStatement";
import { createEmptyMappedFinancialData } from "@/services/mapping/financialDataMapper";
import { computeKpis } from "@/services/kpiEngine";
import type { MappedFinancialData } from "@/types/analysis";

// ─── Fixtures TECHNOFROID 2025 (ouverture) / 2026 (fermeture) ───────────
//
// Données alignées sur FIX_BILAN_MAPPING.md + FIX_CASCADE_SIG_CA.md : Excel
// "groupe" → agrégats 2033-SD remplis, dap/dprov/clients/stocks/fournisseurs
// parfois absents selon la source. On compose un scénario où l'ouverture et
// la fermeture sont riches (Vision ou liasse détaillée) pour tester le TFT
// complet, ET un scénario lumped pour tester la dégradation propre.

function fixtureRich2025(): MappedFinancialData {
  const m = createEmptyMappedFinancialData();
  m.total_prod_expl = 1_850_000;
  m.achats_march = 820_000;
  m.salaires = 620_000;
  m.total_charges_expl = 1_560_000;
  m.ebit = 290_000;
  m.res_net = 203_000;
  m.resultat_exercice = 203_000;
  m.total_cp = 740_000;
  m.total_actif = 1_320_000;
  m.total_passif = 1_320_000;
  // Postes bilan détaillés pour le TFT
  m.dispo = 110_000;
  m.clients = 280_000;
  m.total_stocks = 190_000;
  m.fournisseurs = 220_000;
  m.total_actif_immo = 540_000;
  m.total_actif_immo_net = 540_000;
  m.emprunts = 320_000;
  m.capital = 200_000;
  m.dap = 80_000;
  m.dprov = 10_000;
  return m;
}

function fixtureRich2026(): MappedFinancialData {
  const m = createEmptyMappedFinancialData();
  m.total_prod_expl = 2_140_000;
  m.achats_march = 910_000;
  m.salaires = 700_000;
  m.total_charges_expl = 1_760_000;
  m.ebit = 380_000;
  m.res_net = 268_000;
  m.resultat_exercice = 268_000;
  m.total_cp = 940_000;
  m.total_actif = 1_580_000;
  m.total_passif = 1_580_000;
  m.dispo = 145_000;
  m.clients = 310_000;
  m.total_stocks = 215_000;
  m.fournisseurs = 240_000;
  m.total_actif_immo = 605_000;
  m.total_actif_immo_net = 605_000;
  m.emprunts = 340_000;
  m.capital = 200_000;
  m.dap = 95_000;
  m.dprov = 12_000;
  return m;
}

/** Lumped Excel — dotations / créances / stocks / dettes fourn. PAS isolables. */
function fixtureLumped2026(): MappedFinancialData {
  const m = createEmptyMappedFinancialData();
  m.total_prod_expl = 2_140_000;
  m.res_net = 268_000;
  m.resultat_exercice = 268_000;
  m.total_cp = 940_000;
  m.total_actif = 1_580_000;
  m.total_passif = 1_580_000;
  m.dispo = 145_000;
  // clients / total_stocks / fournisseurs / dap / dprov volontairement null
  m.total_actif_immo = 605_000;
  m.emprunts = 340_000;
  m.capital = 200_000;
  return m;
}

function fixtureLumped2025(): MappedFinancialData {
  const m = createEmptyMappedFinancialData();
  m.total_prod_expl = 1_850_000;
  m.res_net = 203_000;
  m.resultat_exercice = 203_000;
  m.total_cp = 740_000;
  m.total_actif = 1_320_000;
  m.total_passif = 1_320_000;
  m.dispo = 110_000;
  m.total_actif_immo = 540_000;
  m.emprunts = 320_000;
  m.capital = 200_000;
  return m;
}

describe("buildCashFlowStatement — TFT méthode indirecte (3 rubriques)", () => {
  it("calcule les 3 sous-totaux + le contrôle quand toutes les données sont disponibles", () => {
    const tft = buildCashFlowStatement({
      closing: fixtureRich2026(),
      opening: fixtureRich2025(),
      fiscalYear: 2026,
    });

    // Résultat net = 268 000 (aligné Synthèse)
    expect(tft.resultatNet).toBe(268_000);

    // ACTIVITÉ :
    //   RN 268 000
    //   + Dotations (95k + 12k) = 107 000
    //   − Δclients (310 − 280 = 30k) → −30 000
    //   − Δstocks (215 − 190 = 25k) → −25 000
    //   + Δfourn (240 − 220 = 20k) → +20 000
    //   = 340 000
    expect(tft.operating.subtotal).toBe(340_000);
    expect(tft.operating.partial).toBe(false);

    // INVESTISSEMENT : −Δimmob (605 − 540 = 65k) → −65 000
    expect(tft.investing.subtotal).toBe(-65_000);

    // FINANCEMENT : Δemprunts (340 − 320 = 20k) + Δcapital (0) = 20 000
    expect(tft.financing.subtotal).toBe(20_000);

    // Δtrésorerie réelle = 145 − 110 = 35 000
    expect(tft.control.variationTresorerie).toBe(35_000);
    // Somme rubriques = 340 − 65 + 20 = 295 000
    expect(tft.control.sumRubriques).toBe(295_000);
    // Écart = 295 000 − 35 000 = 260 000 (les dotations gonflent l'activité
    // sans contrepartie d'amortissement réintégrée à l'investissement —
    // limite documentée). Status = error puisque toutes les rubriques sont
    // complètes.
    expect(tft.control.ecart).toBe(260_000);
    expect(tft.control.status).toBe("error");
  });

  it("openingDispo / closingDispo sont remontés depuis les fixtures", () => {
    const tft = buildCashFlowStatement({
      closing: fixtureRich2026(),
      opening: fixtureRich2025(),
    });
    expect(tft.openingDispo).toBe(110_000);
    expect(tft.closingDispo).toBe(145_000);
  });
});

describe("buildCashFlowStatement — premier exercice (ouverture absente)", () => {
  it("missingOpening=true + toutes les variations à null", () => {
    const tft = buildCashFlowStatement({
      closing: fixtureRich2026(),
      opening: null,
      fiscalYear: 2026,
    });
    expect(tft.missingOpening).toBe(true);
    // Le résultat net et les dotations restent calculables (ils ne sont pas
    // des variations) ; mais BFR / immob / emprunts / capital sont null.
    expect(tft.resultatNet).toBe(268_000);
    const dotations = tft.operating.lines.find((l) => l.id === "op-dotations");
    expect(dotations?.value).toBe(107_000);
    const varClients = tft.operating.lines.find((l) => l.id === "op-var-clients");
    expect(varClients?.value).toBeNull();
    expect(varClients?.unavailable).toBe(true);
    expect(tft.investing.subtotal).toBeNull();
    expect(tft.financing.subtotal).toBeNull();
    expect(tft.control.status).toBe("na");
  });
});

describe("buildCashFlowStatement — Excel lumped (dotations non isolables)", () => {
  it("signale les lignes à null + partial=true sans inventer de valeur", () => {
    const tft = buildCashFlowStatement({
      closing: fixtureLumped2026(),
      opening: fixtureLumped2025(),
      fiscalYear: 2026,
    });

    // Résultat net reste calculable (champ res_net renseigné)
    expect(tft.resultatNet).toBe(268_000);

    // Dotations dap+dprov absents → ligne marquée unavailable
    const dotations = tft.operating.lines.find((l) => l.id === "op-dotations");
    expect(dotations?.value).toBeNull();
    expect(dotations?.unavailable).toBe(true);

    // Variations BFR null car clients/stocks/fournisseurs absents
    const varClients = tft.operating.lines.find((l) => l.id === "op-var-clients");
    expect(varClients?.value).toBeNull();
    expect(varClients?.unavailable).toBe(true);

    // operating.partial=true puisque plusieurs lignes essentielles manquent
    expect(tft.operating.partial).toBe(true);

    // Investissement reste calculable via total_actif_immo (autorité 2033-SD)
    // 605 − 540 = 65 → −65k
    expect(tft.investing.subtotal).toBe(-65_000);

    // Financement calculable via emprunts + capital
    // (340 − 320) + (200 − 200) = 20k
    expect(tft.financing.subtotal).toBe(20_000);

    // Contrôle : sumRubriques est calculable (operating en a au moins une
    // valeur via res_net) → status = warning (partial doc)
    expect(tft.control.status).toBe("warning");
  });
});

describe("[REGRESSION] cohérence TFT ↔ KPI Synthèse / cascade SIG", () => {
  // Garde-fou anti-divergence : si quelqu'un change le résultat net d'un
  // côté sans toucher l'autre, ce test casse. Même pattern que les tests
  // de cohérence cascade SIG ↔ kpiEngine (FIX_CASCADE_SIG_CA.md §4).
  it("TECHNOFROID 2026 — RN du TFT = computeKpis(m).resultat_net", () => {
    const m = fixtureRich2026();
    const tft = buildCashFlowStatement({ closing: m, opening: fixtureRich2025() });
    const kpis = computeKpis(m);
    expect(tft.resultatNet).toBe(kpis.resultat_net);
  });

  it("TECHNOFROID 2025 — RN du TFT = computeKpis(m).resultat_net", () => {
    const m = fixtureRich2025();
    const tft = buildCashFlowStatement({ closing: m, opening: null });
    const kpis = computeKpis(m);
    expect(tft.resultatNet).toBe(kpis.resultat_net);
  });

  it("Lumped — RN du TFT = computeKpis(m).resultat_net (même autorité res_net)", () => {
    const m = fixtureLumped2026();
    const tft = buildCashFlowStatement({ closing: m, opening: fixtureLumped2025() });
    const kpis = computeKpis(m);
    expect(tft.resultatNet).toBe(kpis.resultat_net);
  });
});

describe("buildCashFlowStatement — contrôle d'équilibre", () => {
  it("status=ok quand somme des rubriques = Δtrésorerie à la tolérance près", () => {
    // Scénario construit pour que la somme des rubriques colle à Δdispo.
    const opening = createEmptyMappedFinancialData();
    opening.res_net = 100_000;
    opening.dispo = 50_000;
    opening.clients = 100_000;
    opening.total_stocks = 80_000;
    opening.fournisseurs = 60_000;
    opening.total_actif_immo = 400_000;
    opening.emprunts = 200_000;
    opening.capital = 100_000;
    opening.dap = 0;
    opening.dprov = 0;

    const closing = createEmptyMappedFinancialData();
    closing.res_net = 50_000;
    closing.dispo = 100_000;
    closing.clients = 100_000;
    closing.total_stocks = 80_000;
    closing.fournisseurs = 60_000;
    closing.total_actif_immo = 400_000;
    closing.emprunts = 200_000;
    closing.capital = 100_000;
    closing.dap = 0;
    closing.dprov = 0;
    // ACTIVITÉ = RN 50k (rien d'autre ne bouge)
    // INVEST = 0, FIN = 0
    // → sum rubriques = 50k = Δdispo (100 − 50) → status ok
    const tft = buildCashFlowStatement({ closing, opening });
    expect(tft.operating.subtotal).toBe(50_000);
    expect(tft.investing.subtotal).toBe(0);
    expect(tft.financing.subtotal).toBe(0);
    expect(tft.control.variationTresorerie).toBe(50_000);
    expect(Math.abs(tft.control.ecart ?? Infinity)).toBeLessThanOrEqual(CASH_FLOW_TOLERANCE_EUR);
    expect(tft.control.status).toBe("ok");
  });

  it("status=na quand Δtrésorerie n'est pas calculable (dispo manquante)", () => {
    const opening = createEmptyMappedFinancialData();
    opening.res_net = 100_000;
    const closing = createEmptyMappedFinancialData();
    closing.res_net = 120_000;
    // dispo null des deux côtés
    const tft = buildCashFlowStatement({ closing, opening });
    expect(tft.control.variationTresorerie).toBeNull();
    expect(tft.control.status).toBe("na");
  });
});

describe("buildCashFlowStatement — robustesse types", () => {
  it("ne plante pas sur mappedData entièrement vide", () => {
    const empty = createEmptyMappedFinancialData();
    const tft = buildCashFlowStatement({ closing: empty, opening: empty });
    expect(tft.resultatNet).toBeNull();
    expect(tft.operating.subtotal).toBeNull();
    expect(tft.investing.subtotal).toBeNull();
    expect(tft.financing.subtotal).toBeNull();
    expect(tft.control.status).toBe("na");
  });

  it("fiscalYear est remonté quand fourni", () => {
    const tft = buildCashFlowStatement({
      closing: fixtureRich2026(),
      opening: fixtureRich2025(),
      fiscalYear: 2026,
    });
    expect(tft.fiscalYear).toBe(2026);
  });
});
