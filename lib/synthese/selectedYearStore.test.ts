// File: lib/synthese/selectedYearStore.test.ts
// Role: valide la mémorisation PAR SOURCE de l'exercice sélectionné. Env vitest
// = node (pas de window) → on injecte un faux localStorage sur globalThis.window.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readStoredYear, writeStoredYear } from "@/lib/synthese/selectedYearStore";

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };
});

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe("selectedYearStore", () => {
  it("écrit puis relit l'année d'une source", () => {
    writeStoredYear("fec", "2025");
    expect(readStoredYear("fec")).toBe("2025");
  });

  it("isole les années PAR source (Documents ≠ Pennylane)", () => {
    writeStoredYear("fec", "2025");
    writeStoredYear("pennylane", "2026");
    expect(readStoredYear("fec")).toBe("2025");
    expect(readStoredYear("pennylane")).toBe("2026");
  });

  it("met à jour la valeur d'une source sans toucher aux autres", () => {
    writeStoredYear("fec", "2024");
    writeStoredYear("pennylane", "2026");
    writeStoredYear("fec", "2025");
    expect(readStoredYear("fec")).toBe("2025");
    expect(readStoredYear("pennylane")).toBe("2026");
  });

  it("retourne null pour une source jamais mémorisée", () => {
    expect(readStoredYear("odoo")).toBeNull();
  });

  it("persiste durablement (relecture indépendante du même backing store)", () => {
    writeStoredYear("fec", "2025");
    // Une nouvelle lecture relit le localStorage (pas un cache mémoire).
    expect(readStoredYear("fec")).toBe("2025");
    expect(store.get("vyzor.selectedFiscalYear.v1")).toContain("2025");
  });

  it("ignore une année vide (pas d'écrasement)", () => {
    writeStoredYear("fec", "2025");
    writeStoredYear("fec", "");
    expect(readStoredYear("fec")).toBe("2025");
  });

  it("sans window (SSR) : lecture null, écriture inerte (pas d'exception)", () => {
    delete (globalThis as unknown as { window?: unknown }).window;
    expect(readStoredYear("fec")).toBeNull();
    expect(() => writeStoredYear("fec", "2025")).not.toThrow();
  });
});
