// File: app/api/cabinet/landing-target/route.ts
// Role: endpoint léger appelé par EntryRedirect au moment du login pour
// décider si on amène un firm_member directement sur /synthese (cas où une
// Company du cabinet a déjà des analyses) ou sur le portefeuille (cas vide).
//
// Réservé aux firm_member. Renvoie un payload minimal :
//   { recentCompanyId: string | null, hasAnyAnalysis: boolean }
// Le client décide alors :
//   - recentCompanyId non null  → écrit `vyzor:activeCompanyId` + push /synthese
//   - sinon                     → push /cabinet/portefeuille
//
// Garde-fou multi-tenant : la résolution se fait via le firmId du user authentifié,
// jamais via un paramètre client. Les Companies hors cabinet sont invisibles.

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { resolveFirmLandingTarget } from "@/services/cabinet/firmLandingResolver";

export const runtime = "nodejs";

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

  const db = getFirebaseAdminFirestore();

  const userDoc = await db.collection("users").doc(userId).get();
  const userData = userDoc.exists ? userDoc.data() ?? {} : {};
  const accountType = (userData.accountType as string | undefined) ?? null;
  if (accountType !== "firm_member") {
    // Réservé au cabinet — pour un company_owner, /synthese est déjà la destination
    // par défaut, l'endpoint n'a pas de raison d'être appelé.
    return NextResponse.json(
      { error: "Accès réservé aux comptes cabinet (firm_member)." },
      { status: 403 }
    );
  }
  const firmId = (userData.firmId as string | undefined) ?? null;
  if (!firmId) {
    // Cabinet pas encore créé (setup en cours) → pas d'analyses encore.
    return NextResponse.json({ recentCompanyId: null, hasAnyAnalysis: false });
  }

  const target = await resolveFirmLandingTarget(db, firmId);
  return NextResponse.json({
    recentCompanyId: target.recentCompanyId,
    hasAnyAnalysis: target.hasAnyAnalysis,
  });
}
