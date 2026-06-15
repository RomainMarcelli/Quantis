// File: app/api/cabinet/companies/[companyId]/access/route.ts
// Role: RÉACTIVER l'accès d'une entreprise par le cabinet (acceptation d'une
// demande de réactivation).
//   POST { action: "reactivate" }
//
// La SUSPENSION ne se fait plus ici : elle est déclenchée par le RETRAIT du
// portefeuille (DELETE /api/cabinet/companies/[id]). Cette route ne sert qu'à
// la RÉACTIVATION : status → "active", le dossier RÉAPPARAÎT dans le portefeuille
// et l'entreprise n'est plus bloquée. Les métadonnées de suspension + la demande
// (lastReactivationRequestAt) sont effacées.
//
// Action CABINET uniquement : requireCompanyAccess valide l'appartenance au
// cabinet propriétaire + accountType === firm_member.

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { CompanyAccessError, requireCompanyAccess } from "@/services/auth/requireCompanyAccess";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { reactivateCompany } from "@/services/companies/companyStore";

export const runtime = "nodejs";

type Body = { action?: unknown };

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ companyId: string }> }
) {
  const { companyId } = await context.params;

  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
  try {
    await requireCompanyAccess(userId, companyId);
  } catch (error) {
    if (error instanceof CompanyAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  // Réservé au cabinet (firm_member) — pas à l'entreprise propriétaire.
  const db = getFirebaseAdminFirestore();
  const userDoc = await db.collection("users").doc(userId).get();
  if ((userDoc.data()?.accountType as string | undefined) !== "firm_member") {
    return NextResponse.json({ error: "Réservé aux comptes cabinet." }, { status: 403 });
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  if (body.action !== "reactivate") {
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  }

  try {
    await reactivateCompany(companyId);
    return NextResponse.json({ success: true, status: "active" }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: "Action impossible.", detail: error instanceof Error ? error.message : "unknown" },
      { status: 500 }
    );
  }
}
