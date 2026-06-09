// File: app/api/ai/ask/route.ts
// Role: endpoint POST /api/ai/ask — point d'entrée unique de l'assistant.
//
// Body attendu : { question, kpiId?, analysisId?, conversationId?, userLevel? }
// Auth        : header Authorization: Bearer <Firebase ID token>.
// Vérifie    : ownership de l'analyse (si analysisId fourni).
// Rate limit : 20 appels/jour/user (Firestore ai_usage).
//
// Réponse :
//   { answer, conversationId, remainingQuota, mode }
//
// ─── Pourquoi un seul endpoint pour create + addMessage ───────────────
//
// Le client n'a pas à savoir si une conversation existe ou pas — il envoie
// `conversationId?` (vide pour une nouvelle question, sinon l'id pour
// continuer). Le serveur fait la branche. Ça simplifie le client.

import { NextRequest, NextResponse } from "next/server";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { enforceRouteRateLimit } from "@/lib/server/rateLimit";
import { resolveCompanyContext } from "@/services/auth/resolveCompanyContext";
import { CompanyAccessError } from "@/services/auth/requireCompanyAccess";
import { getAiService } from "@/lib/ai/aiService";
import {
  addMessage,
  createConversation,
  getConversation,
} from "@/lib/ai/chatStore";
import { consumeDailyQuota, getNextResetISO } from "@/lib/ai/rateLimit";
import { filterAnalysesBySource } from "@/lib/source/resolveSourceAnalyses";
import type { AnalysisRecord } from "@/types/analysis";
import type { UserLevel } from "@/lib/ai/types";
import type { AccountingSource } from "@/types/dataSources";

export const runtime = "nodejs";

type AskBody = {
  question?: unknown;
  kpiId?: unknown;
  /** Valeur courante du KPI fournie par le front quand l'analyse n'est pas
   *  contextualisée (analysisId absent). Permet au mock de répondre avec une
   *  vraie valeur même hors page d'analyse. */
  kpiValue?: unknown;
  analysisId?: unknown;
  conversationId?: unknown;
  userLevel?: unknown;
  /** Sprint A multi-tenant — optionnel. Si fourni, on valide l'accès
   *  via requireCompanyAccess. Sinon, fallback rétrocompat sur la 1re
   *  Company du user. Le mode est loggé pour mesurer la migration. */
  companyId?: unknown;
  /** Phase 0 IA — source comptable active (alignée sur la Synthèse). Si
   *  fournie, on filtre les analyses via `filterAnalysesBySource` pour ne
   *  passer au prompt QUE les analyses de cette source (et pour FEC, du
   *  dossier `activeFecFolderName`). Sans ça, le bot voyait n'importe
   *  quelle analyse (cf. AUDIT_IA_COMPLET.md P2). */
  activeAccountingSource?: unknown;
  activeFecFolderName?: unknown;
  /** Phase 0 IA — année sélectionnée par l'utilisateur (sélecteur Synthèse).
   *  Si fournie, on N'EXCLUT PAS les autres années (comparaison N/N-1
   *  reste possible) mais on garantit qu'elle est incluse. Réservé pour
   *  usage futur — actuellement informatif. */
  selectedYear?: unknown;
};

function isUserLevel(v: unknown): v is UserLevel {
  return v === "beginner" || v === "intermediate" || v === "expert";
}

function isAccountingSource(v: unknown): v is AccountingSource {
  return v === "pennylane" || v === "myunisoft" || v === "odoo" || v === "fec";
}

export async function POST(request: NextRequest) {
  // Garde-fou d'IP/process pour limiter les abus avant même de payer un read
  // Firestore : 60 appels/min par client, suffisant pour 1 utilisateur normal
  // mais coupe les bots/floods.
  const burst = enforceRouteRateLimit(request, {
    routeId: "api-ai-ask-burst",
    maxRequests: 60,
    windowMs: 60_000,
  });
  if (burst) return burst;

  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (err) {
    if (err instanceof AuthenticationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  let body: AskBody;
  try {
    body = (await request.json()) as AskBody;
  } catch {
    return NextResponse.json({ error: "Body JSON invalide." }, { status: 400 });
  }

  // Sprint A multi-tenant — résolution du contexte Company. Pour /ai/ask
  // qui ne touche pas directement les données comptables, on se contente
  // de valider l'accès si companyId fourni. Pas bloquant si rien fourni
  // (fallback rétrocompat sur la 1re Company du user).
  const companyIdHint =
    typeof body.companyId === "string" ? body.companyId.trim() : null;
  let resolvedCompanyId: string | null = null;
  try {
    const ctx = await resolveCompanyContext(userId, companyIdHint);
    resolvedCompanyId = ctx.company?.id ?? null;
  } catch (err) {
    if (err instanceof CompanyAccessError) {
      // Phase 3 robustesse — message UI plus actionnable que le brut
      // « Aucune Company active for user … ». On garde le statut mais on
      // pose un `code` que le front peut mapper sur un message clair
      // (« Sélectionnez une entreprise dans le portefeuille »).
      const code =
        err.status === 404
          ? "no_active_company"
          : err.status === 403
            ? "company_access_denied"
            : "company_resolution_failed";
      return NextResponse.json(
        { error: err.message, code },
        { status: err.status }
      );
    }
    throw err;
  }

  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) {
    return NextResponse.json(
      { error: "Le champ `question` est obligatoire." },
      { status: 400 }
    );
  }
  if (question.length > 2000) {
    return NextResponse.json(
      { error: "Question trop longue (max 2000 caractères)." },
      { status: 400 }
    );
  }

  const kpiId = typeof body.kpiId === "string" && body.kpiId ? body.kpiId : null;
  const kpiValue =
    typeof body.kpiValue === "number" && Number.isFinite(body.kpiValue)
      ? body.kpiValue
      : null;
  const analysisId =
    typeof body.analysisId === "string" && body.analysisId ? body.analysisId : null;
  const conversationId =
    typeof body.conversationId === "string" && body.conversationId
      ? body.conversationId
      : null;
  const userLevel: UserLevel = isUserLevel(body.userLevel)
    ? body.userLevel
    : "intermediate";

  // ── Quota quotidien (Phase 3 robustesse) ─────────────────────────────
  // Consommé APRÈS toutes les validations (auth, body, company, question)
  // pour ne JAMAIS brûler un ticket sur une requête mal formée. La
  // consommation reste atomique côté Firestore.
  const quota = await consumeDailyQuota(userId);
  if (!quota.allowed) {
    return NextResponse.json(
      {
        error: "QUOTA_EXCEEDED",
        message:
          "Quota quotidien atteint (50 questions par jour). Réinitialisation à minuit (Europe/Paris).",
        remainingQuota: 0,
        resetAt: getNextResetISO(),
      },
      { status: 429 }
    );
  }

  // Phase 0 IA — source active fournie par le front (alignement Synthèse).
  const activeAccountingSource: AccountingSource | null = isAccountingSource(
    body.activeAccountingSource
  )
    ? body.activeAccountingSource
    : null;
  const activeFecFolderName: string | null =
    typeof body.activeFecFolderName === "string" && body.activeFecFolderName.trim()
      ? body.activeFecFolderName.trim()
      : null;

  // ── Récupération des analyses (Phase 0 : alignement Synthèse) ─────────
  //
  // 1) Si `analysisId` est fourni explicitement (question posée depuis une
  //    page d'analyse), on charge cette analyse-là après check d'ownership.
  //    Cas mono-analyse (focus KPI précis).
  // 2) Sinon, on charge TOUTES les analyses de l'entité active, puis on
  //    applique `filterAnalysesBySource` (le même filtre que la Synthèse)
  //    pour ne garder que celles de la source active → multi-exercices.
  //    Si aucune source fournie, on retombe sur l'ancien comportement
  //    "dernière analyse par createdAt" (legacy / rétro-compat).
  let analyses: AnalysisRecord[] = [];
  if (analysisId) {
    try {
      const a = await fetchAnalysisOwnedBy(userId, analysisId);
      analyses = [a];
    } catch (err) {
      const message = err instanceof Error ? err.message : "Analyse inaccessible.";
      return NextResponse.json({ error: message }, { status: 403 });
    }
  } else if (resolvedCompanyId) {
    analyses = await loadAnalysesForSource(
      userId,
      resolvedCompanyId,
      activeAccountingSource,
      activeFecFolderName
    );
  } else {
    const latest = await fetchLatestAnalysisForUser(userId, resolvedCompanyId);
    analyses = latest ? [latest] : [];
  }
  // Compat : on conserve aussi `analysis` (premier élément) pour les
  // appelants legacy de buildSystemPrompt (tests). Le prompt préfère
  // toujours `analyses` quand il est non vide.
  const analysis: AnalysisRecord | null = analyses[0] ?? null;

  // ── Historique éventuel — fenêtre glissante (Phase A coûts API) ──────
  // Cf. AUDIT_COUTS_API.md §5 Phase A. Avant : on renvoyait TOUS les
  // messages précédents (jusqu'à 100, MAX_MESSAGES_PER_CONVERSATION),
  // multipliant les tokens d'entrée à chaque tour. Désormais on ne garde
  // que les 20 derniers messages (10 paires Q/R) : suffisant pour la
  // continuité conversationnelle, sans payer un multiplicateur de tokens
  // sur les threads longs. Le contexte de données (analyses, KPI) est
  // injecté dans `system` à chaque tour via promptBuilder, donc tronquer
  // les très vieux messages ne fait PAS perdre les chiffres — juste les
  // anciens échanges. Gain attendu : -40 à -80 % sur les threads longs.
  const HISTORY_WINDOW = 20;
  let history: { role: "user" | "assistant"; content: string; timestamp: number }[] = [];
  if (conversationId) {
    const existing = await getConversation(userId, conversationId);
    if (!existing) {
      return NextResponse.json(
        { error: "Conversation introuvable." },
        { status: 404 }
      );
    }
    history = existing.messages.slice(-HISTORY_WINDOW);
  }

  // ── Appel IA en streaming SSE ───────────────────────────────────────
  //
  // Le quota a déjà été consommé ci-dessus (atomique) — on ne re-décrémente
  // pas en cas d'échec stream. La persistance Firestore se fait UNIQUEMENT
  // à la fin du stream (event `done`), pour éviter d'enregistrer des
  // réponses tronquées si le stream est abandonné.
  //
  // Pattern SSE :
  //   event: meta   → { conversationId, remainingQuota }
  //   event: chunk  → { text }                (n fois)
  //   event: done   → { conversationId, structured: null }
  //   event: error  → { error }
  const encoder = new TextEncoder();
  const ai = getAiService();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(payload));
      };

      try {
        send("meta", {
          conversationId: conversationId ?? null,
          remainingQuota: quota.remaining,
        });

        let fullAnswer = "";
        for await (const chunk of ai.askStream({
          question,
          kpiId,
          kpiValue,
          analysis,
          analyses,
          userLevel,
          history,
        })) {
          fullAnswer += chunk;
          send("chunk", { text: chunk });
        }

        // ── Persistance — uniquement à la fin du stream ───────────────
        let resolvedConversationId: string;
        if (conversationId) {
          await addMessage({
            userId,
            conversationId,
            question,
            answer: fullAnswer,
          });
          resolvedConversationId = conversationId;
        } else {
          const created = await createConversation({
            userId,
            kpiId,
            question,
            answer: fullAnswer,
          });
          resolvedConversationId = created.id;
        }

        send("done", {
          conversationId: resolvedConversationId,
          // Le front reconstruit le structuré via buildStructuredFromMarkdown.
          structured: null,
        });
        controller.close();
      } catch (error) {
        console.error("[ai/ask] stream failed", error);
        send("error", {
          error: error instanceof Error ? error.message : "Erreur inconnue.",
        });
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Désactive le buffering reverse-proxy (Nginx, certains LB).
      "X-Accel-Buffering": "no",
    },
  });
}

/**
 * Charge l'analyse depuis Firestore et vérifie qu'elle appartient bien à
 * l'utilisateur authentifié. Lève si le doc n'existe pas ou si l'ownership
 * échoue.
 */
async function fetchAnalysisOwnedBy(
  userId: string,
  analysisId: string
): Promise<AnalysisRecord> {
  const snap = await getFirebaseAdminFirestore()
    .collection("analyses")
    .doc(analysisId)
    .get();
  if (!snap.exists) {
    throw new Error("Analyse introuvable.");
  }
  const data = snap.data() as AnalysisRecord & { userId?: string };
  if (data.userId !== userId) {
    throw new Error("Cette analyse ne vous appartient pas.");
  }
  return { ...data, id: snap.id };
}

/**
 * Charge la DERNIÈRE analyse du user (par `createdAt` desc) — utilisé comme
 * contexte par défaut quand le front n'envoie pas d'`analysisId` explicite.
 *
 * On évite volontairement `orderBy("createdAt", "desc").limit(1)` parce que
 * Firestore exige un index composite `userId asc + createdAt desc` pour cette
 * combinaison. Au lieu de devoir déployer un index pour une simple lecture,
 * on filtre par `userId` (single-field, indexé par défaut) et on trie en
 * mémoire. Pour des volumes typiques (<100 analyses/user), le coût est
 * négligeable et la robustesse en dev (pas d'index à créer) est meilleure.
 *
 * Retourne null si l'utilisateur n'a aucune analyse en BDD. Log explicite si
 * la query elle-même échoue — comme ça on voit dans le terminal dev server
 * pourquoi le contexte n'a pas été chargé.
 */
async function fetchLatestAnalysisForUser(
  userId: string,
  companyId: string | null
): Promise<AnalysisRecord | null> {
  try {
    // D3 (Option A) — scope par companyId quand un dossier est résolu : le
    // contexte IA d'un dossier est le même quel que soit le compte (cabinet ou
    // dirigeant). Sans companyId, fallback rétrocompat par userId.
    const analysesCol = getFirebaseAdminFirestore().collection("analyses");
    const snap = await (companyId
      ? analysesCol.where("companyId", "==", companyId)
      : analysesCol.where("userId", "==", userId)
    ).get();
    if (snap.empty) {
      console.log("[ai/ask] no analysis found", { userId, companyId });
      return null;
    }
    const docs = snap.docs
      .map((d) => ({ id: d.id, data: d.data() as AnalysisRecord }))
      .sort((a, b) => {
        const ca = String(a.data.createdAt ?? "");
        const cb = String(b.data.createdAt ?? "");
        return cb.localeCompare(ca);
      });
    const latest = docs[0]!;
    console.log(
      `[ai/ask] loaded latest analysis for user ${userId}: id=${latest.id}, createdAt=${latest.data.createdAt}`
    );
    return { ...latest.data, id: latest.id };
  } catch (err) {
    console.error("[ai/ask] fetchLatestAnalysisForUser FAILED", err);
    return null;
  }
}

/**
 * Phase 0 IA — charge TOUTES les analyses d'une Company puis applique
 * `filterAnalysesBySource` (le même filtre que la Synthèse via
 * `lib/source/resolveSourceAnalyses.ts`).
 *
 * Garantit que le bot voit EXACTEMENT le même jeu d'analyses que la
 * Synthèse pour la même entité + même source active. Trié `fiscalYear desc`
 * pour que `analyses[0]` soit l'exercice le plus récent (référence pour
 * `<entreprise>` dans le prompt).
 *
 * Si aucune source n'est fournie, on retombe sur un mode dégradé
 * "toutes analyses de la company" (rétro-compat). En pratique, le front
 * envoie toujours la source côté ChatClient depuis ce fix.
 *
 * Sécurité : la company est déjà validée par `resolveCompanyContext`
 * (mode explicit avec `requireCompanyAccess`). On filtre côté Firestore
 * par `companyId` (jamais par userId seul), donc aucun risque de fuite.
 */
async function loadAnalysesForSource(
  userId: string,
  companyId: string,
  source: AccountingSource | null,
  fecFolderName: string | null
): Promise<AnalysisRecord[]> {
  try {
    const snap = await getFirebaseAdminFirestore()
      .collection("analyses")
      .where("companyId", "==", companyId)
      .get();
    if (snap.empty) {
      console.log("[ai/ask] no analysis found for company", { userId, companyId });
      return [];
    }
    const all: AnalysisRecord[] = snap.docs.map((d) => ({
      ...(d.data() as AnalysisRecord),
      id: d.id,
    }));
    const filtered = source ? filterAnalysesBySource(all, source, fecFolderName) : all;
    // Tri fiscalYear desc (puis createdAt desc en tie-break) → analyses[0]
    // = exercice le plus récent.
    filtered.sort((a, b) => {
      const ya = typeof a.fiscalYear === "number" ? a.fiscalYear : -Infinity;
      const yb = typeof b.fiscalYear === "number" ? b.fiscalYear : -Infinity;
      if (ya !== yb) return yb - ya;
      return String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""));
    });
    console.log(
      `[ai/ask] loaded ${filtered.length}/${all.length} analyses for company=${companyId} source=${source ?? "<none>"} folder=${fecFolderName ?? "<none>"}`
    );
    return filtered;
  } catch (err) {
    console.error("[ai/ask] loadAnalysesForSource FAILED", err);
    return [];
  }
}
