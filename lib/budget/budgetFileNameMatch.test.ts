// File: lib/budget/budgetFileNameMatch.test.ts
// FIX_BUDGET_TOGGLE_DOCS_NAV_CONFIRM (Correction 4) — friction si le nom du
// fichier budget ne correspond pas à l'entreprise / ses documents.
import { describe, expect, it } from "vitest";
import {
  needsBudgetImportConfirmation,
  normalizeForMatch,
} from "./budgetFileNameMatch";

describe("normalizeForMatch — nettoyage tokens", () => {
  it("retire extension, accents, chiffres, mots génériques", () => {
    expect(normalizeForMatch("Budget_ATLANTIQUE_2026.xlsx")).toEqual(["atlantique"]);
  });

  it("garde plusieurs tokens significatifs", () => {
    expect(normalizeForMatch("BOB & CO 2026 budget.xlsx")).toEqual(["bob"]);
  });

  it("retire tokens courts (< 4 lettres)", () => {
    expect(normalizeForMatch("SA Co Final.xlsx")).toEqual([]);
  });

  it("retire mots génériques (budget, previsionnel, comptes...)", () => {
    expect(normalizeForMatch("budget previsionnel 2026.xlsx")).toEqual([]);
  });

  it("normalise les accents", () => {
    expect(normalizeForMatch("Société Technofroid 2026.xlsx")).toContain("technofroid");
  });
});

describe("needsBudgetImportConfirmation — détection nom étranger", () => {
  it("ATLANTIQUE sur BOB & CO sans documents → confirmation", () => {
    expect(
      needsBudgetImportConfirmation({
        fileName: "BUDGET_ATLANTIQUE_2026.xlsx",
        companyName: "BOB & CO",
      }),
    ).toBe(true);
  });

  it("Budget BOB 2026 sur BOB & CO → import direct (match token)", () => {
    expect(
      needsBudgetImportConfirmation({
        fileName: "Budget BOB 2026.xlsx",
        companyName: "BOB & CO",
      }),
    ).toBe(false);
  });

  it("nom fichier contient le nom entreprise → import direct", () => {
    expect(
      needsBudgetImportConfirmation({
        fileName: "Previsionnel_Technofroid_complet.xlsx",
        companyName: "Technofroid",
      }),
    ).toBe(false);
  });

  it("nom entreprise contient le nom fichier → import direct", () => {
    expect(
      needsBudgetImportConfirmation({
        fileName: "Atlantique.xlsx",
        companyName: "Atlantique Industries SAS",
      }),
    ).toBe(false);
  });

  it("fichier ne matche pas l'entreprise mais matche un document existant → import direct", () => {
    expect(
      needsBudgetImportConfirmation({
        fileName: "BUDGET_ATLANTIQUE_2026.xlsx",
        companyName: "Holding Vyzor",
        existingDocumentNames: ["DOC_ATLANTIQUE_2025_bilan.xlsx"],
      }),
    ).toBe(false);
  });

  it("fichier ne matche ni l'entreprise ni les documents → confirmation", () => {
    expect(
      needsBudgetImportConfirmation({
        fileName: "BUDGET_ATLANTIQUE_2026.xlsx",
        companyName: "BOB & CO",
        existingDocumentNames: ["DOC_TECHNOFROID_2026.xlsx", "BOB_2025.xlsx"],
      }),
    ).toBe(true);
  });

  it("aucun token discriminant dans le fichier → confirmation par sécurité", () => {
    expect(
      needsBudgetImportConfirmation({
        fileName: "Budget_2026.xlsx",
        companyName: "BOB & CO",
      }),
    ).toBe(true);
  });

  it("accents et casse ignorés", () => {
    expect(
      needsBudgetImportConfirmation({
        fileName: "société_technofroid_budget.xlsx",
        companyName: "TECHNOFROID",
      }),
    ).toBe(false);
  });
});
