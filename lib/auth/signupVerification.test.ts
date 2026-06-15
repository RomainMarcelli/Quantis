// lib/auth/signupVerification.test.ts
// Vérifie le pont signup → /login. Cœur du fix « bannière qui disparaît » :
// peekPendingVerification() LIT SANS EFFACER (survit aux remontages), alors que
// consume/clear effacent explicitement.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPendingVerification,
  consumePendingVerification,
  markPendingVerification,
  peekPendingVerification,
} from "@/lib/auth/signupVerification";

function makeSessionStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
}

beforeEach(() => {
  // Env de test = node sans jsdom → on stube un window minimal avec sessionStorage.
  vi.stubGlobal("window", { sessionStorage: makeSessionStorage() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("signupVerification", () => {
  it("mark puis peek retourne l'email SANS l'effacer (stable au remontage)", () => {
    markPendingVerification("user@cabinet.fr");
    expect(peekPendingVerification()).toBe("user@cabinet.fr");
    // Une 2e (et 3e) lecture renvoie toujours l'email — c'est ce qui évite que
    // la bannière clignote puis disparaisse.
    expect(peekPendingVerification()).toBe("user@cabinet.fr");
    expect(peekPendingVerification()).toBe("user@cabinet.fr");
  });

  it("clearPendingVerification efface l'email en attente", () => {
    markPendingVerification("user@cabinet.fr");
    clearPendingVerification();
    expect(peekPendingVerification()).toBeNull();
  });

  it("consumePendingVerification retourne l'email puis l'efface (one-shot)", () => {
    markPendingVerification("user@cabinet.fr");
    expect(consumePendingVerification()).toBe("user@cabinet.fr");
    expect(consumePendingVerification()).toBeNull();
    expect(peekPendingVerification()).toBeNull();
  });

  it("peek/consume retournent null quand rien n'est en attente", () => {
    expect(peekPendingVerification()).toBeNull();
    expect(consumePendingVerification()).toBeNull();
  });
});
