// app/api/auth/confirm-verification/route.ts
// Confirme la vérification d'email à partir du token maison (cliqué depuis
// l'email). Pas d'auth requise : le token EST le secret. Valide + consomme le
// token (usage unique atomique) puis marque l'email vérifié via Admin SDK.
import { NextResponse, type NextRequest } from "next/server";
import { getFirebaseAdminAuth } from "@/lib/server/firebaseAdmin";
import { consumeAuthActionToken } from "@/lib/server/authActionTokens";

export const runtime = "nodejs";

type Body = { token?: unknown };

export async function POST(request: NextRequest) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) return NextResponse.json({ error: "Token manquant." }, { status: 400 });

  const result = await consumeAuthActionToken({ token, expectedType: "verify_email" });
  if (!result.ok) {
    const status = result.reason === "expired" ? 410 : result.reason === "used" ? 409 : 400;
    const message =
      result.reason === "expired"
        ? "Ce lien de vérification a expiré."
        : result.reason === "used"
          ? "Ce lien de vérification a déjà été utilisé."
          : "Lien de vérification invalide.";
    return NextResponse.json({ error: message, reason: result.reason }, { status });
  }

  try {
    await getFirebaseAdminAuth().updateUser(result.userId, { emailVerified: true });
  } catch (error) {
    console.error("[confirm-verification] updateUser échoué:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Vérification impossible. Réessayez." }, { status: 500 });
  }

  return NextResponse.json({ success: true, email: result.email }, { status: 200 });
}
