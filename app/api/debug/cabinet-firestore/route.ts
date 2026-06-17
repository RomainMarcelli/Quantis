// GET /api/debug/cabinet-firestore
// Endpoint diagnostic complet pour identifier où ça coince entre OAuth
// Pennylane Firm et l'affichage du portefeuille :
//   1. user doc (firmId, accountType, invitedByFirmId)
//   2. firm doc (memberUserIds)
//   3. connections Pennylane récentes du user
//   4. connection_companies mappings (avec isActive)
//   5. companies du user
//
// Auth Firebase Bearer requise. Pas de gating supplémentaire — info safe
// (pas de tokens chiffrés, pas de PII tierce).

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { blockDebugRouteInProduction } from "@/lib/server/debugRouteGuard";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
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

  // 1. user doc
  const userSnap = await db.collection("users").doc(userId).get();
  const userData = userSnap.exists ? userSnap.data() ?? {} : null;
  const firmId = userData?.firmId as string | undefined;

  // 2. firm doc
  let firmData: unknown = null;
  if (firmId) {
    const firmSnap = await db.collection("firms").doc(firmId).get();
    firmData = firmSnap.exists ? { id: firmSnap.id, ...firmSnap.data() } : null;
  }

  // 3. connections Pennylane du user (récentes en premier)
  const connSnap = await db
    .collection("connections")
    .where("userId", "==", userId)
    .where("provider", "==", "pennylane")
    .get();
  const connections = connSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      providerSub: data.providerSub,
      status: data.status,
      authMode: data.authMode,
      tokenPreview: data.tokenPreview,
      externalCompanyId: data.externalCompanyId,
      externalFirmId: data.externalFirmId,
      companyId: data.companyId,
      createdAt: data.createdAt,
      lastSyncAt: data.lastSyncAt,
      lastSyncStatus: data.lastSyncStatus,
      lastSyncError: data.lastSyncError,
    };
  });

  // 4. mappings (toutes connections, active et inactive)
  const mappingsSnap = await db
    .collection("connection_companies")
    .where("userId", "==", userId)
    .get();
  const mappings = mappingsSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Record<string, unknown>),
  }));

  // 5. companies du user (le schéma Company utilise ownerUserId, pas userId).
  const companiesSnap = await db
    .collection("companies")
    .where("ownerUserId", "==", userId)
    .get();
  const companies = companiesSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Record<string, unknown>),
  }));

  // 6. analyses du user (pour diagnostic Excel/cockpit) — on retourne
  //    uniquement les champs identifiants (pas les KPIs/raw data) pour
  //    pouvoir voir d'un coup d'œil si chaque analyse a son companyId set.
  const analysesSnap = await db
    .collection("analyses")
    .where("userId", "==", userId)
    .get();
  const analyses = analysesSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      companyId: data.companyId,
      folderName: data.folderName,
      createdAt: data.createdAt,
      fiscalYear: data.fiscalYear,
      // Source de l'analyse (upload / FEC / pennylane / etc.)
      provider: data.sourceMetadata?.provider ?? null,
    };
  });

  // Diagnostic spécifique Excel/cockpit : pour chaque company, on liste
  // les analyses qui l'ont en companyId, et celles "orphelines" (sans
  // companyId) qui ne s'afficheront jamais dans le cockpit du dossier.
  const companiesWithAnalyses = companies.map((c) => {
    const linked = analyses.filter((a) => a.companyId === c.id);
    return {
      companyId: c.id,
      companyName: (c as { name?: string }).name,
      analysesCount: linked.length,
      analysisIds: linked.map((a) => a.id),
    };
  });
  const orphanAnalyses = analyses.filter(
    (a) => !a.companyId || typeof a.companyId !== "string" || a.companyId.length === 0
  );

  return NextResponse.json({
    userId,
    user: userData,
    firm: firmData,
    diagnostic: {
      hasFirmId: !!firmId,
      firmExists: !!firmData,
      userIsFirmMember:
        firmData && typeof firmData === "object" && "memberUserIds" in firmData
          ? Array.isArray((firmData as { memberUserIds?: unknown }).memberUserIds) &&
            ((firmData as { memberUserIds: unknown[] }).memberUserIds as string[]).includes(userId)
          : null,
      connectionsCount: connections.length,
      mappingsCount: mappings.length,
      mappingsActiveCount: mappings.filter((m) => (m as { isActive?: boolean }).isActive === true)
        .length,
      companiesCount: companies.length,
      analysesCount: analyses.length,
      orphanAnalysesCount: orphanAnalyses.length,
    },
    connections,
    mappings,
    companies,
    analyses,
    // Vue agrégée company → analyses (pour identifier les Excel companies
    // sans analyse rattachée).
    companies_analyses: companiesWithAnalyses,
    orphan_analyses: orphanAnalyses,
  });
}
