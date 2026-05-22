// File: app/api/companies/create/route.ts
// Role: création de la première Company d'un dirigeant (company_owner).
//
// Distinct de /api/cabinet/companies/create (firm_member). Appelé par la
// page d'onboarding /onboarding/entreprise quand un dirigeant fraîchement
// inscrit n'a encore aucune Company en base — sinon `resolveCompanyContext`
// throw une 404 dès qu'il tente d'atteindre /synthese.
//
// Idempotence : si l'user a déjà une Company active, on retourne la première
// avec `alreadyExisted: true` au lieu d'en créer une seconde. Le front peut
// ainsi router vers /synthese sans risque de doublon.

import { NextResponse, type NextRequest } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import {
  createCompany,
  listCompaniesForUser,
} from "@/services/companies/companyStore";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import type { CompanySource } from "@/services/companies/types";

export const runtime = "nodejs";

type Body = {
  name?: unknown;
  siren?: unknown;
  source?: unknown;
};

const ALLOWED_SOURCES: ReadonlySet<CompanySource> = new Set<CompanySource>([
  "manual",
  "pennylane_manual",
  "pennylane_oauth",
  "myu",
  "fec",
  "bridge",
]);

function resolveSource(raw: unknown): CompanySource {
  if (typeof raw === "string" && ALLOWED_SOURCES.has(raw as CompanySource)) {
    return raw as CompanySource;
  }
  return "manual";
}

export async function POST(request: NextRequest) {
  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return NextResponse.json({ error: "Nom de l'entreprise requis." }, { status: 400 });
  }
  if (name.length > 120) {
    return NextResponse.json({ error: "Nom trop long (max 120)." }, { status: 400 });
  }

  const sirenRaw = typeof body.siren === "string" ? body.siren.replace(/\D/g, "") : "";
  if (sirenRaw && sirenRaw.length !== 9) {
    return NextResponse.json(
      { error: "SIREN invalide (9 chiffres attendus)." },
      { status: 400 }
    );
  }
  const siren = sirenRaw || undefined;
  const source = resolveSource(body.source);

  // Vérifie que l'user n'est pas firm_member — cette route est réservée aux
  // dirigeants (company_owner). Un user sans `accountType` est traité comme
  // company_owner (fallback historique côté front).
  const db = getFirebaseAdminFirestore();
  const userDoc = await db.collection("users").doc(userId).get();
  const userData = userDoc.exists ? userDoc.data() ?? {} : {};
  const accountType = (userData.accountType as string | undefined) ?? ACCOUNT_TYPES.COMPANY_OWNER;
  if (accountType === ACCOUNT_TYPES.FIRM_MEMBER) {
    return NextResponse.json(
      { error: "Cette route est réservée aux dirigeants. Utilisez /api/cabinet/companies/create." },
      { status: 403 }
    );
  }

  // Idempotence : si l'user a déjà une Company active, on retourne la 1re
  // sans en créer une nouvelle (évite les doublons en cas de double-click
  // ou de re-soumission accidentelle).
  const existing = await listCompaniesForUser(userId);
  if (existing.length > 0) {
    const first = existing[0]!;
    return NextResponse.json(
      { companyId: first.id, name: first.name, alreadyExisted: true },
      { status: 200 }
    );
  }

  try {
    const company = await createCompany({
      ownerUserId: userId,
      name,
      siren,
      source,
      status: "active",
      createdAtOverride: Timestamp.now(),
    });
    return NextResponse.json(
      { companyId: company.id, name: company.name, alreadyExisted: false },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: "Création de l'entreprise échouée.",
        detail: error instanceof Error ? error.message : "unknown",
      },
      { status: 500 }
    );
  }
}
