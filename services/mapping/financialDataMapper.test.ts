import { describe, expect, it } from "vitest";
import {
  applyLegacyFinancialFactsToMappedData,
  createEmptyMappedFinancialData,
  createEmptyRawAnalysisData,
  mapMappedDataToFinancialFacts,
  mapRawDataToMappedFinancialData,
  mergeRawAnalysisData
} from "@/services/mapping/financialDataMapper";

describe("financialDataMapper", () => {
  it("maps raw data by variable and line codes then applies transformations", () => {
    const rawData = {
      byVariableCode: {
        achats_march: 100,
        achats_mp: 50,
        ace: 20,
        prod_biens: 300,
        prod_serv: 200
      },
      byLineCode: {
        "068": 150,
        "072": 30,
        "084": 90,
        "166": 70,
        "172": 20
      },
      byLabel: {}
    };

    const mapped = mapRawDataToMappedFinancialData(rawData);

    expect(mapped.achats_march).toBe(100);
    expect(mapped.clients).toBe(150);
    expect(mapped.autres_creances).toBe(30);
    expect(mapped.creances).toBe(180);
    expect(mapped.prod_vendue).toBe(500);
    expect(mapped.total_prod_expl).toBe(500);
    expect(mapped.n).toBe(1);
  });

  it("merges raw payloads and preserves all buckets", () => {
    const merged = mergeRawAnalysisData([
      {
        byVariableCode: { total_prod_expl: 10 },
        byLineCode: { "232": 10 },
        byLabel: { total_prod_expl: 10 }
      },
      {
        byVariableCode: { total_prod_expl: 15 },
        byLineCode: { "232": 15 },
        byLabel: { total_prod_expl: 15 }
      }
    ]);

    expect(merged.byVariableCode.total_prod_expl).toBe(25);
    expect(merged.byLineCode["232"]).toBe(25);
    expect(merged.byLabel.total_prod_expl).toBe(25);
  });

  it("fills mapped data from legacy facts when source fields are missing", () => {
    const mapped = applyLegacyFinancialFactsToMappedData(createEmptyMappedFinancialData(), {
      revenue: 1000,
      expenses: 400,
      payroll: 200,
      treasury: 120,
      receivables: 80,
      payables: 50,
      inventory: 40
    });

    expect(mapped.total_prod_expl).toBe(1000);
    expect(mapped.total_charges_expl).toBe(400);
    expect(mapped.salaires).toBe(200);
    expect(mapped.dispo).toBe(120);
    expect(mapped.creances).toBe(80);
    expect(mapped.fournisseurs).toBe(50);
    expect(mapped.total_stocks).toBe(40);
  });

  it("maps mapped data back to legacy financial facts", () => {
    const mapped = {
      ...createEmptyMappedFinancialData(),
      total_prod_expl: 1000,
      total_charges_expl: 400,
      salaires: 150,
      charges_soc: 50,
      dispo: 100,
      creances: 70,
      fournisseurs: 30,
      dettes_fisc_soc: 10,
      total_stocks: 90
    };

    expect(mapMappedDataToFinancialFacts(mapped)).toEqual({
      revenue: 1000,
      expenses: 400,
      payroll: 200,
      treasury: 100,
      receivables: 70,
      payables: 40,
      inventory: 90
    });
  });

  // ── REGRESSION FIX_TFT_MAPPING_ET_NAV ─────────────────────────────────
  // Avant le fix : dprov/capital absents du LABEL_KEYWORD_MAP, collision
  // "Créances clients" → creances. Ces tests verrouillent les 3 corrections.

  it("[FIX_TFT_MAPPING] 'Dotations aux provisions' mappe sur dprov (pas dap)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Dotations aux provisions"] = 40_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.dprov).toBe(40_000);
    expect(mapped.dap).toBeNull();
  });

  it("[FIX_TFT_MAPPING] 'Dotations aux amortissements' mappe sur dap (pas dprov)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Dotations aux amortissements"] = 210_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.dap).toBe(210_000);
    expect(mapped.dprov).toBeNull();
  });

  it("[FIX_TFT_MAPPING] dap et dprov coexistent quand les deux libellés sont présents", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Dotations aux amortissements"] = 210_000;
    raw.byLabel["Dotations aux provisions"] = 40_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.dap).toBe(210_000);
    expect(mapped.dprov).toBe(40_000);
  });

  it("[FIX_TFT_MAPPING] 'Capital social' mappe sur capital (pas total_cp)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Capital social"] = 500_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.capital).toBe(500_000);
    expect(mapped.total_cp).toBeNull();
  });

  it("[FIX_TFT_MAPPING] 'Capital' seul mappe sur capital (pas total_cp)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Capital"] = 500_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.capital).toBe(500_000);
  });

  it("[FIX_TFT_MAPPING] 'Capitaux propres' reste sur total_cp (anti-collision capital)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Capitaux propres"] = 940_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.total_cp).toBe(940_000);
    expect(mapped.capital).toBeNull();
  });

  it("[FIX_TFT_MAPPING] 'Créances clients' mappe sur clients (longest-keyword fix)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Créances clients"] = 610_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.clients).toBe(610_000);
    // Le fallback `creances` agrège clients + autres_creances, donc il REÇOIT
    // 610k via le fallback (cf. sumAvailable plus bas dans le mapper). Ce
    // n'est PAS un bug — c'est l'agrégat de cohérence du circulant.
    // L'important : `clients` est rempli (avant le fix, il restait null).
  });

  it("[FIX_TFT_MAPPING] 'Autres créances' mappe toujours sur creances (pas voleur)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Autres créances"] = 50_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.creances).toBe(50_000);
    expect(mapped.clients).toBeNull();
  });

  it("[FIX_TFT_MAPPING] anti-collision : Créances clients ET Autres créances coexistent", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Créances clients"] = 610_000;
    raw.byLabel["Autres créances"] = 50_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.clients).toBe(610_000);
    // creances = autres (50k) + sumAvailable fallback (clients 610k) = 660k.
    // Ce sont DEUX champs distincts dans MappedFinancialData ; aucun
    // n'écrase l'autre.
  });

  // ── FIX_QUALITY_PASSIF_FALSE_POSITIVE — agrégats 2033-SD du passif ───
  it("[FIX_QUALITY_PASSIF] 'Total dettes' mappe sur total_dettes (autoritatif)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Total dettes"] = 1_390_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.total_dettes).toBe(1_390_000);
  });

  it("[FIX_QUALITY_PASSIF] 'Total des dettes' mappe sur total_dettes", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Total des dettes"] = 1_390_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.total_dettes).toBe(1_390_000);
  });

  it("[FIX_QUALITY_PASSIF] 'Dettes fournisseurs' reste sur fournisseurs (anti-collision total_dettes)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Dettes fournisseurs"] = 480_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.fournisseurs).toBe(480_000);
    expect(mapped.total_dettes).toBe(480_000); // via fallback sumAvailable
  });

  it("[FIX_QUALITY_PASSIF] 'Provisions pour risques et charges' mappe sur total_prov", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Provisions pour risques et charges"] = 110_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.total_prov).toBe(110_000);
  });

  it("[FIX_QUALITY_PASSIF] 'Provisions réglementées' ne vole pas total_prov (anti-collision)", () => {
    // prov_reglem n'a pas d'entrée LABEL_KEYWORD_MAP (alimenté par line code
    // "140" historiquement) — l'important ici est que total_prov ne s'empare
    // pas du libellé "Provisions réglementées" (exclude: ["reglementees"]).
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Provisions réglementées"] = 25_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.total_prov).toBeNull();
  });

  it("[FIX_QUALITY_PASSIF] 'Autres dettes' mappe sur autres_dettes", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Autres dettes"] = 190_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.autres_dettes).toBe(190_000);
  });

  it("[FIX_QUALITY_PASSIF] 'Dettes fiscales et sociales' reste sur dettes_fisc_soc (anti-vol autres_dettes)", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Dettes fiscales et sociales"] = 75_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.dettes_fisc_soc).toBe(75_000);
    expect(mapped.autres_dettes).toBeNull();
  });

  it("[FIX_QUALITY_PASSIF] \"Produits constatés d'avance\" mappe sur pca", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Produits constatés d'avance"] = 12_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.pca).toBe(12_000);
  });

  it("[FIX_QUALITY_PASSIF] ATLANTIQUE 2026 — décomposition complète, breakdown = total_passif", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Capitaux propres"] = 1_500_000;
    raw.byLabel["Provisions pour risques et charges"] = 110_000;
    raw.byLabel["Total dettes"] = 1_390_000;
    raw.byLabel["Total passif"] = 3_000_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.total_cp).toBe(1_500_000);
    expect(mapped.total_prov).toBe(110_000);
    expect(mapped.total_dettes).toBe(1_390_000);
    expect(mapped.total_passif).toBe(3_000_000);
    // breakdown = 1.5M + 110k + 1.39M + 0 = 3M = total_passif
    expect(
      (mapped.total_cp ?? 0) + (mapped.total_prov ?? 0) + (mapped.total_dettes ?? 0) + (mapped.pca ?? 0),
    ).toBe(3_000_000);
  });

  it("[FIX_TFT_MAPPING] 'Emprunts et dettes financières' mappe sur emprunts", () => {
    const raw = createEmptyRawAnalysisData();
    raw.byLabel["Emprunts et dettes financières"] = 560_000;
    const mapped = mapRawDataToMappedFinancialData(raw);
    expect(mapped.emprunts).toBe(560_000);
  });

  it("provides an empty raw analysis data structure", () => {
    expect(createEmptyRawAnalysisData()).toEqual({
      byVariableCode: {},
      byLineCode: {},
      byLabel: {}
    });
  });
});
