import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { consumeAccountDeleted, markAccountDeleted } from "@/lib/account/accountDeletedSignal";

const globalRecord = globalThis as unknown as Record<string, unknown>;

describe("accountDeletedSignal (avec sessionStorage)", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    globalRecord.window = {
      sessionStorage: {
        getItem: (k: string) => (store.has(k) ? (store.get(k) as string) : null),
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };
  });

  afterEach(() => {
    delete globalRecord.window;
  });

  it("pose puis consomme le signal une seule fois (one-shot)", () => {
    markAccountDeleted();
    expect(consumeAccountDeleted()).toBe(true);
    // Consommé → un refresh (2e lecture) ne réaffiche pas le message.
    expect(consumeAccountDeleted()).toBe(false);
  });

  it("retourne false quand aucun signal n'a été posé", () => {
    expect(consumeAccountDeleted()).toBe(false);
  });
});

describe("accountDeletedSignal (SSR / pas de window)", () => {
  it("ne lève pas et retourne false sans window", () => {
    expect(() => markAccountDeleted()).not.toThrow();
    expect(consumeAccountDeleted()).toBe(false);
  });
});
