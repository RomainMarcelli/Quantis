// Tests du token store d'action d'auth (niveau 2). Couvre la sécurité :
// usage unique strict (pas de double consommation), expiration, type attendu,
// token inexistant. Fake Firestore Admin minimal avec runTransaction.
import { beforeEach, describe, expect, it, vi } from "vitest";

// ─── Fake Firestore Admin (store en mémoire + runTransaction) ──────────────
const store = new Map<string, Record<string, unknown>>();

vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminFirestore: () => ({
    collection: (_name: string) => ({
      doc: (id: string) => ({
        id,
        async set(payload: Record<string, unknown>) {
          store.set(id, payload);
        },
      }),
    }),
    async runTransaction<T>(fn: (tx: {
      get: (ref: { id: string }) => Promise<{ exists: boolean; data: () => Record<string, unknown> | undefined }>;
      update: (ref: { id: string }, patch: Record<string, unknown>) => void;
    }) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: { id: string }) {
          const data = store.get(ref.id);
          return data
            ? { exists: true, data: () => data }
            : { exists: false, data: () => undefined };
        },
        update(ref: { id: string }, patch: Record<string, unknown>) {
          store.set(ref.id, { ...(store.get(ref.id) ?? {}), ...patch });
        },
      };
      return fn(tx);
    },
  }),
}));

// Timestamp minimal : instances avec toMillis(), fabriques now()/fromMillis().
vi.mock("firebase-admin/firestore", () => {
  class Timestamp {
    constructor(public ms: number) {}
    toMillis() {
      return this.ms;
    }
    static now() {
      return new Timestamp(Date.now());
    }
    static fromMillis(ms: number) {
      return new Timestamp(ms);
    }
  }
  return { Timestamp };
});

import {
  createAuthActionToken,
  consumeAuthActionToken,
} from "@/lib/server/authActionTokens";

function seedToken(
  token: string,
  over: Partial<{ type: string; userId: string; email: string; expiresMs: number; usedAt: unknown }> = {}
) {
  store.set(token, {
    token,
    type: over.type ?? "verify_email",
    userId: over.userId ?? "uid-1",
    email: over.email ?? "user@acme.fr",
    expiresAt: { toMillis: () => over.expiresMs ?? Date.now() + 60_000 },
    usedAt: over.usedAt ?? null,
  });
}

describe("authActionTokens — consume (usage unique, expiration, type)", () => {
  beforeEach(() => store.clear());

  it("create puis consume → ok + userId/email", async () => {
    const token = await createAuthActionToken({ type: "verify_email", userId: "uid-9", email: "A@B.fr" });
    const res = await consumeAuthActionToken({ token, expectedType: "verify_email" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.userId).toBe("uid-9");
      expect(res.email).toBe("a@b.fr"); // normalisé lower-case à la création
    }
  });

  it("token valide → ok", async () => {
    seedToken("tok-valid");
    const res = await consumeAuthActionToken({ token: "tok-valid", expectedType: "verify_email" });
    expect(res.ok).toBe(true);
  });

  it("token expiré → ok=false reason=expired", async () => {
    seedToken("tok-exp", { expiresMs: Date.now() - 1000 });
    const res = await consumeAuthActionToken({ token: "tok-exp", expectedType: "verify_email" });
    expect(res).toEqual({ ok: false, reason: "expired" });
  });

  it("token déjà utilisé → ok=false reason=used (pas de double consommation)", async () => {
    seedToken("tok-once");
    const first = await consumeAuthActionToken({ token: "tok-once", expectedType: "verify_email" });
    expect(first.ok).toBe(true);
    const second = await consumeAuthActionToken({ token: "tok-once", expectedType: "verify_email" });
    expect(second).toEqual({ ok: false, reason: "used" });
  });

  it("mauvais type (verify consommé comme reset) → ok=false reason=wrong_type", async () => {
    seedToken("tok-type", { type: "verify_email" });
    const res = await consumeAuthActionToken({ token: "tok-type", expectedType: "reset_password" });
    expect(res).toEqual({ ok: false, reason: "wrong_type" });
  });

  it("token inexistant → ok=false reason=not_found", async () => {
    const res = await consumeAuthActionToken({ token: "nope", expectedType: "verify_email" });
    expect(res).toEqual({ ok: false, reason: "not_found" });
  });
});
