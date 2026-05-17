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

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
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

  // 5. companies du user
  const companiesSnap = await db
    .collection("companies")
    .where("userId", "==", userId)
    .get();
  const companies = companiesSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Record<string, unknown>),
  }));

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
    },
    connections,
    mappings,
    companies,
  });
}
