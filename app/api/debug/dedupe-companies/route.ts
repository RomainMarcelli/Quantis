// POST /api/debug/dedupe-companies
// Dédoublonne les Companies du user authentifié quand plusieurs entrées
// actives partagent le MÊME externalCompanyId (cas typique : cycles OAuth
// Firm successifs qui ont créé N entrées "A&A" pour ext 23247085).
//
// Règle : pour chaque groupe en doublon, garde l'entrée qui a au moins
// une analyse rattachée (la plus récente si plusieurs). Les autres
// passent à status="archived" — réversible, aucune donnée perdue.
//
// Si aucune n'a d'analyse, garde la plus récente.

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { blockDebugRouteInProduction } from "@/lib/server/debugRouteGuard";
import { Timestamp } from "firebase-admin/firestore";

export const runtime = "nodejs";

type CompanyDoc = {
  id: string;
  name?: string;
  externalCompanyId?: string;
  createdAt?: { _seconds?: number; seconds?: number } | string;
};

function toMillis(value: CompanyDoc["createdAt"]): number {
  if (!value) return 0;
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : 0;
  }
  const sec = value._seconds ?? value.seconds ?? 0;
  return sec * 1000;
}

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

  // 1. Companies actives du user.
  const companiesSnap = await db
    .collection("companies")
    .where("ownerUserId", "==", userId)
    .where("status", "==", "active")
    .get();

  // 2. Groupe par externalCompanyId (skip ceux sans externalCompanyId).
  const groups = new Map<string, CompanyDoc[]>();
  for (const doc of companiesSnap.docs) {
    const data = doc.data() as CompanyDoc;
    const ext = data.externalCompanyId;
    if (!ext) continue;
    const list = groups.get(ext) ?? [];
    list.push({ ...data, id: doc.id });
    groups.set(ext, list);
  }

  // 3. Comptabilise les analyses par companyId (en une requête).
  const analysesSnap = await db
    .collection("analyses")
    .where("userId", "==", userId)
    .get();
  const analysesByCompanyId = new Map<string, number>();
  for (const doc of analysesSnap.docs) {
    const cid = doc.data().companyId as string | undefined;
    if (!cid) continue;
    analysesByCompanyId.set(cid, (analysesByCompanyId.get(cid) ?? 0) + 1);
  }

  // 4. Pour chaque groupe en doublon : pick le "winner", archive les autres.
  const toArchive: Array<{ id: string; name: string; externalCompanyId: string; reason: string }> = [];
  const kept: Array<{ id: string; name: string; externalCompanyId: string; analyses: number }> = [];

  for (const [ext, list] of groups) {
    if (list.length <= 1) continue; // pas de doublon

    // Tri : analyses desc, puis createdAt desc.
    const sorted = [...list].sort((a, b) => {
      const aAn = analysesByCompanyId.get(a.id) ?? 0;
      const bAn = analysesByCompanyId.get(b.id) ?? 0;
      if (aAn !== bAn) return bAn - aAn;
      return toMillis(b.createdAt) - toMillis(a.createdAt);
    });

    const winner = sorted[0]!;
    kept.push({
      id: winner.id,
      name: winner.name ?? "—",
      externalCompanyId: ext,
      analyses: analysesByCompanyId.get(winner.id) ?? 0,
    });

    for (const losers of sorted.slice(1)) {
      toArchive.push({
        id: losers.id,
        name: losers.name ?? "—",
        externalCompanyId: ext,
        reason: `doublon de ${winner.id} (analyses: ${analysesByCompanyId.get(losers.id) ?? 0})`,
      });
    }
  }

  // 5. Batch update.
  if (toArchive.length > 0) {
    const now = Timestamp.now();
    const batch = db.batch();
    for (const c of toArchive) {
      batch.update(db.collection("companies").doc(c.id), {
        status: "archived",
        updatedAt: now,
      });
    }
    await batch.commit();
  }

  return NextResponse.json({
    archivedCount: toArchive.length,
    keptCount: kept.length,
    archived: toArchive,
    kept,
  });
}
