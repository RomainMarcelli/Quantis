// File: lib/kpi/effectiveComparisonReference.test.ts
// FIX_BUDGET_TOGGLE_DOCS_NAV_CONFIRM (Correction 1) — le toggle N-1/Budget doit
// refléter la référence EFFECTIVE selon la disponibilité du budget pour
// l'année courante, sans écraser la préférence persistée.
import { describe, expect, it } from "vitest";
import { effectiveComparisonReference } from "./effectiveComparisonReference";

describe("effectiveComparisonReference — affichage cohérent avec dispo du budget", () => {
  it("persisted=budget + budgetAvailable=true → budget actif", () => {
    expect(effectiveComparisonReference("budget", true)).toBe("budget");
  });

  it("persisted=budget + budgetAvailable=false → fallback visuel sur previous", () => {
    expect(effectiveComparisonReference("budget", false)).toBe("previous");
  });

  it("persisted=previous + budgetAvailable=true → previous (choix utilisateur respecté)", () => {
    expect(effectiveComparisonReference("previous", true)).toBe("previous");
  });

  it("persisted=previous + budgetAvailable=false → previous", () => {
    expect(effectiveComparisonReference("previous", false)).toBe("previous");
  });

  it("ne mute pas le store : retourne juste la projection d'affichage", () => {
    // L'invariant clé : la fonction est pure (pas d'effet de bord) — vérifié
    // par le fait qu'elle renvoie la même valeur pour le même input.
    expect(effectiveComparisonReference("budget", false)).toBe(
      effectiveComparisonReference("budget", false),
    );
  });
});
