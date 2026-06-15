// File: lib/kpi/resolveReferenceKpis.test.ts
import { describe, expect, it } from "vitest";
import {
  resolveReferenceKpis,
  resolveReferenceForField,
} from "./resolveReferenceKpis";
import type { CalculatedKpis } from "@/types/analysis";

function kpis(overrides: Partial<CalculatedKpis>): CalculatedKpis {
  // Minimal CalculatedKpis : on construit un objet vide puis on fusionne les
  // overrides. Cast tolérant pour le test (on n'a pas besoin de TOUS les
  // champs du registre — seulement ceux utilisés par les assertions).
  return { ca: null, ebitda: null, va: null, ebe: null, ...overrides } as unknown as CalculatedKpis;
}

describe("resolveReferenceKpis — bascule mode + fallback silencieux", () => {
  it("mode=previous → renvoie previousKpis sans regarder budget", () => {
    const prev = kpis({ ca: 2_000_000 });
    const budget = kpis({ ca: 3_000_000 });
    const r = resolveReferenceKpis({ mode: "previous", previousKpis: prev, budgetKpis: budget });
    expect(r.effective).toBe("previous");
    expect(r.kpis).toBe(prev);
  });

  it("mode=budget + budget dispo → renvoie budget", () => {
    const prev = kpis({ ca: 2_000_000 });
    const budget = kpis({ ca: 3_000_000 });
    const r = resolveReferenceKpis({ mode: "budget", previousKpis: prev, budgetKpis: budget });
    expect(r.effective).toBe("budget");
    expect(r.kpis).toBe(budget);
  });

  it("mode=budget + budget absent → FALLBACK silencieux sur previous", () => {
    const prev = kpis({ ca: 2_000_000 });
    const r = resolveReferenceKpis({ mode: "budget", previousKpis: prev, budgetKpis: null });
    expect(r.effective).toBe("previous");
    expect(r.kpis).toBe(prev);
  });

  it("mode=budget + ni budget ni previous → none (pas de crash, pas de N/D)", () => {
    const r = resolveReferenceKpis({ mode: "budget", previousKpis: null, budgetKpis: null });
    expect(r.effective).toBe("none");
    expect(r.kpis).toBeNull();
  });

  it("mode=previous + previous absent → none", () => {
    const r = resolveReferenceKpis({ mode: "previous", previousKpis: null, budgetKpis: null });
    expect(r.effective).toBe("none");
    expect(r.kpis).toBeNull();
  });
});

describe("resolveReferenceForField — fallback par champ (budget partiel)", () => {
  it("budget partiel : poste rempli → budget gagne", () => {
    const r = resolveReferenceForField("ca", {
      mode: "budget",
      previousKpis: kpis({ ca: 2_000_000 }),
      budgetKpis: kpis({ ca: 3_000_000, ebitda: null }),
    });
    expect(r.effective).toBe("budget");
    expect(r.value).toBe(3_000_000);
  });

  it("budget partiel : poste null dans le budget → fallback silencieux sur previous", () => {
    const r = resolveReferenceForField("ebitda", {
      mode: "budget",
      previousKpis: kpis({ ebitda: 500_000 }),
      budgetKpis: kpis({ ca: 3_000_000, ebitda: null }),
    });
    expect(r.effective).toBe("previous");
    expect(r.value).toBe(500_000);
  });

  it("budget absent ET previous absent sur le champ → none", () => {
    const r = resolveReferenceForField("ebitda", {
      mode: "budget",
      previousKpis: kpis({ ca: 2_000_000 }),
      budgetKpis: null,
    });
    expect(r.effective).toBe("none");
    expect(r.value).toBeNull();
  });

  it("budget = 0 sur le poste → reste valide (computePeriodComparison gère ref=0)", () => {
    // Cas limite du brief : "Budget = 0 sur un poste → pas de division par zéro".
    // La résolution renvoie 0 ; la primitive computePeriodComparison gère.
    const r = resolveReferenceForField("ca", {
      mode: "budget",
      previousKpis: kpis({ ca: 1_000_000 }),
      budgetKpis: kpis({ ca: 0 }),
    });
    expect(r.effective).toBe("budget");
    expect(r.value).toBe(0);
  });
});

describe("resolveReferenceKpis — non-régression comparaison N-1 (étape 1)", () => {
  it("absence totale de provider/store → comportement legacy intact (previous)", () => {
    // Simule l'appel par défaut comme avant l'introduction du budget.
    const prev = kpis({ ca: 2_140_000 });
    const r = resolveReferenceKpis({ mode: "previous", previousKpis: prev, budgetKpis: null });
    expect(r.effective).toBe("previous");
    expect(r.kpis).toBe(prev);
  });
});
