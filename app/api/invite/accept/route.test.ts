// File: app/api/invite/accept/route.test.ts
// Phase 2 (hardening multi-tenant) — TESTS ROUGES + gardes.
// D4 : l'acceptation d'invitation doit vérifier
//   (1) users/{uid}.email === invite.email
//   (2) company.firmId === invite.firmId
// avant tout transfert de propriété. Échec d'une vérif → refus, sans
// réassigner companies/{id}.ownerUserId.
//
// État actuel : la route ne lit ni l'email du user ni la Company → ces deux
// vérifs sont absentes → D4.1 et D4.2 sont attendus ROUGES.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ─── Fake Firestore Admin (set/get/update sur collections) ───────────────
type Doc = Record<string, unknown>;
const store: Record<string, Map<string, Doc>> = {
  invitations: new Map(),
  users: new Map(),
  companies: new Map(),
};

function fakeDb() {
  return {
    collection(name: string) {
      if (!store[name]) store[name] = new Map();
      return {
        doc(id: string) {
          return {
            id,
            async get() {
              const data = store[name].get(id);
              return data
                ? { exists: true, id, data: () => data }
                : { exists: false, id, data: () => undefined };
            },
            async set(payload: Doc, options?: { merge?: boolean }) {
              const current = options?.merge ? store[name].get(id) ?? {} : {};
              store[name].set(id, { ...current, ...payload });
            },
            async update(patch: Doc) {
              const current = store[name].get(id) ?? {};
              store[name].set(id, { ...current, ...patch });
            },
          };
        },
      };
    },
  };
}

vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminFirestore: () => fakeDb(),
  // Email autoritaire = Firebase Auth (le token), pas le doc Firestore. Le test
  // dérive l'email du compte depuis store.users (seedé par seedScenario).
  getFirebaseAdminAuth: () => ({
    async getUser(uid: string) {
      const email = store.users.get(uid)?.email;
      if (email === undefined) throw new Error("auth/user-not-found");
      return { email };
    },
  }),
}));

vi.mock("@/lib/server/requireAuth", () => ({
  AuthenticationError: class extends Error {
    status: 401 | 403;
    constructor(m: string, status: 401 | 403 = 401) {
      super(m);
      this.status = status;
    }
  },
  requireAuthenticatedUser: vi.fn(),
}));

vi.mock("firebase-admin/firestore", () => {
  class Timestamp {
    constructor(public _date: Date) {}
    toDate() {
      return this._date;
    }
    static now() {
      return new Timestamp(new Date("2026-05-23T10:00:00.000Z"));
    }
    static fromDate(d: Date) {
      return new Timestamp(d);
    }
  }
  return { Timestamp };
});

import { POST } from "@/app/api/invite/accept/route";
import { requireAuthenticatedUser } from "@/lib/server/requireAuth";

const SIGNUP_UID = "dirigeant-uid";
const CABINET_UID = "cabinet-uid";

function reset() {
  store.invitations.clear();
  store.users.clear();
  store.companies.clear();
}

function seedScenario(over: {
  inviteEmail?: string;
  signupEmail?: string;
  inviteFirmId?: string;
  companyFirmId?: string;
  inviteStatus?: string;
  expired?: boolean;
} = {}) {
  const inviteEmail = over.inviteEmail ?? "invited@acme.fr";
  const signupEmail = over.signupEmail ?? inviteEmail;
  const inviteFirmId = over.inviteFirmId ?? "firm-1";
  const companyFirmId = over.companyFirmId ?? inviteFirmId;
  const future = new Date("2026-06-01T00:00:00.000Z");
  const past = new Date("2026-01-01T00:00:00.000Z");

  store.invitations.set("tok-1", {
    token: "tok-1",
    companyId: "co-X",
    companyName: "ACME",
    firmId: inviteFirmId,
    invitedBy: CABINET_UID,
    email: inviteEmail,
    status: over.inviteStatus ?? "pending",
    expiresAt: { toDate: () => (over.expired ? past : future) },
  });
  store.users.set(SIGNUP_UID, { email: signupEmail });
  store.companies.set("co-X", {
    ownerUserId: CABINET_UID,
    firmId: companyFirmId,
    name: "ACME",
  });
}

function makeRequest(token = "tok-1"): NextRequest {
  return new NextRequest("http://localhost:3000/api/invite/accept", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer x" },
    body: JSON.stringify({ token }),
  });
}

describe("POST /api/invite/accept — D4 : vérifs email + firmId avant transfert", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reset();
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue(SIGNUP_UID);
  });

  it("D4.3 (garde) — nominal : email + firmId concordent → 200, propriété transférée, invitation acceptée", async () => {
    seedScenario();
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(store.companies.get("co-X")?.ownerUserId).toBe(SIGNUP_UID);
    expect(store.invitations.get("tok-1")?.status).toBe("accepted");
    expect(store.users.get(SIGNUP_UID)?.accountType).toBe("company_owner");
  });

  it("D4.1 (ROUGE) — email du signup ≠ email de l'invitation → refus, AUCUN transfert", async () => {
    seedScenario({ inviteEmail: "invited@acme.fr", signupEmail: "intrus@evil.fr" });
    const res = await POST(makeRequest());
    expect(res.status).toBeGreaterThanOrEqual(400);
    // La propriété ne doit PAS avoir été transférée.
    expect(store.companies.get("co-X")?.ownerUserId).toBe(CABINET_UID);
    expect(store.invitations.get("tok-1")?.status).toBe("pending");
  });

  it("D4.2 (ROUGE) — company.firmId ≠ invite.firmId → refus, AUCUN transfert", async () => {
    seedScenario({ inviteFirmId: "firm-1", companyFirmId: "firm-AUTRE" });
    const res = await POST(makeRequest());
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(store.companies.get("co-X")?.ownerUserId).toBe(CABINET_UID);
  });

  it("D4.4 (garde) — token déjà accepté → 409", async () => {
    seedScenario({ inviteStatus: "accepted" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(409);
  });

  it("D4.4 (garde) — token expiré → 410", async () => {
    seedScenario({ expired: true });
    const res = await POST(makeRequest());
    expect(res.status).toBe(410);
  });
});
