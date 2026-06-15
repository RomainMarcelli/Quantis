// File: app/api/cabinet/companies/[companyId]/route.test.ts
// Vérifie le DELETE (retrait du portefeuille) : le dossier est SUSPENDU (= bloqué
// + masqué du portefeuille), et le flag `hasData` indique s'il y a des analyses
// (l'UI saute alors l'étape « conserver / supprimer les données ? »).

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

let analysesEmpty = true;
const suspendCompany = vi.fn(async () => {});
// getCompany renvoie un dossier SANS vrai dirigeant (ownerUserId null) → pas de
// mail de suspension (on teste juste suspension + hasData).
const getCompany = vi.fn(async () => ({ ownerUserId: null, name: "ACME", firmId: "firm-1" }));
const sendSuspensionEmail = vi.fn(async () => ({ sent: true }));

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
vi.mock("@/services/auth/requireCompanyAccess", () => ({
  CompanyAccessError: class extends Error {
    status: 403 | 404;
    constructor(m: string, s: 403 | 404 = 403) {
      super(m);
      this.status = s;
    }
  },
  requireCompanyAccess: vi.fn(async () => ({ company: { id: "co-1", firmId: "firm-1" } })),
}));
vi.mock("@/services/companies/companyStore", () => ({
  suspendCompany: (...args: unknown[]) => suspendCompany(...(args as [])),
  getCompany: () => getCompany(),
  updateCompany: vi.fn(async () => {}),
}));
vi.mock("@/services/companies/firmStore", () => ({
  getFirm: vi.fn(async () => ({ name: "Cabinet" })),
}));
vi.mock("@/lib/server/companyAccessEmailService", () => ({
  sendSuspensionEmail: (...args: unknown[]) => sendSuspensionEmail(...(args as [])),
}));
vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminFirestore: () => ({
    collection: () => ({
      where: () => ({ limit: () => ({ get: async () => ({ empty: analysesEmpty }) }) }),
      doc: () => ({ get: async () => ({ data: () => ({}) }) }),
    }),
  }),
  getFirebaseAdminAuth: () => ({ getUser: async () => ({ email: null }) }),
}));

import { DELETE } from "@/app/api/cabinet/companies/[companyId]/route";

function makeReq(): NextRequest {
  return new NextRequest("http://localhost/api/cabinet/companies/co-1", {
    method: "DELETE",
    headers: { authorization: "Bearer x" },
  });
}
const ctx = { params: Promise.resolve({ companyId: "co-1" }) };

describe("DELETE /api/cabinet/companies/[companyId] — retrait = suspension + hasData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    analysesEmpty = true;
  });

  it("suspend le dossier et renvoie hasData=false si aucune analyse", async () => {
    analysesEmpty = true;
    const res = await DELETE(makeReq(), ctx);
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { success?: boolean; hasData?: boolean };
    expect(payload.success).toBe(true);
    expect(payload.hasData).toBe(false);
    expect(suspendCompany).toHaveBeenCalledWith("co-1", "cabinet-uid");
  });

  it("renvoie hasData=true si au moins une analyse existe", async () => {
    analysesEmpty = false;
    const res = await DELETE(makeReq(), ctx);
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { hasData?: boolean };
    expect(payload.hasData).toBe(true);
  });
});
