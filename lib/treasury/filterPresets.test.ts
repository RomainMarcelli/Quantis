import { describe, expect, it } from "vitest";
import { applyTreasuryFilter, EMPTY_FILTER, isEmptyFilter } from "./filterPresets";
import type { BankTransaction } from "@/types/banking";

const tx = (over: Partial<BankTransaction> = {}): BankTransaction => ({
  id: over.id ?? `tx-${Math.random()}`,
  bridgeTransactionId: over.bridgeTransactionId ?? 0,
  accountId: over.accountId ?? "acc-1",
  amount: over.amount ?? -50,
  date: over.date ?? "2026-05-01",
  description: over.description ?? "Achat Carrefour",
  operationType: over.operationType ?? "card",
  categoryId: over.categoryId ?? 100,
  isFuture: over.isFuture ?? false,
});

describe("applyTreasuryFilter", () => {
  const data = [
    tx({ id: "1", amount: -120, description: "URSSAF cotisation", categoryId: 200 }),
    tx({ id: "2", amount: 3000, description: "Virement salaire", categoryId: 300, accountId: "acc-2" }),
    tx({ id: "3", amount: -45, description: "Café gare", categoryId: 100 }),
    tx({ id: "4", amount: -800, description: "Loyer mai", categoryId: 400 }),
  ];

  it("EMPTY_FILTER laisse tout passer", () => {
    expect(applyTreasuryFilter(data, EMPTY_FILTER)).toHaveLength(4);
    expect(isEmptyFilter(EMPTY_FILTER)).toBe(true);
  });

  it("filtre par direction = in", () => {
    expect(applyTreasuryFilter(data, { ...EMPTY_FILTER, direction: "in" })).toHaveLength(1);
  });

  it("filtre par compte (multi)", () => {
    const res = applyTreasuryFilter(data, { ...EMPTY_FILTER, accountIds: ["acc-2"] });
    expect(res.map((t) => t.id)).toEqual(["2"]);
  });

  it("filtre par catégorie (multi)", () => {
    const res = applyTreasuryFilter(data, { ...EMPTY_FILTER, categoryIds: [200, 400] });
    expect(res.map((t) => t.id).sort()).toEqual(["1", "4"]);
  });

  it("recherche libellé case-insensitive", () => {
    const res = applyTreasuryFilter(data, { ...EMPTY_FILTER, search: "urssaf" });
    expect(res.map((t) => t.id)).toEqual(["1"]);
  });

  it("plage de montants (en valeur absolue)", () => {
    const res = applyTreasuryFilter(data, {
      ...EMPTY_FILTER,
      amountMin: 100,
      amountMax: 1000,
    });
    // 120, 800 (et 3000 hors max)
    expect(res.map((t) => t.id).sort()).toEqual(["1", "4"]);
  });

  it("combinaison sens=out + recherche + montant min", () => {
    const res = applyTreasuryFilter(data, {
      ...EMPTY_FILTER,
      direction: "out",
      search: "loyer",
      amountMin: 500,
    });
    expect(res.map((t) => t.id)).toEqual(["4"]);
  });
});
