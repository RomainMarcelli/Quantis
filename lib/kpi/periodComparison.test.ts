import { describe, it, expect } from "vitest";
import { computePeriodComparison } from "./periodComparison";

describe("computePeriodComparison", () => {
  it("calcule delta absolu et delta % quand les deux valeurs sont finies", () => {
    const r = computePeriodComparison(50_000, 52_000, true);
    expect(r).not.toBeNull();
    expect(r!.deltaAbs).toBe(-2000);
    expect(r!.deltaPct).toBeCloseTo(-3.846, 2);
  });

  it("CA en hausse (higherIsBetter=true) → isPositive=true", () => {
    const r = computePeriodComparison(110, 100, true);
    expect(r!.isPositive).toBe(true);
  });

  it("CA en baisse (higherIsBetter=true) → isPositive=false", () => {
    const r = computePeriodComparison(90, 100, true);
    expect(r!.isPositive).toBe(false);
  });

  it("BFR en hausse (higherIsBetter=false) → isPositive=false", () => {
    const r = computePeriodComparison(110, 100, false);
    expect(r!.isPositive).toBe(false);
  });

  it("BFR en baisse (higherIsBetter=false) → isPositive=true", () => {
    const r = computePeriodComparison(90, 100, false);
    expect(r!.isPositive).toBe(true);
  });

  it("direction inconnue → isPositive=null", () => {
    const r = computePeriodComparison(110, 100, null);
    expect(r!.isPositive).toBeNull();
  });

  it("delta nul → isPositive=null (sens indéfinissable)", () => {
    const r = computePeriodComparison(100, 100, true);
    expect(r!.deltaAbs).toBe(0);
    expect(r!.isPositive).toBeNull();
  });

  it("référence = 0 → deltaPct=null, volume seul exploitable", () => {
    const r = computePeriodComparison(50, 0, true);
    expect(r!.deltaAbs).toBe(50);
    expect(r!.deltaPct).toBeNull();
    expect(r!.isPositive).toBe(true);
  });

  it("retourne null si current n'est pas un nombre fini", () => {
    expect(computePeriodComparison(null, 100, true)).toBeNull();
    expect(computePeriodComparison(undefined, 100, true)).toBeNull();
    expect(computePeriodComparison(NaN, 100, true)).toBeNull();
    expect(computePeriodComparison(Infinity, 100, true)).toBeNull();
  });

  it("retourne null si reference n'est pas un nombre fini", () => {
    expect(computePeriodComparison(100, null, true)).toBeNull();
    expect(computePeriodComparison(100, undefined, true)).toBeNull();
    expect(computePeriodComparison(100, NaN, true)).toBeNull();
  });

  it("reference négative : signe de la variation préservé", () => {
    // Résultat net déficitaire qui s'améliore : -10k → -5k = +5k de gain.
    const r = computePeriodComparison(-5000, -10000, true);
    expect(r!.deltaAbs).toBe(5000);
    expect(r!.deltaPct).toBeCloseTo(50, 2); // +50 % vs |référence|
    expect(r!.isPositive).toBe(true);
  });

  it("exemple mission : CA mai 50 000 € vs 52 000 € → -2000, -3,8 %", () => {
    const r = computePeriodComparison(50_000, 52_000, true);
    expect(r!.deltaAbs).toBe(-2000);
    expect(r!.deltaPct).toBeCloseTo(-3.846, 2);
    expect(r!.isPositive).toBe(false);
  });
});
