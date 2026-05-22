// File: app/api/ai/conversations/[conversationId]/messages/[messageId]/feedback/route.ts
// Role: PATCH du feedback (👍/👎) sur un message assistant.
//
// Body :
//   { rating: "positive" | "negative" | null, reason?: string }
//   - rating null → annulation (efface le feedback existant)
//   - reason : optionnel, max 500 chars, autorisé uniquement si rating === "negative"
//
// Ownership implicite via chats/{userId}/conversations/{conversationId}.
// Le `messageId` est l'INDEX du message dans le tableau `messages` (les
// conversations sont append-only, donc l'index est stable et n'a pas besoin
// d'être migré sur les messages existants).

import { NextRequest, NextResponse } from "next/server";
import {
  AuthenticationError,
  requireAuthenticatedUser,
} from "@/lib/server/requireAuth";
import {
  FEEDBACK_REASON_MAX,
  MessageFeedbackError,
  updateMessageFeedback,
} from "@/lib/ai/chatStore";
import type { AiFeedback } from "@/lib/ai/types";

export const runtime = "nodejs";

type Body = {
  rating?: unknown;
  reason?: unknown;
};

export async function PATCH(
  request: NextRequest,
  context: {
    params: Promise<{ conversationId: string; messageId: string }>;
  }
) {
  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (err) {
    if (err instanceof AuthenticationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Authentification requise." },
      { status: 401 }
    );
  }

  const { conversationId, messageId } = await context.params;

  // messageId doit être un entier non-négatif (c'est un index de tableau).
  const messageIndex = Number(messageId);
  if (
    !Number.isInteger(messageIndex) ||
    messageIndex < 0 ||
    String(messageIndex) !== messageId
  ) {
    return NextResponse.json(
      { error: "messageId invalide (index entier non-négatif attendu)." },
      { status: 400 }
    );
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Body JSON invalide." }, { status: 400 });
  }

  // ── Validation rating ─────────────────────────────────────────────────
  // Accepte explicitement null pour signifier "annulation".
  const rawRating = body.rating;
  const ratingIsNull = rawRating === null;
  const ratingIsValid =
    ratingIsNull || rawRating === "positive" || rawRating === "negative";
  if (!ratingIsValid) {
    return NextResponse.json(
      { error: "rating doit être 'positive', 'negative' ou null." },
      { status: 400 }
    );
  }

  // ── Validation reason ────────────────────────────────────────────────
  // - Présente uniquement si rating === "negative".
  // - Max FEEDBACK_REASON_MAX (500) caractères.
  // - String ou undefined. null/autre type → 400.
  let normalizedReason: string | undefined;
  if (body.reason !== undefined) {
    if (typeof body.reason !== "string") {
      return NextResponse.json(
        { error: "reason doit être une chaîne." },
        { status: 400 }
      );
    }
    if (body.reason.length > FEEDBACK_REASON_MAX) {
      return NextResponse.json(
        {
          error: `reason dépasse ${FEEDBACK_REASON_MAX} caractères.`,
        },
        { status: 400 }
      );
    }
    if (rawRating !== "negative") {
      return NextResponse.json(
        {
          error:
            "reason ne peut être fournie qu'avec un rating 'negative'.",
        },
        { status: 400 }
      );
    }
    const trimmed = body.reason.trim();
    if (trimmed.length > 0) normalizedReason = trimmed;
  }

  // ── Construction du payload feedback ─────────────────────────────────
  const feedback: AiFeedback | null = ratingIsNull
    ? null
    : {
        rating: rawRating as "positive" | "negative",
        ...(normalizedReason ? { reason: normalizedReason } : {}),
        // submittedAt est posé côté store avec Timestamp.now() — ce champ
        // ici n'est pas lu, mais le type AiFeedback l'exige.
        submittedAt: Date.now(),
      };

  try {
    await updateMessageFeedback(userId, conversationId, messageIndex, feedback);
  } catch (err) {
    if (err instanceof MessageFeedbackError) {
      if (
        err.code === "conversation-not-found" ||
        err.code === "message-not-found"
      ) {
        return NextResponse.json({ error: err.message }, { status: 404 });
      }
      if (err.code === "not-assistant") {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
    }
    console.error("[ai/feedback] update failed", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de l'enregistrement du feedback." },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true });
}
