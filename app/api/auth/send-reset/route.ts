// app/api/auth/send-reset/route.ts
// Envoie l'email de RÉINITIALISATION de mot de passe (niveau 2 — token maison
// Firestore + page /reset-password, sans lien d'action Firebase). Remplace
// sendPasswordResetEmail() du SDK client.
//
// SÉCURITÉ anti-énumération : réponse 200 générique que l'email existe ou non.
// On ne crée/n'envoie un token QUE si le compte existe.
import { NextResponse, type NextRequest } from "next/server";
import { getFirebaseAdminAuth } from "@/lib/server/firebaseAdmin";
import { createAuthActionToken } from "@/lib/server/authActionTokens";
import { sendResetEmail } from "@/lib/server/customAuthEmailService";
import { resolveAppBaseUrl } from "@/lib/server/appBaseUrl";
import { enforceRouteRateLimit } from "@/lib/server/rateLimit";

export const runtime = "nodejs";

type Body = { email?: unknown };

function isValidEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

export async function POST(request: NextRequest) {
  const rateLimited = enforceRouteRateLimit(request, {
    routeId: "api-auth-send-reset",
    maxRequests: 5,
    windowMs: 15 * 60_000,
  });
  if (rateLimited) return rateLimited;

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || !isValidEmail(email)) {
    return NextResponse.json({ error: "Format d'email invalide." }, { status: 400 });
  }

  // Réponse TOUJOURS générique (anti-énumération). On tente l'envoi seulement
  // si le compte existe ; toute absence/erreur est avalée silencieusement.
  try {
    const userRecord = await getFirebaseAdminAuth().getUserByEmail(email);
    const token = await createAuthActionToken({
      type: "reset_password",
      userId: userRecord.uid,
      email,
    });
    const baseUrl = resolveAppBaseUrl(request.headers.get("origin") ?? undefined);
    const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;
    await sendResetEmail({
      to: email,
      resetUrl,
      firstName: userRecord.displayName?.trim().split(/\s+/)[0],
    });
  } catch (error) {
    // auth/user-not-found → on ne révèle rien. Autre erreur → on log mais on
    // garde la réponse générique pour ne pas fuiter d'information.
    const code = (error as { code?: string }).code ?? "";
    if (code !== "auth/user-not-found") {
      console.warn("[send-reset] best-effort échoué:", error instanceof Error ? error.message : error);
    }
  }

  return NextResponse.json(
    { success: true, message: "Si un compte existe pour cet email, un lien de réinitialisation a été envoyé." },
    { status: 200 }
  );
}
