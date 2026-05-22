// File: app/api/companies/create/route.test.ts
// Role: tests d'intégration POST /api/companies/create (onboarding
// company_owner). Mocke auth + store + firestore Admin.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/server/requireAuth", () => ({
  AuthenticationError: class extends Error {
    status = 401;
    constructor(m: string, status: 401 | 403 = 401) {
      super(m);
      this.status = status;
    }
  },
  requireAuthenticatedUser: vi.fn(),
}));

vi.mock("@/services/companies/companyStore", () => ({
  createCompany: vi.fn(),
  listCompaniesForUser: vi.fn(),
}));

vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminFirestore: vi.fn(),
}));

vi.mock("firebase-admin/firestore", () => ({
  Timestamp: { now: () => ({ toMillis: () => 1_700_000_000_000 }) },
}));

import { POST } from "@/app/api/companies/create/route";
import { requireAuthenticatedUser } from "@/lib/server/requireAuth";
import {
  createCompany,
  listCompaniesForUser,
} from "@/services/companies/companyStore";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";

function makeRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/companies/create", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function mockUserDoc(accountType: string | undefined) {
  (getFirebaseAdminFirestore as ReturnType<typeof vi.fn>).mockReturnValue({
    collection: () => ({
      doc: () => ({
        get: async () => ({
          exists: true,
          data: () => (accountType ? { accountType } : {}),
        }),
      }),
    }),
  });
}

describe("POST /api/companies/create", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue("user-1");
    (listCompaniesForUser as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (createCompany as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "company-new",
      name: "Acme",
      ownerUserId: "user-1",
      source: "manual",
      status: "active",
    });
    mockUserDoc("company_owner");
  });

  it("retourne 401 si pas authentifié", async () => {
    const { AuthenticationError } = await import("@/lib/server/requireAuth");
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new (AuthenticationError as unknown as { new (m: string): Error })("Token absent")
    );
    const res = await POST(makeRequest({ name: "Acme" }));
    expect(res.status).toBe(401);
  });

  it("retourne 400 si name absent", async () => {
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/nom/i);
  });

  it("retourne 400 si name dépasse 120 chars", async () => {
    const res = await POST(makeRequest({ name: "x".repeat(121) }));
    expect(res.status).toBe(400);
  });

  it("retourne 400 si SIREN fourni n'a pas 9 chiffres", async () => {
    const res = await POST(makeRequest({ name: "Acme", siren: "12345" }));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/siren/i);
  });

  it("retourne 403 si l'user est firm_member", async () => {
    mockUserDoc("firm_member");
    const res = await POST(makeRequest({ name: "Acme" }));
    expect(res.status).toBe(403);
  });

  it("crée la Company avec ownerUserId, source manual par défaut, status active", async () => {
    const res = await POST(makeRequest({ name: "Acme" }));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.companyId).toBe("company-new");
    expect(json.alreadyExisted).toBe(false);
    expect(createCompany).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerUserId: "user-1",
        name: "Acme",
        source: "manual",
        status: "active",
      })
    );
  });

  it("idempotence : retourne la Company existante avec alreadyExisted=true", async () => {
    (listCompaniesForUser as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: "company-existing", name: "Already", ownerUserId: "user-1" },
    ]);
    const res = await POST(makeRequest({ name: "Acme" }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.companyId).toBe("company-existing");
    expect(json.alreadyExisted).toBe(true);
    expect(createCompany).not.toHaveBeenCalled();
  });

  it("user sans accountType est traité comme company_owner (fallback)", async () => {
    mockUserDoc(undefined);
    const res = await POST(makeRequest({ name: "Acme" }));
    expect(res.status).toBe(201);
  });

  it("nettoie le SIREN (9 chiffres acceptés)", async () => {
    const res = await POST(makeRequest({ name: "Acme", siren: "123456789" }));
    expect(res.status).toBe(201);
    expect(createCompany).toHaveBeenCalledWith(
      expect.objectContaining({ siren: "123456789" })
    );
  });
});
