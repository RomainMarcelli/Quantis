// File: app/api/cabinet/invite/route.test.ts
// Vérifie le blocage du doublon d'email à l'invitation (Tâche 2) :
//   - email déjà associé à un compte Firebase Auth → 409, AUCUNE invitation
//     créée, AUCUN email envoyé ;
//   - email inconnu (auth/user-not-found) → flux normal (token + email) ;
//   - erreur inattendue de la vérification → 502 (on n'envoie pas à l'aveugle).

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Comportement configurable de getUserByEmail (Admin Auth).
let getUserByEmailImpl: (email: string) => Promise<unknown> = async () => {
  const e = new Error("no user") as Error & { code?: string };
  e.code = "auth/user-not-found";
  throw e;
};

const setInvitation = vi.fn();

vi.mock("@/lib/server/requireAuth", () => ({
  AuthenticationError: class extends Error {
    status: 401 | 403;
    constructor(m: string, s: 401 | 403 = 401) {
      super(m);
      this.status = s;
    }
  },
  requireAuthenticatedUser: vi.fn(async () => "cabinet-uid"),
}));

vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminAuth: () => ({
    getUserByEmail: (email: string) => getUserByEmailImpl(email),
  }),
  getFirebaseAdminFirestore: () => ({
    collection: (name: string) => ({
      doc: (id?: string) => ({
        id: id ?? `${name}-auto`,
        get: async () => ({
          exists: true,
          data: () =>
            name === "users" ? { accountType: "firm_member", firmId: "firm-1" } : {},
        }),
        set: async (data: Record<string, unknown>) => {
          if (name === "invitations") setInvitation(data);
        },
      }),
    }),
  }),
}));

vi.mock("@/services/companies/companyStore", () => ({
  getCompany: vi.fn(async () => ({ name: "ACME", firmId: "firm-1" })),
}));
vi.mock("@/services/companies/firmStore", () => ({
  getFirm: vi.fn(async () => ({ name: "Cabinet X" })),
}));
const sendInvitationEmail = vi.fn(async () => ({ sent: true }));
vi.mock("@/lib/server/invitationEmailService", () => ({
  sendInvitationEmail: (...args: unknown[]) => sendInvitationEmail(...(args as [])),
}));
vi.mock("firebase-admin/firestore", () => ({
  Timestamp: {
    fromDate: (d: Date) => ({ toDate: () => d }),
    now: () => ({ _now: true }),
  },
}));

import { POST } from "@/app/api/cabinet/invite/route";

function makeRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/cabinet/invite", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer x" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/cabinet/invite — blocage doublon d'email", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setInvitation.mockClear();
    sendInvitationEmail.mockClear();
    // défaut : email inconnu
    getUserByEmailImpl = async () => {
      const e = new Error("no user") as Error & { code?: string };
      e.code = "auth/user-not-found";
      throw e;
    };
  });

  it("email déjà existant → 409 + message, aucune invitation, aucun email", async () => {
    getUserByEmailImpl = async () => ({ uid: "existing-user" });
    const res = await POST(makeRequest({ companyId: "c1", email: "Existe@Mail.com" }));
    expect(res.status).toBe(409);
    const payload = (await res.json()) as { error?: string; message?: string };
    expect(payload.error).toBe("email_already_exists");
    expect(payload.message).toMatch(/déjà/i);
    expect(setInvitation).not.toHaveBeenCalled();
    expect(sendInvitationEmail).not.toHaveBeenCalled();
  });

  it("email inconnu → flux normal : token + invitation + email envoyé", async () => {
    const res = await POST(makeRequest({ companyId: "c1", email: "nouveau@mail.com" }));
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { token?: string; inviteUrl?: string; emailSent?: boolean };
    expect(payload.token).toBeTruthy();
    expect(payload.inviteUrl).toBeTruthy();
    expect(setInvitation).toHaveBeenCalledTimes(1);
    expect(sendInvitationEmail).toHaveBeenCalledTimes(1);
  });

  it("erreur inattendue de la vérification → 502, pas d'invitation envoyée", async () => {
    getUserByEmailImpl = async () => {
      throw new Error("admin down"); // pas de code auth/user-not-found
    };
    const res = await POST(makeRequest({ companyId: "c1", email: "x@y.com" }));
    expect(res.status).toBe(502);
    expect(setInvitation).not.toHaveBeenCalled();
    expect(sendInvitationEmail).not.toHaveBeenCalled();
  });

  it("email invalide → 400 (validation avant tout)", async () => {
    const res = await POST(makeRequest({ companyId: "c1", email: "pas-un-email" }));
    expect(res.status).toBe(400);
  });
});
