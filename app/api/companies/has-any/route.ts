// File: app/api/companies/has-any/route.ts
// Role: endpoint léger qui répond "l'user courant a-t-il au moins une
// Company active ?". Utilisé par le guard front (EntryRedirect /
// onboarding) pour décider entre /synthese et /onboarding/entreprise SANS
// charger toute la liste Companies côté client.

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { listCompaniesForUser } from "@/services/companies/companyStore";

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

  const companies = await listCompaniesForUser(userId);
  return NextResponse.json(
    { hasCompany: companies.length > 0, count: companies.length },
    { status: 200 }
  );
}
