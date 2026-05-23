// File: services/analysisStore.companyScope.test.ts
// Phase 2 (hardening multi-tenant) — TESTS ROUGES + garde d'isolation.
// D3 (Option A) : les lectures de données de dossier sont scopées par
// companyId SEUL. L'autorisation reste en frontière (requireCompanyAccess).
// Le filtre where("userId", ...) doit disparaître pour les lectures scopées
// dossier, sinon la continuité casse au transfert de propriété (une analyse
// créée par le cabinet et une créée par le dirigeant portent des userId
// différents sur le même companyId).
//
// État actuel : listUserAnalyses ajoute TOUJOURS where("userId","==",userId)
// en plus de companyId → D3.3a (continuité) est attendu ROUGE.
// D3.3b (isolation préservée par companyId) reste VERT.

import { beforeEach, describe, expect, it, vi } from "vitest";

// ─── Fake client Firestore (SDK modulaire firebase/firestore) ────────────
type Doc = Record<string, unknown>;
type Constraint = { __c: true; field: string; op: string; value: unknown };
const analysesStore = new Map<string, Doc>();

vi.mock("@/lib/firebase", () => ({ firestoreDb: { __fake: true } }));

// On isole la logique de QUERY : pas de recalcul KPI.
vi.mock("@/services/kpiHistoryEngine", () => ({
  applyHistoricalKpiCorrections: (analyses: unknown[]) => analyses,
}));

vi.mock("firebase/firestore", () => {
  class Timestamp {
    constructor(public _d: Date) {}
    toDate() {
      return this._d;
    }
    static now() {
      return new Timestamp(new Date());
    }
  }
  return {
    Timestamp,
    collection: (_db: unknown, name: string) => ({ __name: name }),
    where: (field: string, op: string, value: unknown): Constraint => ({
      __c: true,
      field,
      op,
      value,
    }),
    query: (ref: { __name: string }, ...constraints: Constraint[]) => ({
      __name: ref.__name,
      constraints,
    }),
    getDocs: async (q: { __name: string; constraints: Constraint[] }) => {
      const docs: Array<{ id: string; data: () => Doc }> = [];
      for (const [id, data] of analysesStore.entries()) {
        const ok = q.constraints.every((c) =>
          c.op === "==" ? data[c.field] === c.value : true,
        );
        if (ok) docs.push({ id, data: () => data });
      }
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
    // Imports présents au chargement du module (non utilisés ici).
    addDoc: vi.fn(),
    doc: vi.fn(),
    deleteDoc: vi.fn(),
    getDoc: vi.fn(),
    serverTimestamp: vi.fn(),
    updateDoc: vi.fn(),
  };
});

import { listUserAnalyses } from "@/services/analysisStore";

function seedAnalysis(id: string, data: Doc) {
  analysesStore.set(id, { folderName: "Dossier principal", fiscalYear: 2024, ...data });
}

describe("listUserAnalyses — D3 : continuité par companyId (Option A)", () => {
  beforeEach(() => {
    analysesStore.clear();
    // Même dossier co-X : une analyse créée par le cabinet, une par le dirigeant.
    seedAnalysis("a-cabinet", { userId: "cabinet-uid", companyId: "co-X" });
    seedAnalysis("a-dirigeant", { userId: "dirigeant-uid", companyId: "co-X" });
    // Dossier d'une autre entreprise.
    seedAnalysis("a-autre", { userId: "autre-uid", companyId: "co-Y" });
  });

  it("D3.3a (ROUGE) — sur co-X, le cabinet voit AUSSI l'analyse créée par le dirigeant", async () => {
    const res = await listUserAnalyses("cabinet-uid", undefined, "co-X");
    const ids = res.map((a) => a.id).sort();
    expect(ids).toEqual(["a-cabinet", "a-dirigeant"]);
  });

  it("D3.3a (ROUGE) — symétrie : sur co-X, le dirigeant voit AUSSI l'analyse créée par le cabinet", async () => {
    const res = await listUserAnalyses("dirigeant-uid", undefined, "co-X");
    const ids = res.map((a) => a.id).sort();
    expect(ids).toEqual(["a-cabinet", "a-dirigeant"]);
  });

  it("D3.3b (garde) — isolation : la lecture de co-X ne retourne jamais une analyse de co-Y", async () => {
    const res = await listUserAnalyses("cabinet-uid", undefined, "co-X");
    expect(res.every((a) => a.companyId === "co-X")).toBe(true);
    expect(res.find((a) => a.id === "a-autre")).toBeUndefined();
  });
});
