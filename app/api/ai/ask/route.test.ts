// File: app/api/ai/ask/route.test.ts
// Role: tests d'intégration de la route POST /api/ai/ask. On mocke l'auth
// Firebase, le store de conversations, le rate limit, et on vérifie le
// branchement create/addMessage + l'enveloppe de réponse.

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

vi.mock("@/lib/server/rateLimit", () => ({
  enforceRouteRateLimit: vi.fn(() => null),
}));

vi.mock("@/lib/ai/chatStore", () => ({
  createConversation: vi.fn(),
  addMessage: vi.fn(),
  getConversation: vi.fn(),
}));

vi.mock("@/lib/ai/rateLimit", () => ({
  consumeDailyQuota: vi.fn(),
  getNextResetISO: vi.fn(() => "2026-05-14T22:00:00.000Z"),
}));

vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminFirestore: vi.fn(),
}));

vi.mock("@/lib/ai/aiService", () => ({
  getAiService: vi.fn(),
}));

import { POST } from "@/app/api/ai/ask/route";
import { requireAuthenticatedUser } from "@/lib/server/requireAuth";
import {
  addMessage,
  createConversation,
  getConversation,
} from "@/lib/ai/chatStore";
import { consumeDailyQuota } from "@/lib/ai/rateLimit";
import { getAiService } from "@/lib/ai/aiService";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";

function makeRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost/api/ai/ask", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/**
 * Mock Firestore Admin réutilisable. Couvre les collections touchées par la
 * route /api/ai/ask :
 *   - `companies` : `resolveCompanyContext` → `listCompaniesForUser` fait un
 *     `.collection("companies").where(...).where(...).orderBy(...).get()`.
 *     Sans au moins une Company active, la route 404 AVANT toute autre logique.
 *   - `analyses` : `fetchLatestAnalysisForUser` (analysisId null) fait un
 *     `.collection("analyses").where("userId","==",uid).get()` ; ou bien
 *     `fetchAnalysisOwnedBy` fait `.collection("analyses").doc(id).get()`.
 *
 * `analysesDoc` permet aux tests qui passent un `analysisId` explicite de
 * surcharger la réponse de `.doc().get()` (cf. test ownership).
 */
function mockFirestore(opts?: {
  companies?: Array<{ id: string; data: Record<string, unknown> }>;
  analysesDoc?: { exists: boolean; id?: string; data?: Record<string, unknown> };
}) {
  const companies = opts?.companies ?? [
    {
      id: "company-1",
      data: {
        ownerUserId: "user-1",
        status: "active",
        createdAt: 0,
      },
    },
  ];
  const companiesSnap = {
    empty: companies.length === 0,
    size: companies.length,
    docs: companies.map((c) => ({
      id: c.id,
      data: () => c.data,
    })),
    forEach(cb: (doc: { id: string; data: () => Record<string, unknown> }) => void) {
      this.docs.forEach(cb);
    },
  };
  const analysesEmptySnap = {
    empty: true,
    size: 0,
    docs: [] as Array<{ id: string; data: () => Record<string, unknown> }>,
    forEach() {},
  };
  const makeChain = (snap: unknown) => {
    const chain: Record<string, (...args: unknown[]) => unknown> = {
      where: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      get: () => Promise.resolve(snap),
    };
    return chain;
  };
  return {
    collection: (name: string) => {
      if (name === "companies") {
        return {
          ...makeChain(companiesSnap),
          doc: (id: string) => ({
            get: () =>
              Promise.resolve({
                exists: companies.some((c) => c.id === id),
                id,
                data: () => companies.find((c) => c.id === id)?.data,
              }),
          }),
        };
      }
      if (name === "analyses") {
        return {
          ...makeChain(analysesEmptySnap),
          doc: (id: string) => ({
            get: () =>
              Promise.resolve(
                opts?.analysesDoc ?? { exists: false, id, data: () => undefined }
              ),
          }),
        };
      }
      // Collection inconnue — renvoie un chain inerte (empty snapshot).
      return {
        ...makeChain(analysesEmptySnap),
        doc: () => ({ get: () => Promise.resolve({ exists: false, data: () => undefined }) }),
      };
    },
  };
}

/** Parse un flux SSE en {events: [{event, data}], text: concat chunks}. */
async function readSseResponse(res: Response): Promise<{
  events: Array<{ event: string; data: unknown }>;
  fullText: string;
  meta?: { conversationId: string | null; remainingQuota: number };
  done?: { conversationId: string; structured: unknown };
  error?: { error: string };
}> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const events: Array<{ event: string; data: unknown }> = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
  }
  buffer += decoder.decode();
  for (const block of buffer.split(/\n\n/)) {
    if (!block.trim()) continue;
    let evt = "";
    let dat = "";
    for (const line of block.split(/\n/)) {
      if (line.startsWith("event: ")) evt = line.slice(7);
      else if (line.startsWith("data: ")) dat += line.slice(6);
    }
    if (evt) events.push({ event: evt, data: dat ? JSON.parse(dat) : null });
  }
  let fullText = "";
  let meta: { conversationId: string | null; remainingQuota: number } | undefined;
  let done: { conversationId: string; structured: unknown } | undefined;
  let error: { error: string } | undefined;
  for (const e of events) {
    if (e.event === "chunk") fullText += (e.data as { text: string }).text;
    if (e.event === "meta") meta = e.data as typeof meta;
    if (e.event === "done") done = e.data as typeof done;
    if (e.event === "error") error = e.data as typeof error;
  }
  return { events, fullText, meta, done, error };
}

describe("POST /api/ai/ask", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue("user-1");
    (consumeDailyQuota as ReturnType<typeof vi.fn>).mockResolvedValue({
      allowed: true,
      remaining: 19,
      used: 1,
    });
    (getAiService as ReturnType<typeof vi.fn>).mockReturnValue({
      ask: vi.fn().mockResolvedValue({ answer: "Réponse mock", mode: "mock" }),
      askStream: vi.fn(async function* () {
        yield "Réponse ";
        yield "mock";
      }),
    });
    (createConversation as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "conv-new",
      kpiId: "ebitda",
      title: "Question",
      createdAt: 0,
      lastMessageAt: 0,
      messageCount: 2,
      lastAnswerPreview: "Réponse mock",
      messages: [],
    });
    (addMessage as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    // Mock Firestore par défaut : 1 Company active pour user-1, aucune Analyse.
    // Les tests qui ont besoin d'un comportement Firestore spécifique
    // (ownership, multi-tenant) réassignent localement.
    (getFirebaseAdminFirestore as ReturnType<typeof vi.fn>).mockReturnValue(
      mockFirestore()
    );
  });

  it("retourne 401 si pas authentifié", async () => {
    const { AuthenticationError } = await import("@/lib/server/requireAuth");
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new (AuthenticationError as unknown as { new (m: string): Error })("Token absent")
    );
    const res = await POST(makeRequest({ question: "test" }));
    expect(res.status).toBe(401);
  });

  it("retourne 400 si la question est vide", async () => {
    const res = await POST(makeRequest({ question: "  " }));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/question/i);
  });

  it("retourne 400 si la question dépasse 2000 caractères", async () => {
    const longQuestion = "a".repeat(2001);
    const res = await POST(makeRequest({ question: longQuestion }));
    expect(res.status).toBe(400);
  });

  it("retourne 429 quand le quota quotidien est dépassé", async () => {
    (consumeDailyQuota as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      used: 51,
    });
    const res = await POST(makeRequest({ question: "test" }));
    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.error).toBe("QUOTA_EXCEEDED");
    expect(typeof json.message).toBe("string");
    expect(json.message.length).toBeGreaterThan(0);
    expect(json.remainingQuota).toBe(0);
    // resetAt valide ISO
    expect(typeof json.resetAt).toBe("string");
    const parsed = new Date(json.resetAt);
    expect(Number.isNaN(parsed.getTime())).toBe(false);
  });

  it("crée une nouvelle conversation quand aucun conversationId n'est fourni (stream SSE)", async () => {
    const res = await POST(
      makeRequest({ question: "Pourquoi mon EBITDA ?", kpiId: "ebitda" })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toMatch(/text\/event-stream/);
    const parsed = await readSseResponse(res);
    expect(parsed.fullText).toBe("Réponse mock");
    expect(parsed.meta?.remainingQuota).toBe(19);
    expect(parsed.done?.conversationId).toBe("conv-new");
    expect(createConversation).toHaveBeenCalledWith({
      userId: "user-1",
      kpiId: "ebitda",
      question: "Pourquoi mon EBITDA ?",
      answer: "Réponse mock",
    });
    expect(addMessage).not.toHaveBeenCalled();
  });

  it("append à une conversation existante quand conversationId fourni", async () => {
    (getConversation as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: "conv-1",
      kpiId: "ebitda",
      title: "T",
      createdAt: 0,
      lastMessageAt: 0,
      messageCount: 2,
      lastAnswerPreview: "x",
      messages: [],
    });

    const res = await POST(
      makeRequest({
        question: "Et le BFR ?",
        conversationId: "conv-1",
      })
    );
    expect(res.status).toBe(200);
    const parsed = await readSseResponse(res);
    expect(parsed.done?.conversationId).toBe("conv-1");
    expect(addMessage).toHaveBeenCalledWith({
      userId: "user-1",
      conversationId: "conv-1",
      question: "Et le BFR ?",
      answer: "Réponse mock",
    });
    expect(createConversation).not.toHaveBeenCalled();
  });

  it("retourne 404 quand le conversationId fourni n'existe pas", async () => {
    (getConversation as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const res = await POST(
      makeRequest({ question: "Continue", conversationId: "nope" })
    );
    expect(res.status).toBe(404);
  });

  it("vérifie l'ownership de l'analyse via Firestore", async () => {
    // Analyse appartient à un autre user → la route doit 403.
    // On garde le mock par défaut pour `companies` (sinon resolveCompanyContext
    // 404 avant même d'arriver au check ownership).
    (getFirebaseAdminFirestore as ReturnType<typeof vi.fn>).mockReturnValue(
      mockFirestore({
        analysesDoc: {
          exists: true,
          id: "an-1",
          data: () => ({ userId: "user-OTHER", kpis: {} }),
        } as unknown as { exists: boolean; id?: string; data?: Record<string, unknown> },
      })
    );
    const res = await POST(
      makeRequest({ question: "x", analysisId: "an-1" })
    );
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toMatch(/appartient/i);
  });

  it("ignore un userLevel inconnu et retombe sur 'intermediate'", async () => {
    const askStreamMock = vi.fn(async function* () {
      yield "ok";
    });
    (getAiService as ReturnType<typeof vi.fn>).mockReturnValue({
      ask: vi.fn(),
      askStream: askStreamMock,
    });

    const res = await POST(makeRequest({ question: "x", userLevel: "weird" }));
    await readSseResponse(res); // drain le stream pour que askStream soit appelé
    expect(askStreamMock).toHaveBeenCalledWith(
      expect.objectContaining({ userLevel: "intermediate" })
    );
  });
});
