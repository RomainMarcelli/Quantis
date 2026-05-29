// File: app/api/cabinet/companies/[companyId]/route.ts
// Role: édition (PATCH) et retrait (DELETE) d'un dossier du portefeuille
// cabinet, depuis le drawer entreprise de /cabinet/portefeuille.
//
//   PATCH  : met à jour name / siren / sector / sizeCategory / financeLevel
//            sur le doc Company. Le cabinet n'est pas `ownerUserId` (c'est
//            le dirigeant après activation) → l'écriture client est interdite
//            par les règles Firestore, d'où cette route serveur (Admin SDK).
//   DELETE : archive la Company (status → "archived"). Soft-delete : elle
//            disparaît du portefeuille (filtré sur status=="active") sans
//            orpheliner les analyses/connexions rattachées par companyId.
//
// Auth : requireCompanyAccess valide les deux chemins (owner OU membre du
// cabinet propriétaire via firmId → firm.memberUserIds).

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { CompanyAccessError, requireCompanyAccess } from "@/services/auth/requireCompanyAccess";
import { archiveCompany, updateCompany } from "@/services/companies/companyStore";
import type { UpdateCompanyPatch } from "@/services/companies/types";

export const runtime = "nodejs";

const SIZE_CATEGORIES = ["<10", "10-49", "50-249", "250+"] as const;
const FINANCE_LEVELS = ["debutant", "intermediaire", "expert"] as const;

type Body = {
  name?: unknown;
  siren?: unknown;
  sector?: unknown;
  sizeCategory?: unknown;
  financeLevel?: unknown;
};

async function authorize(
  request: NextRequest,
  companyId: string
): Promise<{ userId: string } | NextResponse> {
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
  return { userId };
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ companyId: string }> }
) {
  const { companyId } = await context.params;
  const auth = await authorize(request, companyId);
  if (auth instanceof NextResponse) return auth;

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  // Construit le patch : `undefined` = champ absent (non touché),
  // `null` = effacement explicite (cf. updateCompany → FieldValue.delete()).
  // Typé en Record car `null` (delete) sort du type UpdateCompanyPatch
  // (string|undefined) mais est géré au runtime par updateCompany.
  const patch: Record<string, string | null> = {};

  if (typeof body.name === "string") {
    const name = body.name.trim();
    if (name.length < 2) {
      return NextResponse.json({ error: "Nom de l'entreprise requis (2 caractères min)." }, { status: 400 });
    }
    patch.name = name.slice(0, 200);
  }

  if (body.siren !== undefined) {
    const siren = typeof body.siren === "string" ? body.siren.replace(/\D/g, "").slice(0, 9) : "";
    patch.siren = siren || null;
  }

  if (body.sector !== undefined) {
    const sector = typeof body.sector === "string" ? body.sector.trim().slice(0, 80) : "";
    patch.sector = sector || null;
  }

  if (body.sizeCategory !== undefined) {
    if (typeof body.sizeCategory === "string" && (SIZE_CATEGORIES as readonly string[]).includes(body.sizeCategory)) {
      patch.sizeCategory = body.sizeCategory as (typeof SIZE_CATEGORIES)[number];
    } else if (!body.sizeCategory) {
      patch.sizeCategory = null;
    } else {
      return NextResponse.json({ error: "Taille d'entreprise invalide." }, { status: 400 });
    }
  }

  if (body.financeLevel !== undefined) {
    if (typeof body.financeLevel === "string" && (FINANCE_LEVELS as readonly string[]).includes(body.financeLevel)) {
      patch.financeLevel = body.financeLevel as (typeof FINANCE_LEVELS)[number];
    } else if (!body.financeLevel) {
      patch.financeLevel = null;
    } else {
      return NextResponse.json({ error: "Niveau finance invalide." }, { status: 400 });
    }
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "Aucun champ à mettre à jour." }, { status: 400 });
  }

  try {
    await updateCompany(companyId, patch as UpdateCompanyPatch);
    return NextResponse.json({ success: true, companyId }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: "Mise à jour échouée.", detail: error instanceof Error ? error.message : "unknown" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ companyId: string }> }
) {
  const { companyId } = await context.params;
  const auth = await authorize(request, companyId);
  if (auth instanceof NextResponse) return auth;

  try {
    await archiveCompany(companyId);
    return NextResponse.json({ success: true, companyId }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: "Suppression échouée.", detail: error instanceof Error ? error.message : "unknown" },
      { status: 500 }
    );
  }
}
