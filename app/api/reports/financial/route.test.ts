// File: app/api/reports/financial/route.test.ts
// Phase 3 (hardening multi-tenant) — continuité D2/D3 sur l'accès au rapport.
// Encode : l'accès à un rapport est décidé par requireCompanyAccess sur le
// companyId de l'analyse (owner OU membre du cabinet), PAS par analysis.userId.
// → un dirigeant accède au rapport d'une analyse créée par le cabinet sur SON
// dossier (continuité au transfert) ; un tiers sans accès au dossier est refusé.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { generatePdfMock, getUserProfileMock, requireCompanyAccessMock } = vi.hoisted(() => ({
  generatePdfMock: vi.fn(),
  getUserProfileMock: vi.fn(),
  requireCompanyAccessMock: vi.fn(),
}));

vi.mock("@/services/reports/financialReportPdf", () => ({
  generateFinancialReportPdf: generatePdfMock,
  suggestReportFilename: () => "rapport.pdf",
  REPORT_MIME: { pdf: "application/pdf" },
}));
vi.mock("@/services/userProfileStore", () => ({ getUserProfile: getUserProfileMock }));
vi.mock("@/lib/server/rateLimit", () => ({ enforceRouteRateLimit: vi.fn(() => null) }));
vi.mock("@/services/analysisHistory", () => ({ findPreviousAnalysisByFiscalYear: () => null }));
vi.mock("@/services/auth/resolveCompanyContext", () => ({
  resolveCompanyContext: vi.fn(async () => ({ company: { id: "co-X" }, mode: "explicit" })),
}));
vi.mock("@/lib/server/requireAuth", () => ({
  AuthenticationError: class extends Error {
    status: 401 | 403;
    constructor(m: string, s: 401 | 403 = 401) {
      super(m);
      this.status = s;
    }
  },
  requireAuthenticatedUser: vi.fn(async () => "dirigeant"),
}));
vi.mock("@/services/auth/requireCompanyAccess", () => ({
  CompanyAccessError: class extends Error {
    status: 403 | 404;
    companyId: string;
    userId: string;
    constructor(m: string, s: 403 | 404, companyId = "co-X", userId = "dirigeant") {
      super(m);
      this.status = s;
      this.companyId = companyId;
      this.userId = userId;
    }
  },
  requireCompanyAccess: requireCompanyAccessMock,
}));

// Fake Firestore : l'analyse ciblée appartient au cabinet (userId=cabinet) mais
// est rattachée au dossier co-X.
vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminFirestore: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () =>
          name === "analyses" && id === "an-1"
            ? { exists: true, id, data: () => ({ userId: "cabinet", companyId: "co-X", kpis: {}, financialFacts: {} }) }
            : { exists: false, id, data: () => undefined },
      }),
      where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }), get: async () => ({ docs: [] }) }),
    }),
  }),
}));
vi.mock("firebase-admin/firestore", () => ({
  Timestamp: class {
    constructor(public d: Date) {}
    toDate() {
      return this.d;
    }
  },
}));

import { POST } from "@/app/api/reports/financial/route";
import { CompanyAccessError, requireCompanyAccess } from "@/services/auth/requireCompanyAccess";

function makeRequest(): NextRequest {
  return new NextRequest("http://localhost:3000/api/reports/financial", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer x" },
    body: JSON.stringify({ analysisId: "an-1" }),
  });
}

describe("POST /api/reports/financial — accès par dossier (D2/D3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserProfileMock.mockResolvedValue(null);
    generatePdfMock.mockResolvedValue({ buffer: Buffer.from("%PDF-1.4"), format: "pdf" });
  });

  it("continuité — le dirigeant accède au rapport d'une analyse créée par le cabinet sur son dossier", async () => {
    // Accès accordé via le dossier (owner OU membre cabinet) malgré userId=cabinet.
    (requireCompanyAccess as ReturnType<typeof vi.fn>).mockResolvedValue({
      company: { id: "co-X" },
    });
    const res = await POST(makeRequest());
    expect(res.status).not.toBe(403);
    expect(res.status).toBe(200);
    expect(requireCompanyAccess).toHaveBeenCalledWith("dirigeant", "co-X");
  });

  it("isolation — accès refusé (403) si l'utilisateur n'a pas accès au dossier de l'analyse", async () => {
    (requireCompanyAccess as ReturnType<typeof vi.fn>).mockRejectedValue(
      new CompanyAccessError("pas d'accès", 403, "co-X", "dirigeant"),
    );
    const res = await POST(makeRequest());
    expect(res.status).toBe(403);
    expect(generatePdfMock).not.toHaveBeenCalled();
  });
});
