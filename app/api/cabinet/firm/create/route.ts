// POST /api/cabinet/firm/create
// Crée une Firm pour l'user authentifié + le passe en firm_member, de façon
// ATOMIQUE (fix D refonte onboarding) : la Firm et le users/{uid}.accountType
// sont écrits dans un seul batch → jamais de compte incohérent (Firm sans
// accountType, ou inverse). En cas d'échec, rien n'est écrit et la route
// renvoie une erreur que l'UI signup affiche (utilisateur bloqué, pas de
// continuation silencieuse).
//
// Appelée après le self-signup (parcours cabinet). Le firmId créé permet
// ensuite de connecter Pennylane Firm depuis « Ajouter une entreprise ».

import { NextResponse, type NextRequest } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import { createAuthActionToken } from "@/lib/server/authActionTokens";
import { sendVerifyEmail } from "@/lib/server/customAuthEmailService";
import { resolveAppBaseUrl } from "@/lib/server/appBaseUrl";
import { validatePassword } from "@/lib/auth/passwordPolicy";

export const runtime = "nodejs";

type CreateFirmBody = {
  name?: unknown;
  // Transmis par le parcours signup (VyzorSignupPage) pour une validation
  // serveur de la politique de mot de passe. Optionnel : l'auto-réparation
  // (user déjà authentifié) ne l'envoie pas.
  password?: unknown;
};

export async function POST(request: NextRequest) {
  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  let body: CreateFirmBody;
  try {
    body = (await request.json()) as CreateFirmBody;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return NextResponse.json({ error: "Nom du cabinet requis." }, { status: 400 });
  }
  if (name.length > 120) {
    return NextResponse.json({ error: "Nom du cabinet trop long (max 120)." }, { status: 400 });
  }

  // Defense-in-depth : si le client transmet le mot de passe (parcours signup),
  // le serveur applique la MÊME politique forte que le client → un mot de passe
  // faible ne peut pas provisionner le cabinet. Le mot de passe n'est ni
  // journalisé ni stocké. L'auto-réparation (user déjà authentifié, sans mot de
  // passe en main) n'en envoie pas → pas de blocage de ce chemin.
  const password = typeof body.password === "string" ? body.password : null;
  if (password !== null && !validatePassword(password).valid) {
    return NextResponse.json(
      {
        error:
          "Mot de passe trop faible : 12 caractères minimum, avec majuscule, minuscule, chiffre et caractère spécial.",
      },
      { status: 400 }
    );
  }

  try {
    const db = getFirebaseAdminFirestore();
    const now = Timestamp.now();
    const firmRef = db.collection("firms").doc();

    // Écriture ATOMIQUE : Firm + bascule du profil en firm_member dans un seul
    // batch. Soit les deux réussissent, soit aucun → pas d'état incohérent.
    const batch = db.batch();
    batch.set(firmRef, {
      name,
      ownerUserId: userId,
      memberUserIds: [userId],
      createdAt: now,
      updatedAt: now,
    });
    batch.set(
      db.collection("users").doc(userId),
      {
        accountType: ACCOUNT_TYPES.FIRM_MEMBER,
        firmId: firmRef.id,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    await batch.commit();

    // Email de vérification (niveau 2) — envoyé SERVER-SIDE pour être à l'abri
    // des courses de navigation client (le AccountTypeGuard peut rediriger
    // /register juste après register(), avant que le client ait pu appeler
    // send-verification). Best-effort + uniquement si l'email n'est pas déjà
    // vérifié (→ vrai nouveau signup, pas une self-réparation d'un compte
    // existant déjà vérifié).
    try {
      const auth = getFirebaseAdminAuth();
      const userRecord = await auth.getUser(userId);
      const email = userRecord.email?.trim().toLowerCase();
      if (email && !userRecord.emailVerified) {
        const token = await createAuthActionToken({ type: "verify_email", userId, email });
        const baseUrl = resolveAppBaseUrl(request.headers.get("origin") ?? undefined);
        await sendVerifyEmail({
          to: email,
          verifyUrl: `${baseUrl}/verify-email?token=${encodeURIComponent(token)}`,
          firstName: userRecord.displayName?.trim().split(/\s+/)[0],
        });
      }
    } catch (err) {
      console.warn(
        "[firm/create] envoi email de vérification échoué (best-effort):",
        err instanceof Error ? err.message : err
      );
    }

    return NextResponse.json({ firmId: firmRef.id, name }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      {
        error: "Échec de la création du cabinet.",
        detail: error instanceof Error ? error.message : "unknown",
      },
      { status: 500 }
    );
  }
}
