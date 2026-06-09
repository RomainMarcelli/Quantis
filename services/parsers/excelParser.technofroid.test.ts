// File: services/parsers/excelParser.technofroid.test.ts
// Régression END-TO-END du fix EXCEL (FIX_PARSING_EXCEL.md).
//
// Construit le fichier-pivot TECHNOFROID 2025 décrit dans la mission :
//
//     TECHNOFROID SARL — Comptes annuels 2025
//     Exercice clos le 31/12/2025 — SIREN 123 456 789 — liasse fiscale 2050
//     Poste | 2025 | 2024
//     Chiffre d'affaires | 1850000 | 1720000
//     Achats consommés | 820000 | 770000
//     Valeur ajoutée | 1030000 | 950000
//     Charges de personnel | 620000 | 590000
//     Excédent brut d'exploitation (EBE) | 410000 | 360000
//     Charges d'exploitation | 1560000 | 1470000
//     Résultat d'exploitation | 290000 | 250000
//     Capitaux propres | 740000 | 620000
//     Total actif | 1320000 | 1180000
//     Total passif | 1320000 | 1180000
//     Résultat net | 203000 | 175000
//
// Critère de succès (mission) : chaque poste lu sur la colonne N (= 2025), pas
// d'addition CA+CP, pas de nombre géant lié au sous-titre "liasse fiscale 2050".

import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseExcelBuffer } from "@/services/parsers/excelParser";
import {
  applyLegacyFinancialFactsToMappedData,
  mapMappedDataToFinancialFacts,
  mapRawDataToMappedFinancialData,
  mergeRawAnalysisData,
} from "@/services/mapping/financialDataMapper";
import { mergeFinancialFacts } from "@/services/parsers/financialFactsExtractor";
import { computeKpis } from "@/services/kpiEngine";

const TECHNOFROID_ROWS: (string | number)[][] = [
  ["TECHNOFROID SARL — Comptes annuels 2025"],
  ["Exercice clos le 31/12/2025 — SIREN 123 456 789 — liasse fiscale 2050"],
  ["Poste", 2025, 2024],
  ["Chiffre d'affaires", 1850000, 1720000],
  ["Achats consommés", 820000, 770000],
  ["Valeur ajoutée", 1030000, 950000],
  ["Charges de personnel", 620000, 590000],
  ["Excédent brut d'exploitation (EBE)", 410000, 360000],
  ["Charges d'exploitation", 1560000, 1470000],
  ["Résultat d'exploitation", 290000, 250000],
  ["Capitaux propres", 740000, 620000],
  ["Total actif", 1320000, 1180000],
  ["Total passif", 1320000, 1180000],
  ["Résultat net", 203000, 175000],
];

function buildTechnofroidBuffer(): Buffer {
  const ws = XLSX.utils.aoa_to_sheet(TECHNOFROID_ROWS);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Comptes");
  const out = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return Buffer.from(out as ArrayBuffer);
}

function runFullPipeline(buf: Buffer) {
  const parsed = parseExcelBuffer(buf, "TECHNOFROID_2025.xlsx");
  const rawData = mergeRawAnalysisData([parsed.rawData]);
  const legacyFacts = mergeFinancialFacts([
    {
      revenue: parsed.metrics.find((m) => m.key === "revenue")?.value ?? null,
      expenses: parsed.metrics.find((m) => m.key === "expenses")?.value ?? null,
      payroll: parsed.metrics.find((m) => m.key === "payroll")?.value ?? null,
      treasury: parsed.metrics.find((m) => m.key === "treasury")?.value ?? null,
      receivables: parsed.metrics.find((m) => m.key === "receivables")?.value ?? null,
      payables: parsed.metrics.find((m) => m.key === "payables")?.value ?? null,
      inventory: parsed.metrics.find((m) => m.key === "inventory")?.value ?? null,
    },
  ]);
  const mappedBase = mapRawDataToMappedFinancialData(rawData);
  const mapped = applyLegacyFinancialFactsToMappedData(mappedBase, legacyFacts);
  return { parsed, mapped, kpis: computeKpis(mapped) };
}

describe("[REGRESSION] TECHNOFROID 2025 — chaque poste lu sur la colonne N", () => {
  it("Chiffre d'affaires = 1 850 000 (PAS 2 590 000 = CA + Capitaux propres)", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    expect(mapped.total_prod_expl).toBe(1_850_000);
  });

  it("Achats consommés = 820 000 → achats_march", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    expect(mapped.achats_march).toBe(820_000);
  });

  it("Charges de personnel = 620 000 → salaires", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    expect(mapped.salaires).toBe(620_000);
  });

  it("Charges d'exploitation = 1 560 000 (PAS 2 180 000 = expl + perso)", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    expect(mapped.total_charges_expl).toBe(1_560_000);
  });

  it("Résultat d'exploitation = 290 000 → ebit", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    expect(mapped.ebit).toBe(290_000);
  });

  it("Capitaux propres = 740 000 → total_cp (PAS rangé dans revenue !)", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    expect(mapped.total_cp).toBe(740_000);
  });

  it("Total actif = 1 320 000", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    expect(mapped.total_actif).toBe(1_320_000);
  });

  it("Total passif = 1 320 000 (distingué de Total actif)", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    expect(mapped.total_passif).toBe(1_320_000);
  });

  it("Résultat net = 203 000 → res_net + resultat_exercice", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    expect(mapped.res_net).toBe(203_000);
    expect(mapped.resultat_exercice).toBe(203_000);
  });

  it("legacyFacts.revenue n'est PAS pollué par le sous-titre 'liasse 2050' (PAS de nombre géant)", () => {
    const { parsed } = runFullPipeline(buildTechnofroidBuffer());
    const rev = parsed.metrics.find((m) => m.key === "revenue");
    expect(rev?.value).toBe(1_850_000);
    // Garde-fou : pas de 3.11e20 silencieux
    expect((rev?.value ?? 0) < 1e10).toBe(true);
  });
});

describe("[REGRESSION] TECHNOFROID — KPI dérivés cohérents avec les valeurs N", () => {
  it("ca = 1 850 000, VA = 1 030 000, EBITDA/EBE = 410 000, marge EBITDA ≈ 22.16 %", () => {
    const { kpis } = runFullPipeline(buildTechnofroidBuffer());
    expect(kpis.ca).toBe(1_850_000);
    expect(kpis.va).toBe(1_030_000);
    expect(kpis.ebitda).toBe(410_000);
    expect(kpis.ebe).toBe(410_000);
    expect(kpis.marge_ebitda).not.toBeNull();
    expect(Math.abs(kpis.marge_ebitda! - 22.162)).toBeLessThan(0.1);
  });

  it("ROE ≈ 27 % (203 000 / 740 000, arrondi 2 décimales)", () => {
    // roundOrNull arrondit à 2 décimales → 0.27 (vs ratio brut 0.2743)
    const { kpis } = runFullPipeline(buildTechnofroidBuffer());
    expect(kpis.roe).not.toBeNull();
    expect(Math.abs(kpis.roe! - 0.27)).toBeLessThan(0.01);
  });

  it("solvabilité ≈ 56 % (740 000 / 1 320 000, arrondi 2 décimales)", () => {
    const { kpis } = runFullPipeline(buildTechnofroidBuffer());
    expect(kpis.solvabilite).not.toBeNull();
    expect(Math.abs(kpis.solvabilite! - 0.56)).toBeLessThan(0.01);
  });

  it("FinancialFacts (UI) reflète les valeurs N (revenue = 1 850 000, expenses = 1 560 000)", () => {
    const { mapped } = runFullPipeline(buildTechnofroidBuffer());
    const facts = mapMappedDataToFinancialFacts(mapped);
    expect(facts.revenue).toBe(1_850_000);
    expect(facts.expenses).toBe(1_560_000);
    // payroll = sum(salaires=620_000, charges_soc=null) → null par convention
    // de `sum` (renvoie null si une entrée est null). C'est OK : TECHNOFROID
    // n'a pas de ligne "charges sociales" séparée. Le KPI `ratio_masse_salariale`
    // côté kpiEngine utilise sumPartial et reste calculé correctement.
    expect(facts.payroll).toBeNull();
  });
});

describe("[REGRESSION] TECHNOFROID — variante minimale (sans titre/sous-titre)", () => {
  function buildMin(): Buffer {
    const ws = XLSX.utils.aoa_to_sheet(TECHNOFROID_ROWS.slice(2));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Comptes");
    return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as ArrayBuffer);
  }

  it("CA = 1 850 000 (le cas pivot analytique 1 850 000 + 740 000 = 2 590 000 ne se produit plus)", () => {
    const { mapped } = runFullPipeline(buildMin());
    expect(mapped.total_prod_expl).toBe(1_850_000);
  });

  it("salaires = 620 000, total_cp = 740 000, ebit = 290 000, res_net = 203 000 (toutes les valeurs N)", () => {
    const { mapped } = runFullPipeline(buildMin());
    expect(mapped.salaires).toBe(620_000);
    expect(mapped.total_cp).toBe(740_000);
    expect(mapped.ebit).toBe(290_000);
    expect(mapped.res_net).toBe(203_000);
  });
});

describe("[REGRESSION] Désambiguïsation 'TOTAL GÉNÉRAL' actif/passif", () => {
  it("'Total actif' → total_actif uniquement, 'Total passif' → total_passif uniquement", () => {
    const rows: (string | number)[][] = [
      ["Poste", 2025],
      ["Total actif", 1_500_000],
      ["Total passif", 1_500_000],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Bilan");
    const buf = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as ArrayBuffer);
    const { mapped } = runFullPipeline(buf);
    expect(mapped.total_actif).toBe(1_500_000);
    expect(mapped.total_passif).toBe(1_500_000);
  });

  it("'TOTAL GÉNÉRAL' SEUL (sans actif/passif) → ni total_actif ni total_passif (préfère null à faux)", () => {
    const rows: (string | number)[][] = [
      ["Poste", 2025],
      ["TOTAL GÉNÉRAL", 1_500_000],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Bilan");
    const buf = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as ArrayBuffer);
    const { mapped } = runFullPipeline(buf);
    expect(mapped.total_actif).toBeNull();
    expect(mapped.total_passif).toBeNull();
  });
});
