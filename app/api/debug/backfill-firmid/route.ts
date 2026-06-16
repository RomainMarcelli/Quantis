// POST /api/debug/backfill-firmid
// Migration one-shot : parcourt les Companies du user et patche firmId
// quand il est manquant. Utile pour fixer les Companies créées AVANT le
// fix 17/05/2026 qui propage le firmId via le callback OAuth Firm.
//
// Sans firmId, la Company n'apparaît pas dans /api/cabinet/portefeuille
// (qui filtre sur firmId). Cet endpoint permet de valider le fix sans
// devoir refaire un OAuth bout-en-bout (impossible en localhost car
// Pennylane whitelist uniquement https://app.vyzor.fr).

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { blockDebugRouteInProduction } from "@/lib/server/debugRouteGuard";
import { Timestamp } from "firebase-admin/firestore";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const blocked = blockDebugRouteInProduction();
  if (blocked) return blocked;

  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const db = getFirebaseAdminFirestore();

  // 1. Récupère le firmId du user.
  const userSnap = await db.collection("users").doc(userId).get();
  const firmId = userSnap.exists ? (userSnap.data()?.firmId as string | undefined) : undefined;
  if (!firmId) {
    return NextResponse.json(
      { error: "Aucun firmId sur votre user — vous n'êtes pas firm_member." },
      { status: 400 }
    );
  }

  // 2. Trouve les Companies dont l'ownerUserId === userId mais sans firmId set.
  const companiesSnap = await db
    .collection("companies")
    .where("ownerUserId", "==", userId)
    .get();

  const toPatch: Array<{ id: string; name: string; source: string }> = [];
  for (const doc of companiesSnap.docs) {
    const data = doc.data();
    const existingFirmId = data.firmId;
    if (typeof existingFirmId === "string" && existingFirmId.length > 0) continue;
    toPatch.push({
      id: doc.id,
      name: String(data.name ?? "?"),
      source: String(data.source ?? "?"),
    });
  }

  // 3. Batch update.
  const now = Timestamp.now();
  const batch = db.batch();
  for (const c of toPatch) {
    batch.update(db.collection("companies").doc(c.id), { firmId, updatedAt: now });
  }
  if (toPatch.length > 0) {
    await batch.commit();
  }

  return NextResponse.json({
    firmId,
    patchedCount: toPatch.length,
    patched: toPatch,
  });
}
