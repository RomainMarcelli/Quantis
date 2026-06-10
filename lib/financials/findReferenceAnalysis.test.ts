// File: lib/financials/findReferenceAnalysis.test.ts
import { describe, expect, it } from "vitest";
import { findPriorYearAnalysis, shiftPeriodByOneYear } from "./findReferenceAnalysis";
import type { AnalysisRecord } from "@/types/analysis";

function mockAnalysis(year: number, id = `a-${year}`): AnalysisRecord {
  return {
    id,
    userId: "u",
    companyId: "c",
    folderName: "f",
    createdAt: `${year}-12-31T00:00:00.000Z`,
    fiscalYear: year,
    sourceFiles: [],
    parsedData: [],
    rawData: { byVariableCode: {}, byLineCode: {}, byLabel: {} },
    mappedData: {} as never,
    financialFacts: {} as never,
    kpis: {} as never,
    quantisScore: {} as never,
  } as unknown as AnalysisRecord;
}

describe("findPriorYearAnalysis", () => {
  it("retourne l'analyse N-1 quand elle existe", () => {
    const list = [mockAnalysis(2025), mockAnalysis(2024), mockAnalysis(2023)];
    const prior = findPriorYearAnalysis(list, 2025);
    expect(prior?.fiscalYear).toBe(2024);
  });

  it("retourne null quand pas d'analyse N-1", () => {
    const list = [mockAnalysis(2025)];
    expect(findPriorYearAnalysis(list, 2025)).toBeNull();
  });

  it("retourne null si currentYear nul/undefined", () => {
    const list = [mockAnalysis(2024)];
    expect(findPriorYearAnalysis(list, null)).toBeNull();
    expect(findPriorYearAnalysis(list, undefined)).toBeNull();
  });

  it("renvoie la première occurrence si plusieurs analyses pour la même année N-1", () => {
    const list = [mockAnalysis(2024, "first"), mockAnalysis(2024, "second")];
    const prior = findPriorYearAnalysis(list, 2025);
    expect(prior?.id).toBe("first");
  });
});

describe("shiftPeriodByOneYear", () => {
  it("décale les deux dates d'exactement un an en arrière", () => {
    const out = shiftPeriodByOneYear("2026-05-01", "2026-05-31");
    expect(out).toEqual({ periodStart: "2025-05-01", periodEnd: "2025-05-31" });
  });

  it("gère un format ISO avec heure (capture YYYY-MM-DD uniquement)", () => {
    const out = shiftPeriodByOneYear("2026-01-01T00:00:00Z", "2026-12-31T23:59:59Z");
    expect(out.periodStart.startsWith("2025-01-01")).toBe(true);
    expect(out.periodEnd.startsWith("2025-12-31")).toBe(true);
  });

  it("renvoie la chaîne d'entrée inchangée si format non parseable", () => {
    const out = shiftPeriodByOneYear("not-a-date", "neither");
    expect(out).toEqual({ periodStart: "not-a-date", periodEnd: "neither" });
  });
});
