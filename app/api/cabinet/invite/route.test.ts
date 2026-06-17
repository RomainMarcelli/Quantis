// File: app/api/cabinet/invite/route.test.ts
// Vérifie le blocage du doublon d'email à l'invitation (Tâche 2) :
//   - email déjà associé à un compte Firebase Auth → 409, AUCUNE invitation
//     créée, AUCUN email envoyé ;
//   - email inconnu (auth/user-not-found) → flux normal (token + email) ;
//   - erreur inattendue de la vérification → 502 (on n'envoie pas à l'aveugle).

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ── État configurable des mocks (réinitialisé par beforeEach) ──
let getUserByEmailImpl: (email: string) => Promise<unknown> = async () => {
  const e = new Error("no user") as Error & { code?: string };
  e.code = "auth/user-not-found";
  throw e;
};
// getUser(uid) — pour la vérification d'existence du dirigeant (owner check).
let getUserImpl: (uid: string) => Promise<unknown> = async (uid) => ({ uid });
// ownerUserId courant du doc companies/{id} (null = pas de dirigeant).
let companyOwnerUserId: string | null = null;
// memberUserIds du cabinet (le cabinet est "cabinet-uid").
let firmMemberIds: string[] = ["cabinet-uid"];
// Entreprises possédées par le compte trouvé via getUserByEmail (pour le cas
// "compte entreprise désactivé" : companies where ownerUserId == existingUid).
let ownedCompanies: Array<{ id: string; status: string }> = [];

const setInvitation = vi.fn();
const deletedUsers: string[] = [];
const deletedCompanies: string[] = [];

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

vi.mock("@/lib/server/firebaseAdmin", () => {
  const makeDocRef = (name: string, id?: string) => ({
    id: id ?? `${name}-auto`,
    __collection: name,
    get: async () => ({
      exists: true,
      data: () => {
        if (name === "users") return { accountType: "firm_member", firmId: "firm-1" };
        if (name === "companies") {
          return companyOwnerUserId
            ? { ownerUserId: companyOwnerUserId, name: "ACME", firmId: "firm-1" }
            : { name: "ACME", firmId: "firm-1" };
        }
        return {};
      },
    }),
    set: async (data: Record<string, unknown>) => {
      if (name === "invitations") setInvitation(data);
    },
    delete: async () => {
      if (name === "users") deletedUsers.push(id ?? "");
      if (name === "companies") deletedCompanies.push(id ?? "");
    },
  });
  return {
    getFirebaseAdminAuth: () => ({
      getUserByEmail: (email: string) => getUserByEmailImpl(email),
      getUser: (uid: string) => getUserImpl(uid),
      deleteUser: async (uid: string) => {
        deletedUsers.push(uid);
      },
    }),
    getFirebaseAdminFirestore: () => ({
      collection: (name: string) => ({
        doc: (id?: string) => makeDocRef(name, id),
        // where().get() → invitations (rate-limit durable + supersede) : vide.
        // companies (ownerUserId == existingUid) : entreprises possédées (mock).
        where: () => ({
          get: async () => ({
            docs:
              name === "companies"
                ? ownedCompanies.map((c) => ({ id: c.id, data: () => ({ status: c.status }) }))
                : [],
          }),
        }),
      }),
      batch: () => ({
        set: (ref: { __collection?: string }, data: Record<string, unknown>) => {
          if (ref?.__collection === "invitations") setInvitation(data);
        },
        update: () => {},
        commit: async () => {},
      }),
    }),
  };
});

vi.mock("@/services/companies/companyStore", () => ({
  getCompany: vi.fn(async () => ({ name: "ACME", firmId: "firm-1" })),
}));
vi.mock("@/services/companies/firmStore", () => ({
  getFirm: vi.fn(async () => ({ name: "Cabinet X", memberUserIds: firmMemberIds })),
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
    // défaut : email inconnu, pas de dirigeant sur la company, cabinet = "cabinet-uid"
    getUserByEmailImpl = async () => {
      const e = new Error("no user") as Error & { code?: string };
      e.code = "auth/user-not-found";
      throw e;
    };
    getUserImpl = async (uid: string) => ({ uid });
    companyOwnerUserId = null;
    firmMemberIds = ["cabinet-uid"];
    ownedCompanies = [];
    deletedUsers.length = 0;
    deletedCompanies.length = 0;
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

  it("owner = cabinet (firm_member) → invitation créée, PAS de 409", async () => {
    // Régression : un dossier créé par le cabinet porte ownerUserId = uid du
    // cabinet. Ce n'est pas un dirigeant → l'invitation doit aboutir.
    companyOwnerUserId = "cabinet-uid";
    firmMemberIds = ["cabinet-uid"];
    const res = await POST(makeRequest({ companyId: "c1", email: "nouveau@mail.com" }));
    expect(res.status).toBe(200);
    expect(setInvitation).toHaveBeenCalledTimes(1);
  });

  it("owner = VRAI dirigeant actif (hors cabinet) → 409 already_active_owner", async () => {
    companyOwnerUserId = "dirigeant-uid"; // pas membre du cabinet
    firmMemberIds = ["cabinet-uid"];
    getUserImpl = async (uid: string) => ({ uid }); // le dirigeant existe
    const res = await POST(makeRequest({ companyId: "c1", email: "nouveau@mail.com" }));
    expect(res.status).toBe(409);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toBe("already_active_owner");
    expect(setInvitation).not.toHaveBeenCalled();
  });

  it("email d'une entreprise DÉSACTIVÉE (company closed) → 409 email_closed_account (warning), rien supprimé", async () => {
    getUserByEmailImpl = async () => ({ uid: "old-dirigeant" });
    ownedCompanies = [{ id: "old-co", status: "closed" }]; // dormante, aucune vivante
    const res = await POST(makeRequest({ companyId: "c1", email: "dormant@mail.com" }));
    expect(res.status).toBe(409);
    const payload = (await res.json()) as { error?: string; reusable?: boolean };
    expect(payload.error).toBe("email_closed_account");
    expect(payload.reusable).toBe(true);
    // Avertissement seul : aucune suppression tant que non confirmé.
    expect(deletedUsers).toHaveLength(0);
    expect(deletedCompanies).toHaveLength(0);
    expect(setInvitation).not.toHaveBeenCalled();
  });

  it("entreprise désactivée + allowClosedReuse=true → libère l'email puis crée l'invitation", async () => {
    getUserByEmailImpl = async () => ({ uid: "old-dirigeant" });
    ownedCompanies = [{ id: "old-co", status: "closed" }];
    const res = await POST(
      makeRequest({ companyId: "c1", email: "dormant@mail.com", allowClosedReuse: true })
    );
    expect(res.status).toBe(200);
    // Ancien compte Auth + doc users + company fermée orpheline supprimés.
    expect(deletedUsers).toContain("old-dirigeant");
    expect(deletedCompanies).toContain("old-co");
    expect(setInvitation).toHaveBeenCalledTimes(1);
    expect(sendInvitationEmail).toHaveBeenCalledTimes(1);
  });

  it("email d'un compte avec une entreprise VIVANTE → reste bloqué (email_already_exists)", async () => {
    getUserByEmailImpl = async () => ({ uid: "actif-dirigeant" });
    ownedCompanies = [
      { id: "live-co", status: "active" },
      { id: "old-co", status: "closed" },
    ];
    const res = await POST(makeRequest({ companyId: "c1", email: "actif@mail.com" }));
    expect(res.status).toBe(409);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toBe("email_already_exists");
    expect(deletedUsers).toHaveLength(0);
  });
});
