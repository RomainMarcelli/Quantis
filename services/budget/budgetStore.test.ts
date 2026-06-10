// File: services/budget/budgetStore.test.ts
// Tests sur la PARTIE PURE du store (`budgetDocId`) — l'ID déterministe
// est l'invariant de cloisonnement multi-tenant. Le reste (Firestore CRUD)
// dépend du SDK Firebase et n'est pas testable en env node sans mock lourd.
import { describe, expect, it } from "vitest";
import { budgetDocId } from "./budgetDocId";

describe("budgetDocId — invariant de cloisonnement (companyId, fiscalYear)", () => {
  it("produit un ID déterministe `{companyId}_{fiscalYear}`", () => {
    expect(budgetDocId("acme", 2026)).toBe("acme_2026");
    expect(budgetDocId("acme", 2027)).toBe("acme_2027");
    expect(budgetDocId("beta", 2026)).toBe("beta_2026");
  });

  it("deux entreprises différentes pour la même année → IDs différents (cloisonnement)", () => {
    const a = budgetDocId("acme", 2026);
    const b = budgetDocId("beta", 2026);
    expect(a).not.toBe(b);
  });

  it("rejette companyId vide (anti-fuite multi-tenant)", () => {
    expect(() => budgetDocId("", 2026)).toThrow(/companyId required/);
  });

  it("rejette fiscalYear non entier (évite '2026.5' → 'acme_2026.5')", () => {
    expect(() => budgetDocId("acme", 2026.5)).toThrow(/fiscalYear must be integer/);
    expect(() => budgetDocId("acme", Number.NaN)).toThrow(/fiscalYear must be integer/);
  });
});
