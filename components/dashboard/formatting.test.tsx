// components/dashboard/formatting.test.tsx
// Verrouille l'échelle EXPLICITE de formatPercent (bug F-C1 : l'ancienne
// heuristique « ≤ 1 donc ×100 » affichait les marges fines déjà en % au centuple).
import { describe, expect, it } from "vitest";
import { formatPercent, INSUFFICIENT_DATA_LABEL } from "@/components/dashboard/formatting";

describe("formatPercent", () => {
  it("retourne le label d'indisponibilité pour null", () => {
    expect(formatPercent(null)).toBe(INSUFFICIENT_DATA_LABEL);
  });

  describe('échelle "percent" (défaut) — la valeur est DÉJÀ un pourcentage', () => {
    it("n'applique JAMAIS de ×100 (régression F-C1 : marge fine 0,8 % ne doit pas devenir 80 %)", () => {
      expect(formatPercent(0.8)).toBe("0.8%");
    });

    it("affiche une marge nette normale telle quelle", () => {
      expect(formatPercent(6.5)).toBe("6.5%");
    });

    it("affiche une marge EBITDA standard telle quelle", () => {
      expect(formatPercent(25)).toBe("25.0%");
    });

    it("gère le 0 et les valeurs négatives sans conversion", () => {
      expect(formatPercent(0)).toBe("0.0%");
      expect(formatPercent(-13)).toBe("-13.0%");
    });

    it("respecte le nombre de décimales demandé", () => {
      expect(formatPercent(6.48, 1)).toBe("6.5%");
      expect(formatPercent(6.48, 2)).toBe("6.48%");
    });
  });

  describe('échelle "ratio" — la valeur 0–1 est convertie en %', () => {
    it("convertit un ROE/ROCE stocké en ratio (0.085 → 8,5 %)", () => {
      expect(formatPercent(0.085, 1, "ratio")).toBe("8.5%");
    });

    it("ATLANTIQUE 2026 : ROE 0.12 → 12,0 %, ROCE 0.13 → 13,0 %, N-1 0.11 → 11,0 %", () => {
      expect(formatPercent(0.12, 1, "ratio")).toBe("12.0%");
      expect(formatPercent(0.13, 1, "ratio")).toBe("13.0%");
      expect(formatPercent(0.11, 1, "ratio")).toBe("11.0%");
    });

    it("convertit une solvabilité stockée en ratio (0.35 → 35 %)", () => {
      expect(formatPercent(0.35, 1, "ratio")).toBe("35.0%");
    });

    it("convertit un TMSCV stocké en ratio (0.3 → 30 %)", () => {
      expect(formatPercent(0.3, 1, "ratio")).toBe("30.0%");
    });

    it("ne plafonne pas : un ratio > 1 dépasse 100 %", () => {
      expect(formatPercent(1.5, 1, "ratio")).toBe("150.0%");
    });
  });
});
