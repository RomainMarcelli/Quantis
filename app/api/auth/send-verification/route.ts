// app/api/auth/send-verification/route.ts
// Envoie l'email de VÉRIFICATION d'email (niveau 2 — token maison Firestore +
// page /verify-email, sans lien d'action Firebase). Remplace
// sendEmailVerification() du SDK client.
//
// Auth : Bearer idToken de l'utilisateur courant (il déclenche SA propre
// vérification). L'email est lu côté serveur via Admin SDK (jamais du body).
import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminAuth } from "@/lib/server/firebaseAdmin";
import { createAuthActionToken } from "@/lib/server/authActionTokens";
import { sendVerifyEmail } from "@/lib/server/customAuthEmailService";
import { resolveAppBaseUrl } from "@/lib/server/appBaseUrl";
import { enforceRouteRateLimit } from "@/lib/server/rateLimit";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const rateLimited = enforceRouteRateLimit(request, {
    routeId: "api-auth-send-verification",
    maxRequests: 5,
    windowMs: 15 * 60_000,
  });
  if (rateLimited) return rateLimited;

  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const userRecord = await getFirebaseAdminAuth().getUser(userId);
  const email = userRecord.email?.trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "Aucun email associé à ce compte." }, { status: 400 });
  }
  // Idempotent : si déjà vérifié, on ne renvoie pas d'email.
  if (userRecord.emailVerified) {
    return NextResponse.json({ success: true, alreadyVerified: true }, { status: 200 });
  }

  const token = await createAuthActionToken({ type: "verify_email", userId, email });
  const baseUrl = resolveAppBaseUrl(request.headers.get("origin") ?? undefined);
  const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(token)}`;

  try {
    await sendVerifyEmail({
      to: email,
      verifyUrl,
      firstName: userRecord.displayName?.trim().split(/\s+/)[0],
    });
  } catch (error) {
    console.error("[send-verification] envoi échoué:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: "Impossible d'envoyer l'email de vérification pour le moment." },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true }, { status: 200 });
}
