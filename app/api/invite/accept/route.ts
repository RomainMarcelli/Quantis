// File: app/api/invite/accept/route.ts
// Role: l'user (authentifié, fraîchement signupé via /invite/[token])
// accepte l'invitation. On crée le profil users/{uid} en company_owner
// rattaché à la Company invitée, on met à jour Company.ownerUserId, puis
// on marque l'invitation comme acceptée.

import { NextResponse, type NextRequest } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";

export const runtime = "nodejs";

type Body = {
  token?: unknown;
  // Champs Company édités par le dirigeant à l'activation — écrasent les
  // valeurs posées par le cabinet (source unique).
  company?: {
    name?: unknown;
    sector?: unknown;
    sizeCategory?: unknown;
    financeLevel?: unknown;
  };
};

const SIZE_CATEGORIES = ["<10", "10-49", "50-249", "250+"] as const;
const FINANCE_LEVELS = ["debutant", "intermediaire", "expert"] as const;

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
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) return NextResponse.json({ error: "token requis." }, { status: 400 });

  const db = getFirebaseAdminFirestore();
  const inviteRef = db.collection("invitations").doc(token);
  const inviteSnap = await inviteRef.get();
  if (!inviteSnap.exists) {
    return NextResponse.json({ error: "Invitation introuvable." }, { status: 404 });
  }
  const invite = inviteSnap.data() ?? {};
  if (invite.status !== "pending") {
    return NextResponse.json({ error: "Invitation déjà utilisée ou expirée." }, { status: 409 });
  }
  const expiresAt = invite.expiresAt as Timestamp | undefined;
  if (expiresAt && expiresAt.toDate() < new Date()) {
    await inviteRef.update({ status: "expired" });
    return NextResponse.json({ error: "Invitation expirée." }, { status: 410 });
  }

  const companyId = invite.companyId as string | undefined;
  const firmId = invite.firmId as string | undefined;
  if (!companyId || !firmId) {
    return NextResponse.json({ error: "Invitation corrompue." }, { status: 500 });
  }

  // D4 — vérif (1) : l'email du compte signupé doit correspondre à l'email
  // invité. Empêche un tiers d'accepter une invitation adressée à autrui.
  // On lit l'email AUTORITAIRE depuis Firebase Auth (le token vérifié), et NON
  // depuis users/{uid} : ce doc n'existe pas encore au moment de l'acceptation
  // (il est créé juste après, à l'étape 1) pour un compte fraîchement créé.
  const inviteEmail = typeof invite.email === "string" ? invite.email.trim().toLowerCase() : "";
  let userEmail = "";
  try {
    const userRecord = await getFirebaseAdminAuth().getUser(userId);
    userEmail = (userRecord.email ?? "").trim().toLowerCase();
  } catch {
    /* compte introuvable côté Auth → userEmail reste vide → refus ci-dessous */
  }
  if (!inviteEmail || !userEmail || inviteEmail !== userEmail) {
    return NextResponse.json(
      { error: "L'email du compte ne correspond pas à l'invitation." },
      { status: 403 }
    );
  }

  // D4 — vérif (2) : la Company ciblée doit toujours appartenir au cabinet
  // émetteur (firmId de l'invitation). Re-validation au moment de l'acceptation.
  const companySnap = await db.collection("companies").doc(companyId).get();
  if (!companySnap.exists) {
    return NextResponse.json({ error: "Dossier introuvable." }, { status: 404 });
  }
  if ((companySnap.data()?.firmId as string | undefined) !== firmId) {
    return NextResponse.json(
      { error: "Invitation incohérente avec le dossier ciblé." },
      { status: 409 }
    );
  }

  const now = Timestamp.now();
  const nowIso = new Date().toISOString();

  // 1) Profil users/{uid} → company_owner rattaché à la Company invitée.
  await db.collection("users").doc(userId).set(
    {
      accountType: "company_owner",
      companyId,
      invitedByFirmId: firmId,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  // 2) Company : transfert de propriété + écrasement des champs édités par le
  //    dirigeant (name / sector / sizeCategory / financeLevel). Source unique.
  const edits = body.company ?? {};
  const companyPatch: Record<string, unknown> = { ownerUserId: userId, updatedAt: now };
  if (typeof edits.name === "string" && edits.name.trim()) {
    companyPatch.name = edits.name.trim().slice(0, 200);
  }
  if (typeof edits.sector === "string") {
    const sec = edits.sector.trim().slice(0, 80);
    if (sec) companyPatch.sector = sec;
  }
  if (typeof edits.sizeCategory === "string" && (SIZE_CATEGORIES as readonly string[]).includes(edits.sizeCategory)) {
    companyPatch.sizeCategory = edits.sizeCategory;
  }
  if (typeof edits.financeLevel === "string" && (FINANCE_LEVELS as readonly string[]).includes(edits.financeLevel)) {
    companyPatch.financeLevel = edits.financeLevel;
  }
  await db.collection("companies").doc(companyId).set(companyPatch, { merge: true });

  // 3) Invitation acceptée.
  await inviteRef.update({
    status: "accepted",
    acceptedBy: userId,
    acceptedAt: now,
  });

  return NextResponse.json({ success: true, companyId, firmId });
}
