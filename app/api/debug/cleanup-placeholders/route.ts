// POST /api/debug/cleanup-placeholders
// Archive les Companies "placeholder" créées par le callback OAuth Firm
// AVANT le fix base URL /api/external/firm/v1/ (17/05/2026).
//
// Quand fetchFirmCompaniesWithToken retournait [] (parce qu'on tapait
// /api/external/v2/companies → 404), le callback créait quand même une
// Company "représentative" avec externalCompanyId = "firm-XXXXXX" pour
// que la Connection ne soit pas orpheline (cf. callback/route.ts).
//
// Maintenant que la base URL est corrigée, ces placeholders ne se
// recréent plus. Cet endpoint archive ceux qui existent encore (les
// passe à status="archived" — le portefeuille les filtre out).
//
// Critère strict pour éviter de toucher aux Companies réelles :
//   source === "pennylane_oauth"
//   AND externalCompanyId match /^firm-[A-Za-z0-9_-]{6}$/
//   AND name === "Dossier firm-XXXXXX"  (le name auto-généré du callback)
//
// Réversible : changement de status uniquement, aucune donnée perdue.
// Si une vraie company avait un id de cette forme (très improbable
// vu le pattern), le user pourrait la réactiver via Firestore console.

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { blockDebugRouteInProduction } from "@/lib/server/debugRouteGuard";
import { Timestamp } from "firebase-admin/firestore";

export const runtime = "nodejs";

const PLACEHOLDER_EXTERNAL_ID = /^firm-[A-Za-z0-9_-]{6}$/;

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

  // Récupère toutes les Companies du user actuellement actives.
  const companiesSnap = await db
    .collection("companies")
    .where("ownerUserId", "==", userId)
    .where("status", "==", "active")
    .get();

  const toArchive: Array<{ id: string; name: string; externalCompanyId: string }> = [];
  for (const doc of companiesSnap.docs) {
    const data = doc.data();
    const source = data.source;
    const externalCompanyId = data.externalCompanyId;
    const name = data.name;

    if (source !== "pennylane_oauth") continue;
    if (typeof externalCompanyId !== "string") continue;
    if (!PLACEHOLDER_EXTERNAL_ID.test(externalCompanyId)) continue;
    // Garde-fou : le name doit aussi suivre le pattern "Dossier firm-XXX"
    // (cf. companyMatching.ts ligne 102 : `Dossier ${externalCompanyId}` si pas de name).
    if (typeof name !== "string" || !name.startsWith("Dossier firm-")) continue;

    toArchive.push({ id: doc.id, name, externalCompanyId });
  }

  const now = Timestamp.now();
  const batch = db.batch();
  for (const c of toArchive) {
    batch.update(db.collection("companies").doc(c.id), {
      status: "archived",
      updatedAt: now,
    });
  }
  if (toArchive.length > 0) {
    await batch.commit();
  }

  return NextResponse.json({
    archivedCount: toArchive.length,
    archived: toArchive,
  });
}
