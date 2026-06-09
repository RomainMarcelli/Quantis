// File: lib/financials/buildSigCascade.test.ts
import { describe, expect, it } from "vitest";
import { buildSigCascade, type SigStepId } from "./buildSigCascade";
import { createEmptyMappedFinancialData } from "@/services/mapping/financialDataMapper";
import { computeKpis } from "@/services/kpiEngine";
import type { MappedFinancialData } from "@/types/analysis";

function stepValue(cascade: ReturnType<typeof buildSigCascade>, id: SigStepId): number | null {
  return cascade.steps.find((s) => s.id === id)?.value ?? null;
}

/** TECHNOFROID 2025 — données dérivées du fichier-pivot Excel. Présentation
 *  lumped : le parsing range "Chiffre d'affaires" dans `total_prod_expl`,
 *  "Achats consommés" dans `achats_march`, "Charges de personnel" dans
 *  `salaires` (cf. FIX_PARSING_EXCEL.md). Aucune ventilation ventes vs
 *  production native — c'est le scénario qui déclenchait le bug "CA = —". */
function fixtureTechnofroid2025(): MappedFinancialData {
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
  return m;
}

/** TECHNOFROID 2026 — le fichier qui exhibait le bug en prod. */
function fixtureTechnofroid2026(): MappedFinancialData {
  const m = createEmptyMappedFinancialData();
  m.total_prod_expl = 2_140_000;
  m.achats_march = 910_000;
  m.salaires = 700_000;
  m.total_charges_expl = 1_760_000;
  m.ebit = 380_000;
  m.res_net = 268_000;
  m.resultat_exercice = 268_000;
  m.total_cp = 940_000;
  m.total_actif = 1_500_000;
  m.total_passif = 1_500_000;
  return m;
}

describe("[REGRESSION FIX_CASCADE_SIG_CA] cascade SIG sur fichier lumped (CA dans total_prod_expl)", () => {
  it("TECHNOFROID 2026 — CA = 2 140 000 (PAS '—' / null comme avant le fix)", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2026(), 2026);
    expect(stepValue(cascade, "ca")).toBe(2_140_000);
  });

  it("TECHNOFROID 2026 — Valeur ajoutée = 1 230 000 (CA 2 140 000 − Achats 910 000)", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2026(), 2026);
    expect(stepValue(cascade, "valeur_ajoutee")).toBe(1_230_000);
  });

  it("TECHNOFROID 2026 — EBE = 530 000 (VA 1 230 000 − Salaires 700 000)", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2026(), 2026);
    expect(stepValue(cascade, "ebe")).toBe(530_000);
  });

  it("TECHNOFROID 2026 — Résultat d'exploitation = 380 000 (m.ebit prioritaire, non cassé)", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2026(), 2026);
    expect(stepValue(cascade, "resultat_exploitation")).toBe(380_000);
  });

  it("TECHNOFROID 2026 — Résultat net = 268 000 (m.res_net prioritaire, non cassé)", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2026(), 2026);
    expect(stepValue(cascade, "resultat_net")).toBe(268_000);
  });

  it("TECHNOFROID 2026 — Marge commerciale = null (pas de ventes_march → pas de '−910 000' parasite)", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2026(), 2026);
    expect(stepValue(cascade, "marge_commerciale")).toBeNull();
  });

  it("TECHNOFROID 2026 — Production de l'exercice = null (pas de breakdown natif)", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2026(), 2026);
    expect(stepValue(cascade, "production_exercice")).toBeNull();
  });
});

describe("[REGRESSION] cohérence cascade SIG ↔ KPI Synthèse (même source de vérité)", () => {
  it("TECHNOFROID 2026 — CA cascade = kpis.ca Synthèse", () => {
    const m = fixtureTechnofroid2026();
    const cascade = buildSigCascade(m, 2026);
    const kpis = computeKpis(m);
    expect(stepValue(cascade, "ca")).toBe(kpis.ca);
  });

  it("TECHNOFROID 2026 — VA cascade = kpis.va Synthèse", () => {
    const m = fixtureTechnofroid2026();
    const cascade = buildSigCascade(m, 2026);
    const kpis = computeKpis(m);
    expect(stepValue(cascade, "valeur_ajoutee")).toBe(kpis.va);
  });

  it("TECHNOFROID 2026 — EBE cascade = kpis.ebitda Synthèse", () => {
    const m = fixtureTechnofroid2026();
    const cascade = buildSigCascade(m, 2026);
    const kpis = computeKpis(m);
    expect(stepValue(cascade, "ebe")).toBe(kpis.ebitda);
  });

  it("TECHNOFROID 2025 — cohérence sur l'autre fixture lumped", () => {
    const m = fixtureTechnofroid2025();
    const cascade = buildSigCascade(m, 2025);
    const kpis = computeKpis(m);
    expect(stepValue(cascade, "ca")).toBe(kpis.ca);
    expect(stepValue(cascade, "valeur_ajoutee")).toBe(kpis.va);
    expect(stepValue(cascade, "ebe")).toBe(kpis.ebitda);
  });
});

describe("buildSigCascade — TECHNOFROID 2025 (lumped — fichier-pivot du fix Excel)", () => {
  it("CA = 1 850 000 (fallback total_prod_expl)", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2025(), 2025);
    expect(stepValue(cascade, "ca")).toBe(1_850_000);
  });

  it("VA = 1 030 000 ; EBE = 410 000 ; REX = 290 000 ; RN = 203 000", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2025(), 2025);
    expect(stepValue(cascade, "valeur_ajoutee")).toBe(1_030_000);
    expect(stepValue(cascade, "ebe")).toBe(410_000);
    expect(stepValue(cascade, "resultat_exploitation")).toBe(290_000);
    expect(stepValue(cascade, "resultat_net")).toBe(203_000);
  });
});

describe("buildSigCascade — scénario avec breakdown natif ventes/production (PDF Vision ou liasse complète)", () => {
  it("CA = ventes + production (computeCa policy), Marge commerciale calculable", () => {
    const m = createEmptyMappedFinancialData();
    m.ventes_march = 500_000;
    m.prod_vendue = 1_200_000;
    m.achats_march = 200_000; // Achats marchandises (côté commercial)
    m.achats_mp = 300_000;    // Achats matières premières (côté production)
    m.ace = 150_000;          // Autres charges externes
    m.salaires = 400_000;
    m.dap = 80_000;
    const cascade = buildSigCascade(m, 2025);

    // CA = 500 000 + 1 200 000 = 1 700 000
    expect(stepValue(cascade, "ca")).toBe(1_700_000);
    // Marge commerciale = 500 000 − 200 000 = 300 000
    expect(stepValue(cascade, "marge_commerciale")).toBe(300_000);
    // Production exercice = 1 200 000
    expect(stepValue(cascade, "production_exercice")).toBe(1_200_000);
    // VA = effectiveTotalProdExpl (= 500+1200=1700) − (200+300+150) = 1 050 000
    expect(stepValue(cascade, "valeur_ajoutee")).toBe(1_050_000);
    // EBE = VA − salaires = 1 050 000 − 400 000 = 650 000
    expect(stepValue(cascade, "ebe")).toBe(650_000);
  });
});

describe("buildSigCascade — cas limites", () => {
  it("MappedFinancialData vide → toutes les étapes à null (pas de NaN, pas de négatif parasite)", () => {
    const cascade = buildSigCascade(createEmptyMappedFinancialData(), null);
    for (const step of cascade.steps) {
      expect(step.value).toBeNull();
    }
  });

  it("Résultat net = m.res_net en priorité sur la cascade calculée", () => {
    const m = createEmptyMappedFinancialData();
    m.prod_vendue = 1_000_000;
    m.res_net = 250_000;
    const cascade = buildSigCascade(m, 2025);
    expect(stepValue(cascade, "resultat_net")).toBe(250_000);
  });

  it("Marge commerciale = null quand ventes_march est null, MÊME SI achats_march existe (anti-bug -910 000)", () => {
    const m = createEmptyMappedFinancialData();
    m.total_prod_expl = 2_000_000;
    m.achats_march = 500_000;
    const cascade = buildSigCascade(m, 2025);
    expect(stepValue(cascade, "marge_commerciale")).toBeNull();
  });

  it("Sans m.ebit ni total_charges_expl, REX = null (aligné sur kpiEngine)", () => {
    const m = createEmptyMappedFinancialData();
    m.total_prod_expl = 1_000_000;
    m.achats_march = 200_000;
    m.salaires = 300_000;
    // pas de m.ebit, pas de m.total_charges_expl
    const cascade = buildSigCascade(m, 2025);
    expect(stepValue(cascade, "resultat_exploitation")).toBeNull();
  });

  it("Sans m.ebit mais avec total_charges_expl, REX = total_prod_expl − total_charges_expl", () => {
    const m = createEmptyMappedFinancialData();
    m.total_prod_expl = 1_500_000;
    m.total_charges_expl = 1_200_000;
    const cascade = buildSigCascade(m, 2025);
    expect(stepValue(cascade, "resultat_exploitation")).toBe(300_000);
  });

  it("fiscalYear propagé", () => {
    const cascade = buildSigCascade(fixtureTechnofroid2025(), 2025);
    expect(cascade.fiscalYear).toBe(2025);
  });
});
