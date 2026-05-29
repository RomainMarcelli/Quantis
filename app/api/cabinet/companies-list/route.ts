// GET /api/cabinet/companies-list
// Endpoint léger : retourne UNIQUEMENT id + name + externalCompanyName
// des dossiers d'un firm_member. Pas de KPIs, pas de mapping, pas
// d'analyses. Utilisé par CompanySelector (dropdown header) pour ne
// pas attendre les 60+ round-trips Firestore de /api/cabinet/portefeuille
// alors qu'on a juste besoin de la liste des dossiers.
//
// Sécurité identique : firm_member + appartenance au cabinet vérifiée.

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { getFirm } from "@/services/companies/firmStore";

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

  // 1. Vérifie firm_member + firmId.
  const userSnap = await db.collection("users").doc(userId).get();
  const userData = userSnap.exists ? userSnap.data() ?? {} : {};
  if (userData.accountType !== "firm_member") {
    return NextResponse.json(
      { error: "Accès réservé aux comptes cabinet." },
      { status: 403 }
    );
  }
  const firmId = userData.firmId as string | undefined;
  if (!firmId) {
    return NextResponse.json(
      { error: "Aucun cabinet rattaché à votre compte." },
      { status: 404 }
    );
  }
  const firm = await getFirm(firmId);
  if (!firm || !firm.memberUserIds.includes(userId)) {
    return NextResponse.json(
      { error: "Vous n'êtes pas membre de ce cabinet." },
      { status: 403 }
    );
  }

  // 2. Une seule query Firestore — pas d'enrichissement KPIs.
  const companiesSnap = await db
    .collection("companies")
    .where("firmId", "==", firmId)
    .where("status", "==", "active")
    .get();

  const dossiers = companiesSnap.docs.map((d) => {
    const data = d.data();
    return {
      companyId: d.id,
      name: String(data.name ?? "Sans nom"),
      externalCompanyName: typeof data.externalCompanyName === "string"
        ? data.externalCompanyName
        : null,
    };
  });

  return NextResponse.json({
    firm: { firmId: firm.firmId, name: firm.name },
    dossiers,
  });
}
