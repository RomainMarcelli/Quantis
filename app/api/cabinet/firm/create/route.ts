// POST /api/cabinet/firm/create
// Crée une Firm pour l'user authentifié + le passe en firm_member, de façon
// ATOMIQUE (fix D refonte onboarding) : la Firm et le users/{uid}.accountType
// sont écrits dans un seul batch → jamais de compte incohérent (Firm sans
// accountType, ou inverse). En cas d'échec, rien n'est écrit et la route
// renvoie une erreur que l'UI signup affiche (utilisateur bloqué, pas de
// continuation silencieuse).
//
// Appelée après le self-signup (parcours cabinet). Le firmId créé permet
// ensuite /cabinet/onboarding/connect → OAuth Pennylane Firm → portefeuille.

import { NextResponse, type NextRequest } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export const runtime = "nodejs";

type CreateFirmBody = {
  name?: unknown;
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
