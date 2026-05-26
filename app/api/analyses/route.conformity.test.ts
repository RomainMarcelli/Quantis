// File: app/api/analyses/route.conformity.test.ts
// Vérifie que POST /api/analyses renvoie un 422 structuré (et NON un 500) quand
// le pipeline lève DocumentNotConformError, et qu'une erreur générique → 500.

import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/server/rateLimit", () => ({ enforceRouteRateLimit: () => null }));
vi.mock("@/lib/server/securityAudit", () => ({
  safeLogSecurityEventFromRequest: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/server/requireAuth", () => ({
  requireAuthenticatedUser: vi.fn().mockResolvedValue("user-1"),
  AuthenticationError: class AuthenticationError extends Error {
    status = 401;
  },
}));
vi.mock("@/services/auth/requireCompanyAccess", () => ({
  requireCompanyAccess: vi.fn().mockResolvedValue(undefined),
  CompanyAccessError: class CompanyAccessError extends Error {
    status = 403;
  },
}));
vi.mock("@/services/parsers/fileParser", () => ({
  detectSupportedUploadType: () => "fec",
}));

// On garde le vrai DocumentNotConformError (pour l'instanceof de la route) mais
// on remplace runAnalysisPipeline par un mock pilotable.
vi.mock("@/services/analysisPipeline", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/analysisPipeline")>();
  return { ...actual, runAnalysisPipeline: vi.fn() };
});

import { POST } from "@/app/api/analyses/route";
import { runAnalysisPipeline, DocumentNotConformError } from "@/services/analysisPipeline";

const mockPipeline = vi.mocked(runAnalysisPipeline);

function buildRequest(): Request {
  const fd = new FormData();
  fd.append("folderName", "Dossier test");
  fd.append("source", "upload");
  fd.append("files", new File(["JournalCode|..."], "export.fec.txt", { type: "text/plain" }));
  return new Request("http://localhost/api/analyses", { method: "POST", body: fd });
}

beforeEach(() => {
  mockPipeline.mockReset();
});

describe("POST /api/analyses — document non conforme", () => {
  it("renvoie 422 + payload structuré quand le pipeline throw DocumentNotConformError", async () => {
    mockPipeline.mockRejectedValue(
      new DocumentNotConformError({
        ok: false,
        detectedType: "previsionnel",
        reason: "Ce document semble être un prévisionnel.",
        signals: ["claude:previsionnel(0.9)"],
        confidence: 0.9,
      }),
    );

    const res = await POST(buildRequest() as never);
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe("document_not_conform");
    expect(body.detectedType).toBe("previsionnel");
    expect(body.canForce).toBe(true);
    expect(body.reason).toMatch(/prévisionnel/i);
  });

  it("renvoie 500 (pas 422) sur une erreur générique du pipeline", async () => {
    mockPipeline.mockRejectedValue(new Error("boom"));

    const res = await POST(buildRequest() as never);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).not.toBe("document_not_conform");
  });

  it("renvoie 200 + analysisDraft quand le pipeline réussit", async () => {
    mockPipeline.mockResolvedValue({ kpis: {}, mappedData: {} } as never);

    const res = await POST(buildRequest() as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.analysisDraft).toBeTruthy();
  });
});
