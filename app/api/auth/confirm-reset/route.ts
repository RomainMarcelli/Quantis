// app/api/auth/confirm-reset/route.ts
// Applique le nouveau mot de passe à partir du token maison (depuis la page
// /reset-password). Pas d'auth requise : le token EST le secret. Valide +
// consomme le token (usage unique atomique), met à jour le mot de passe via
// Admin SDK, et révoque les refresh tokens existants (déconnexion des sessions).
import { NextResponse, type NextRequest } from "next/server";
import { getFirebaseAdminAuth } from "@/lib/server/firebaseAdmin";
import { consumeAuthActionToken } from "@/lib/server/authActionTokens";
import { getPasswordValidationError } from "@/lib/auth/passwordPolicy";

export const runtime = "nodejs";

type Body = { token?: unknown; newPassword?: unknown };

export async function POST(request: NextRequest) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const token = typeof body.token === "string" ? body.token.trim() : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  if (!token) return NextResponse.json({ error: "Token manquant." }, { status: 400 });
  // Politique PARTAGÉE (12 car. + maj/min/chiffre/spécial) — même règle que
  // l'inscription cabinet/entreprise et la page reset côté client. Évite qu'un
  // appel direct passe avec un mot de passe faible de 8 caractères.
  const passwordError = getPasswordValidationError(newPassword);
  if (passwordError) {
    return NextResponse.json({ error: passwordError }, { status: 400 });
  }

  const result = await consumeAuthActionToken({ token, expectedType: "reset_password" });
  if (!result.ok) {
    const status = result.reason === "expired" ? 410 : result.reason === "used" ? 409 : 400;
    const message =
      result.reason === "expired"
        ? "Ce lien de réinitialisation a expiré."
        : result.reason === "used"
          ? "Ce lien de réinitialisation a déjà été utilisé."
          : "Lien de réinitialisation invalide.";
    return NextResponse.json({ error: message, reason: result.reason }, { status });
  }

  try {
    const auth = getFirebaseAdminAuth();
    await auth.updateUser(result.userId, { password: newPassword });
    // Révoque les sessions existantes : un reset doit invalider les anciens
    // jetons (cas compte compromis).
    await auth.revokeRefreshTokens(result.userId);
  } catch (error) {
    console.error("[confirm-reset] updateUser échoué:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Réinitialisation impossible. Réessayez." }, { status: 500 });
  }

  return NextResponse.json({ success: true }, { status: 200 });
}
