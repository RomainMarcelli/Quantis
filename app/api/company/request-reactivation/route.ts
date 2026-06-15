// File: app/api/company/request-reactivation/route.ts
// Role: l'ENTREPRISE suspendue demande la réactivation de son accès au cabinet.
//   POST (no body) → envoie un mail au cabinet (seul habilité à réactiver).
//
// Réservé à l'entreprise propriétaire (accountType === "company_owner") dont la
// company est `suspended`. Le cabinet réactive ensuite depuis son portefeuille.
//
// ANTI-SPAM :
//   - rafale par IP (in-memory) — première barrière bon marché ;
//   - throttle durable par entreprise : une seule demande par fenêtre de
//     cooldown (champ companies/{id}.lastReactivationRequestAt). Évite qu'un
//     dirigeant inonde son cabinet de mails.
//
// Envoi best-effort : si l'email échoue (Resend non configuré, etc.), on
// retourne quand même 200 `{ sent: false }` — la demande n'est pas « perdue »
// du point de vue UX (le dirigeant peut aussi contacter son cabinet).

import { NextResponse, type NextRequest } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { enforceRouteRateLimit } from "@/lib/server/rateLimit";
import { getCompany, updateCompany } from "@/services/companies/companyStore";
import { getFirm } from "@/services/companies/firmStore";
import { sendReactivationRequestEmail } from "@/lib/server/companyAccessEmailService";
import {
  isReactivationOnCooldown,
  reactivationCooldownRetryMinutes,
} from "@/lib/company/reactivationThrottle";
import { ROUTES } from "@/lib/config/routes";

export const runtime = "nodejs";

/** Résout l'email d'un compte Auth (best-effort) — null si introuvable. */
async function resolveUserEmail(uid: string | undefined | null): Promise<string | null> {
  if (!uid) return null;
  try {
    const user = await getFirebaseAdminAuth().getUser(uid);
    return user.email ?? null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  // Rafale par IP — barrière bon marché contre le flood.
  const burst = enforceRouteRateLimit(request, {
    routeId: "api-company-request-reactivation",
    maxRequests: 5,
    windowMs: 60_000,
  });
  if (burst) return burst;

  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const db = getFirebaseAdminFirestore();
  const userDoc = await db.collection("users").doc(userId).get();
  const userData = userDoc.exists ? userDoc.data() ?? {} : {};
  if ((userData.accountType as string | undefined) !== "company_owner") {
    return NextResponse.json({ error: "Réservé aux comptes entreprise." }, { status: 403 });
  }
  const companyId = typeof userData.companyId === "string" ? userData.companyId : null;
  if (!companyId) {
    return NextResponse.json({ error: "Aucune entreprise rattachée." }, { status: 404 });
  }

  const company = await getCompany(companyId);
  if (!company) {
    return NextResponse.json({ error: "Entreprise introuvable." }, { status: 404 });
  }
  // Sécurité : le demandeur doit être le propriétaire de l'entreprise.
  if (company.ownerUserId !== userId) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }
  // On ne demande la réactivation que si l'accès est effectivement suspendu.
  if (company.status !== "suspended") {
    return NextResponse.json(
      { error: "not_suspended", message: "Votre accès n'est pas suspendu." },
      { status: 409 }
    );
  }

  // ── Throttle durable par entreprise ──
  const nowMs = Date.now();
  const lastMs = (company.lastReactivationRequestAt as Timestamp | undefined)?.toMillis?.() ?? 0;
  if (isReactivationOnCooldown(lastMs, nowMs)) {
    const retryMinutes = reactivationCooldownRetryMinutes(lastMs, nowMs);
    return NextResponse.json(
      {
        error: "cooldown",
        message: `Une demande a déjà été envoyée récemment. Réessayez dans ~${retryMinutes} min.`,
      },
      { status: 429 }
    );
  }

  // ── Résolution du destinataire cabinet ──
  const firm = company.firmId ? await getFirm(company.firmId).catch(() => null) : null;
  const cabinetEmail = await resolveUserEmail(firm?.ownerUserId);
  const requesterEmail = await resolveUserEmail(company.ownerUserId);

  // Enregistre la demande (throttle) AVANT l'envoi : même si l'email échoue, le
  // cooldown court (évite le double-clic / retry agressif). Best-effort ensuite.
  await updateCompany(companyId, {
    lastReactivationRequestAt: Timestamp.now(),
  });

  let sent = false;
  if (cabinetEmail) {
    const baseUrl = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
    const result = await sendReactivationRequestEmail({
      to: cabinetEmail,
      companyName: company.name,
      requesterEmail: requesterEmail ?? undefined,
      portfolioUrl: `${baseUrl}${ROUTES.CABINET_PORTFOLIO}`,
    });
    sent = result.sent;
  }

  return NextResponse.json({ success: true, sent });
}
