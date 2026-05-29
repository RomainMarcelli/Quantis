// File: app/api/analyses/route.dedup.test.ts
// Vérifie la déduplication par hash : 409 sur doublon (AVANT le pipeline),
// 200 sinon (avec fileHash posé), et bypass du check en mode replace=true.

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

// Dédup : on pilote findDuplicateAnalysis ; computeUploadHash reste réel-ish.
const { findDuplicateMock, computeHashMock } = vi.hoisted(() => ({
  findDuplicateMock: vi.fn(),
  computeHashMock: vi.fn(() => "hash-deterministe"),
}));
vi.mock("@/services/analyses/analysisDedupStore", () => ({
  findDuplicateAnalysis: findDuplicateMock,
  computeUploadHash: computeHashMock,
}));

// Pipeline mocké (on garde le vrai DocumentNotConformError au cas où).
vi.mock("@/services/analysisPipeline", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/analysisPipeline")>();
  return { ...actual, runAnalysisPipeline: vi.fn() };
});

import { POST } from "@/app/api/analyses/route";
import { runAnalysisPipeline } from "@/services/analysisPipeline";

const mockPipeline = vi.mocked(runAnalysisPipeline);

function buildRequest(extra: Record<string, string> = {}): Request {
  const fd = new FormData();
  fd.append("folderName", "Dossier test");
  fd.append("source", "upload");
  fd.append("companyId", "company-1");
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  fd.append("files", new File(["JournalCode|..."], "export.fec.txt", { type: "text/plain" }));
  return new Request("http://localhost/api/analyses", { method: "POST", body: fd });
}

beforeEach(() => {
  mockPipeline.mockReset();
  findDuplicateMock.mockReset();
  mockPipeline.mockResolvedValue({ kpis: {}, mappedData: {} } as never);
});

describe("POST /api/analyses — déduplication", () => {
  it("renvoie 409 + infos de l'analyse existante quand le hash existe déjà", async () => {
    findDuplicateMock.mockResolvedValue({
      id: "existing-1",
      name: "Dossier 2024",
      date: "2026-05-01T10:00:00.000Z",
    });

    const res = await POST(buildRequest() as never);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("duplicate_document");
    expect(body.existingAnalysisId).toBe("existing-1");
    expect(body.existingAnalysisName).toBe("Dossier 2024");
    expect(body.existingAnalysisDate).toBe("2026-05-01T10:00:00.000Z");
    expect(body.canReplace).toBe(true);
    // ORDRE : doublon détecté AVANT le pipeline (conformité + KPI non exécutés).
    expect(mockPipeline).not.toHaveBeenCalled();
  });

  it("renvoie 200 + fileHash posé quand ce n'est pas un doublon", async () => {
    findDuplicateMock.mockResolvedValue(null);

    const res = await POST(buildRequest() as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.analysisDraft).toBeTruthy();
    expect(body.analysisDraft.fileHash).toBe("hash-deterministe");
    expect(mockPipeline).toHaveBeenCalledTimes(1);
  });

  it("replace=true BYPASS le check de doublon et recalcule", async () => {
    const res = await POST(buildRequest({ replace: "true" }) as never);
    expect(res.status).toBe(200);
    // En mode remplacement, on ne consulte même pas la base de doublons.
    expect(findDuplicateMock).not.toHaveBeenCalled();
    expect(mockPipeline).toHaveBeenCalledTimes(1);
  });
});
