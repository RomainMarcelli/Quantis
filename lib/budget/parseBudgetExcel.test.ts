// File: lib/budget/parseBudgetExcel.test.ts
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseBudgetExcel } from "./parseBudgetExcel";

function buildBudgetXlsx(rows: Array<[string, number | string]>): Buffer {
  const ws = XLSX.utils.aoa_to_sheet([["Poste", "Montant prévu"], ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Budget");
  const out = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return Buffer.from(out);
}

describe("parseBudgetExcel — réutilise le pipeline Excel + mapping centralisé", () => {
  it("parse un template simple (1 colonne valeur) et capte les postes 2033-SD", () => {
    const buf = buildBudgetXlsx([
      ["Chiffre d'affaires", 3_000_000],
      ["Achats consommés", 1_200_000],
      ["Charges de personnel", 900_000],
      ["Dotations aux amortissements", 200_000],
      ["Dotations aux provisions", 30_000],
      ["Total actif", 2_500_000],
      ["Total passif", 2_500_000],
      ["Capitaux propres", 1_400_000],
      ["Total dettes", 1_000_000],
    ]);

    const result = parseBudgetExcel(buf, "budget-2027.xlsx");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.mappedData.total_prod_expl).toBe(3_000_000);
    expect(result.mappedData.achats_march).toBe(1_200_000); // "achats consommés" → achats_march
    expect(result.mappedData.salaires).toBe(900_000);        // "charges de personnel" → salaires
    expect(result.mappedData.dap).toBe(200_000);
    expect(result.mappedData.dprov).toBe(30_000);            // FIX_TFT_MAPPING_ET_NAV
    expect(result.mappedData.total_actif).toBe(2_500_000);
    expect(result.mappedData.total_passif).toBe(2_500_000);
    expect(result.mappedData.total_cp).toBe(1_400_000);
    expect(result.mappedData.total_dettes).toBe(1_000_000);  // FIX_QUALITY_PASSIF
  });

  it("renvoie error='no-mapping' si aucun poste 2033-SD reconnu", () => {
    const buf = buildBudgetXlsx([
      ["Poste exotique 1", 100],
      ["Catégorie inconnue 2", 200],
    ]);
    const result = parseBudgetExcel(buf, "budget-malforme.xlsx");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("no-mapping");
  });

  it("ne crash pas sur un buffer vide / invalide → error renvoyé proprement", () => {
    const result = parseBudgetExcel(Buffer.alloc(0), "vide.xlsx");
    expect(result.ok).toBe(false);
  });

  it("budget partiel (CA seul) reste valide — postes manquants restent null", () => {
    // Cas brief : "Budget partiel (certains postes seulement) → compare les
    // postes dispo, "—" sur les autres". Le parser laisse simplement les
    // postes manquants à null — c'est `resolveReferenceForField` qui décide
    // le fallback ligne par ligne côté UI.
    const buf = buildBudgetXlsx([["Chiffre d'affaires", 3_000_000]]);
    const result = parseBudgetExcel(buf, "budget-partiel.xlsx");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mappedData.total_prod_expl).toBe(3_000_000);
    expect(result.mappedData.salaires).toBeNull();
    expect(result.mappedData.total_actif).toBeNull();
  });

  it("expose le sourceFileName pour la traçabilité", () => {
    const buf = buildBudgetXlsx([["Chiffre d'affaires", 1_000]]);
    const result = parseBudgetExcel(buf, "budget-test.xlsx");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sourceFileName).toBe("budget-test.xlsx");
  });
});
