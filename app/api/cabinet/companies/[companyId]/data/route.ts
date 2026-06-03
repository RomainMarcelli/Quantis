// File: app/api/cabinet/companies/[companyId]/data/route.ts
// Role: étape 2 du retrait — suppression DÉFINITIVE des analyses + dossiers
// d'une Company. Irréversible. Appelée APRÈS l'archivage (étape 1) si
// l'utilisateur confirme.
//
// Sécurité :
//   - Auth obligatoire (Bearer token Firebase).
//   - requireCompanyAccess(userId, companyId) : seuls l'owner ou un membre
//     du cabinet propriétaire peuvent purger les données.
//   - Scope strict via `purgeCompanyData` : filtrage Firestore sur
//     `companyId == params.companyId` UNIQUEMENT. Aucune entité d'une
//     autre entreprise ne peut être impactée.

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { CompanyAccessError, requireCompanyAccess } from "@/services/auth/requireCompanyAccess";
import { purgeCompanyData } from "@/services/companies/companyDataPurge";

export const runtime = "nodejs";

export async function DELETE(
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

  try {
    const result = await purgeCompanyData({ companyId });
    return NextResponse.json({ success: true, companyId, ...result }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      {
        error: "Suppression des données échouée.",
        detail: error instanceof Error ? error.message : "unknown",
      },
      { status: 500 }
    );
  }
}
