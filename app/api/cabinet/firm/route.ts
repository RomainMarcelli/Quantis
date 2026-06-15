// GET  /api/cabinet/firm  → renvoie { firmId, name } du cabinet de l'utilisateur.
// PATCH /api/cabinet/firm  → met à jour le nom (raison sociale) du cabinet.
//
// Utilisé par la page Profil (mode cabinet / firm_member) : le « Nom du
// cabinet » vit sur firms/{firmId}.name (pas sur users/{uid}), donc on le
// lit/écrit via cette route. Seul l'OWNER du cabinet peut le renommer.
//
// Auth : Bearer Firebase ID token requis. Le firmId est résolu depuis
// users/{uid}.firmId (jamais fourni par le client → pas d'usurpation).

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { getFirm, updateFirm } from "@/services/companies/firmStore";

export const runtime = "nodejs";

async function resolveFirmId(userId: string): Promise<string | null> {
  const db = getFirebaseAdminFirestore();
  const snap = await db.collection("users").doc(userId).get();
  if (!snap.exists) return null;
  const firmId = snap.data()?.firmId;
  return typeof firmId === "string" && firmId.length > 0 ? firmId : null;
}

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const firmId = await resolveFirmId(userId);
  if (!firmId) {
    return NextResponse.json({ error: "Aucun cabinet associé à ce compte." }, { status: 404 });
  }
  const firm = await getFirm(firmId);
  if (!firm) {
    return NextResponse.json({ error: "Cabinet introuvable." }, { status: 404 });
  }
  return NextResponse.json({ firmId: firm.firmId, name: firm.name });
}

export async function PATCH(request: NextRequest) {
  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  let body: { name?: unknown };
  try {
    body = (await request.json()) as { name?: unknown };
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 2) {
    return NextResponse.json({ error: "Nom du cabinet trop court (min 2)." }, { status: 400 });
  }
  if (name.length > 120) {
    return NextResponse.json({ error: "Nom du cabinet trop long (max 120)." }, { status: 400 });
  }

  const firmId = await resolveFirmId(userId);
  if (!firmId) {
    return NextResponse.json({ error: "Aucun cabinet associé à ce compte." }, { status: 404 });
  }
  const firm = await getFirm(firmId);
  if (!firm) {
    return NextResponse.json({ error: "Cabinet introuvable." }, { status: 404 });
  }
  // Seul l'owner du cabinet peut renommer (les autres membres sont en lecture).
  if (firm.ownerUserId !== userId) {
    return NextResponse.json(
      { error: "Seul le propriétaire du cabinet peut modifier son nom." },
      { status: 403 }
    );
  }

  try {
    await updateFirm(firmId, { name });
    return NextResponse.json({ firmId, name });
  } catch (error) {
    return NextResponse.json(
      { error: "Échec de la mise à jour du cabinet.", detail: error instanceof Error ? error.message : "unknown" },
      { status: 500 }
    );
  }
}
