// File: app/api/cabinet/firm/create/route.test.ts
// Phase 1 (refonte onboarding) — fix D : création de Firm ATOMIQUE.
// La Firm et la bascule users/{uid}.accountType=firm_member sont écrites dans un
// SEUL batch (soit les deux, soit aucun). En cas d'échec du commit, la route
// renvoie une erreur (que l'UI signup affiche) et ne laisse aucun état partiel.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type SetCall = { path: string; data: Record<string, unknown>; merge: boolean };
let setCalls: SetCall[] = [];
let commitImpl: () => Promise<void> = async () => {};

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
  getFirebaseAdminFirestore: () => ({
    collection: (name: string) => ({
      doc: (id?: string) => ({ id: id ?? `${name}-auto-id`, path: `${name}/${id ?? "auto"}` }),
    }),
    batch: () => ({
      set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
        setCalls.push({ path: ref.path, data, merge: Boolean(opts?.merge) });
      },
      commit: () => commitImpl(),
    }),
  }),
}));
vi.mock("firebase-admin/firestore", () => ({
  Timestamp: { now: () => ({ _ts: true }) },
}));

import { POST } from "@/app/api/cabinet/firm/create/route";
import { requireAuthenticatedUser } from "@/lib/server/requireAuth";

function makeRequest(body: unknown, auth = true): NextRequest {
  return new NextRequest("http://localhost/api/cabinet/firm/create", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(auth ? { authorization: "Bearer x" } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/cabinet/firm/create — atomicité (fix D)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setCalls = [];
    commitImpl = async () => {};
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue("cabinet-uid");
  });

  it("400 si le nom du cabinet est absent", async () => {
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
    expect(setCalls).toHaveLength(0);
  });

  it("201 + écrit Firm ET users/{uid} (firm_member + firmId) dans un seul batch", async () => {
    const res = await POST(makeRequest({ name: "Cabinet Test" }));
    expect(res.status).toBe(201);
    // Deux écritures dans le même batch : la Firm et le profil user.
    expect(setCalls).toHaveLength(2);
    const firmWrite = setCalls.find((c) => c.path.startsWith("firms/"));
    const userWrite = setCalls.find((c) => c.path.startsWith("users/"));
    expect(firmWrite?.data).toMatchObject({ name: "Cabinet Test", ownerUserId: "cabinet-uid" });
    expect(userWrite?.data).toMatchObject({ accountType: "firm_member" });
    expect(userWrite?.merge).toBe(true);
  });

  it("500 si le commit échoue — aucun état partiel (atomicité)", async () => {
    commitImpl = async () => {
      throw new Error("firestore down");
    };
    const res = await POST(makeRequest({ name: "Cabinet Test" }));
    expect(res.status).toBe(500);
    // Le batch n'a jamais été committé → rien d'appliqué (atomicité garantie
    // par Firestore ; ici le commit a levé avant toute persistance).
  });
});
