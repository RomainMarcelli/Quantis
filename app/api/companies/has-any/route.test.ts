// File: app/api/companies/has-any/route.test.ts
// Role: tests d'intégration GET /api/companies/has-any. Vérifie l'auth et
// le branchement sur listCompaniesForUser.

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
  listCompaniesForUser: vi.fn(),
}));

import { GET } from "@/app/api/companies/has-any/route";
import { requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { listCompaniesForUser } from "@/services/companies/companyStore";

function makeRequest(): NextRequest {
  return new NextRequest("http://localhost/api/companies/has-any", {
    method: "GET",
  });
}

describe("GET /api/companies/has-any", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue("user-1");
  });

  it("retourne 401 si pas authentifié", async () => {
    const { AuthenticationError } = await import("@/lib/server/requireAuth");
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new (AuthenticationError as unknown as { new (m: string): Error })("Token absent")
    );
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("retourne hasCompany=true si au moins 1 Company active", async () => {
    (listCompaniesForUser as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "c1", name: "Acme" },
    ]);
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.hasCompany).toBe(true);
    expect(json.count).toBe(1);
  });

  it("retourne hasCompany=false si aucune Company", async () => {
    (listCompaniesForUser as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.hasCompany).toBe(false);
    expect(json.count).toBe(0);
  });
});
