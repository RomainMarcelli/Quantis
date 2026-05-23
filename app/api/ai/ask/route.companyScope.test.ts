// File: app/api/ai/ask/route.companyScope.test.ts
// Phase 3 (hardening multi-tenant) — continuité D3 sur le contexte IA.
// Encode : quand un dossier (companyId) est résolu, le contexte d'analyse de
// l'agent IA est chargé par companyId (et non par userId) → même contexte quel
// que soit le compte (cabinet/dirigeant), continuité au transfert.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Enregistre le dernier filtre appliqué sur la collection "analyses".
let recordedAnalysesQuery: { field: string; value: unknown } | null = null;

vi.mock("@/lib/server/requireAuth", () => ({
  AuthenticationError: class extends Error {
    status = 401;
  },
  requireAuthenticatedUser: vi.fn(async () => "dirigeant"),
}));
vi.mock("@/lib/server/rateLimit", () => ({ enforceRouteRateLimit: vi.fn(() => null) }));
vi.mock("@/lib/ai/rateLimit", () => ({
  consumeDailyQuota: vi.fn(async () => ({ allowed: true, remaining: 19, used: 1 })),
  getNextResetISO: vi.fn(() => "2026-05-24T00:00:00.000Z"),
}));
vi.mock("@/lib/ai/chatStore", () => ({
  createConversation: vi.fn(async () => ({ id: "conv-1", messages: [] })),
  addMessage: vi.fn(async () => undefined),
  getConversation: vi.fn(async () => null),
}));
vi.mock("@/lib/ai/aiService", () => ({
  getAiService: vi.fn(() => ({
    ask: vi.fn(async () => ({ answer: "ok", mode: "mock" })),
    askStream: vi.fn(async function* () {
      yield "ok";
    }),
  })),
}));
vi.mock("@/services/auth/resolveCompanyContext", () => ({
  resolveCompanyContext: vi.fn(async () => ({ company: { id: "co-X" }, mode: "explicit" })),
}));

// Fake Firestore : l'analyse du dossier co-X a été créée par le cabinet
// (userId=cabinet). On enregistre le champ de filtre utilisé.
vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminFirestore: () => ({
    collection: (name: string) => ({
      where: (field: string, _op: string, value: unknown) => {
        if (name === "analyses") recordedAnalysesQuery = { field, value };
        return {
          get: async () => ({
            empty: false,
            docs: [
              {
                id: "an-1",
                data: () => ({
                  userId: "cabinet",
                  companyId: "co-X",
                  createdAt: "2026-05-01T00:00:00.000Z",
                  kpis: {},
                }),
              },
            ],
          }),
        };
      },
    }),
  }),
}));

import { POST } from "@/app/api/ai/ask/route";

function makeRequest(): NextRequest {
  return new NextRequest("http://localhost/api/ai/ask", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer x" },
    body: JSON.stringify({ question: "Pourquoi mon EBITDA ?", companyId: "co-X" }),
  });
}

describe("POST /api/ai/ask — contexte d'analyse scopé companyId (D3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordedAnalysesQuery = null;
  });

  it("charge le contexte par companyId (pas par userId) quand un dossier est résolu", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(recordedAnalysesQuery).toEqual({ field: "companyId", value: "co-X" });
  });
});
