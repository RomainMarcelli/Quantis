// File: app/api/analyses/route.auth.test.ts
// Phase 2 (hardening multi-tenant) — TESTS ROUGES.
// D1 : POST /api/analyses doit exiger une authentification serveur
//      (requireAuthenticatedUser). Le userId vient du token, JAMAIS du body.
// D3.2 : le companyId fourni doit être transmis au pipeline (scope dossier).
//
// État actuel : la route lit userId depuis le formData sans aucune auth et
// n'a aucune notion de companyId → ces tests sont attendus ROUGES jusqu'à la
// correction Phase 3.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  runAnalysisPipelineMock,
  enforceRouteRateLimitMock,
  safeLogSecurityEventFromRequestMock,
} = vi.hoisted(() => ({
  runAnalysisPipelineMock: vi.fn(),
  enforceRouteRateLimitMock: vi.fn(),
  safeLogSecurityEventFromRequestMock: vi.fn(),
}));

vi.mock("@/services/analysisPipeline", () => ({
  runAnalysisPipeline: runAnalysisPipelineMock,
}));
vi.mock("@/lib/server/rateLimit", () => ({
  enforceRouteRateLimit: enforceRouteRateLimitMock,
}));
vi.mock("@/lib/server/securityAudit", () => ({
  safeLogSecurityEventFromRequest: safeLogSecurityEventFromRequestMock,
}));

// Auth serveur (mockée) — la route DEVRA l'appeler après la correction D1.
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

// Contrôle d'accès Company (mocké) — la route DEVRA valider le companyId (D3).
vi.mock("@/services/auth/requireCompanyAccess", () => ({
  CompanyAccessError: class extends Error {
    status: 403 | 404;
    constructor(m: string, status: 403 | 404 = 403) {
      super(m);
      this.status = status;
    }
  },
  requireCompanyAccess: vi.fn(),
}));

import { POST } from "@/app/api/analyses/route";
import { requireAuthenticatedUser, AuthenticationError } from "@/lib/server/requireAuth";
import { requireCompanyAccess } from "@/services/auth/requireCompanyAccess";

function fileFormData(opts: { userId?: string; companyId?: string }): FormData {
  const fd = new FormData();
  if (opts.userId !== undefined) fd.append("userId", opts.userId);
  if (opts.companyId !== undefined) fd.append("companyId", opts.companyId);
  fd.append("files", new File(["a,b\n1,2"], "data.csv", { type: "text/csv" }));
  return fd;
}

function makeRequest(fd: FormData, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost:3000/api/analyses", {
    method: "POST",
    headers,
    body: fd,
  });
}

describe("POST /api/analyses — D1 : auth serveur obligatoire", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enforceRouteRateLimitMock.mockReturnValue(null);
    safeLogSecurityEventFromRequestMock.mockResolvedValue(undefined);
    runAnalysisPipelineMock.mockResolvedValue({
      folderName: "Dossier principal",
      createdAt: "2026-05-23T10:00:00.000Z",
    });
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue("user-A");
    (requireCompanyAccess as ReturnType<typeof vi.fn>).mockResolvedValue({
      company: { id: "co-1", ownerUserId: "user-A", firmId: "firm-1" },
    });
  });

  it("D1.1 (ROUGE) — sans Authorization, renvoie 401", async () => {
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new AuthenticationError("Token absent", 401),
    );
    // Pas de userId dans le formData non plus : seul un token aurait pu autoriser.
    const res = await POST(makeRequest(fileFormData({})));
    expect(res.status).toBe(401);
    expect(runAnalysisPipelineMock).not.toHaveBeenCalled();
  });

  it("D1.2 (ROUGE) — le userId vient du token, jamais du body", async () => {
    // Token = user-A, mais le body tente d'usurper user-B.
    const res = await POST(
      makeRequest(fileFormData({ userId: "user-B", companyId: "co-1" }), {
        authorization: "Bearer fake-token-user-A",
      }),
    );
    expect(res.status).toBe(200);
    expect(runAnalysisPipelineMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-A" }),
    );
  });

  it("D3.2 (ROUGE) — le companyId fourni est transmis au pipeline", async () => {
    const res = await POST(
      makeRequest(fileFormData({ userId: "user-A", companyId: "co-1" }), {
        authorization: "Bearer fake-token-user-A",
      }),
    );
    expect(res.status).toBe(200);
    expect(runAnalysisPipelineMock).toHaveBeenCalledWith(
      expect.objectContaining({ companyId: "co-1" }),
    );
  });
});
