// File: app/api/ai/conversations/[conversationId]/messages/[messageId]/feedback/route.test.ts
// Role: tests d'intégration PATCH /api/ai/conversations/:cid/messages/:mid/feedback.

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

vi.mock("@/lib/ai/chatStore", () => ({
  updateMessageFeedback: vi.fn(),
  MessageFeedbackError: class extends Error {
    code: "conversation-not-found" | "message-not-found" | "not-assistant";
    constructor(
      code: "conversation-not-found" | "message-not-found" | "not-assistant",
      m: string
    ) {
      super(m);
      this.code = code;
      this.name = "MessageFeedbackError";
    }
  },
  FEEDBACK_REASON_MAX: 500,
}));

import { PATCH } from "@/app/api/ai/conversations/[conversationId]/messages/[messageId]/feedback/route";
import { requireAuthenticatedUser } from "@/lib/server/requireAuth";
import {
  MessageFeedbackError,
  updateMessageFeedback,
} from "@/lib/ai/chatStore";

function makeRequest(body: unknown): NextRequest {
  return new NextRequest(
    "http://localhost/api/ai/conversations/conv-1/messages/1/feedback",
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }
  );
}

function makeParams(conversationId = "conv-1", messageId = "1") {
  return { params: Promise.resolve({ conversationId, messageId }) };
}

describe("PATCH /api/ai/conversations/[id]/messages/[mid]/feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue(
      "user-1"
    );
    (updateMessageFeedback as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  });

  it("retourne 401 si pas authentifié", async () => {
    const { AuthenticationError } = await import("@/lib/server/requireAuth");
    (requireAuthenticatedUser as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new (AuthenticationError as unknown as { new (m: string): Error })("Token absent")
    );
    const res = await PATCH(makeRequest({ rating: "positive" }), makeParams());
    expect(res.status).toBe(401);
  });

  it("retourne 404 si conversation inexistante", async () => {
    (updateMessageFeedback as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new MessageFeedbackError("conversation-not-found", "Conversation introuvable")
    );
    const res = await PATCH(makeRequest({ rating: "positive" }), makeParams());
    expect(res.status).toBe(404);
  });

  it("retourne 404 si message inexistant", async () => {
    (updateMessageFeedback as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new MessageFeedbackError("message-not-found", "Message introuvable")
    );
    const res = await PATCH(makeRequest({ rating: "positive" }), makeParams());
    expect(res.status).toBe(404);
  });

  it("retourne 400 si rating invalide", async () => {
    const res = await PATCH(
      makeRequest({ rating: "yes" }),
      makeParams()
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/rating/i);
  });

  it("retourne 400 si reason > 500 chars", async () => {
    const res = await PATCH(
      makeRequest({ rating: "negative", reason: "a".repeat(501) }),
      makeParams()
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/500/);
  });

  it("retourne 400 si reason fournie avec rating positive", async () => {
    const res = await PATCH(
      makeRequest({ rating: "positive", reason: "oups" }),
      makeParams()
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/reason/i);
  });

  it("retourne 400 si messageId n'est pas un entier non-négatif", async () => {
    const res = await PATCH(
      makeRequest({ rating: "positive" }),
      makeParams("conv-1", "abc")
    );
    expect(res.status).toBe(400);
  });

  it("200 + persiste feedback positif (sans reason)", async () => {
    const res = await PATCH(makeRequest({ rating: "positive" }), makeParams());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(updateMessageFeedback).toHaveBeenCalledTimes(1);
    const args = (updateMessageFeedback as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(args[0]).toBe("user-1");
    expect(args[1]).toBe("conv-1");
    expect(args[2]).toBe(1);
    expect(args[3]).toMatchObject({ rating: "positive" });
    expect(args[3].reason).toBeUndefined();
  });

  it("200 + persiste feedback négatif avec reason", async () => {
    const res = await PATCH(
      makeRequest({ rating: "negative", reason: "Réponse hors sujet" }),
      makeParams()
    );
    expect(res.status).toBe(200);
    const args = (updateMessageFeedback as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(args[3]).toMatchObject({
      rating: "negative",
      reason: "Réponse hors sujet",
    });
  });

  it("200 + efface feedback quand rating null", async () => {
    const res = await PATCH(makeRequest({ rating: null }), makeParams());
    expect(res.status).toBe(200);
    const args = (updateMessageFeedback as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(args[3]).toBeNull();
  });
});
