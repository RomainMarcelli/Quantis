// File: app/api/cabinet/invite/route.ts
// Role: crée une invitation pour qu'un dirigeant rejoigne sa Company sur Vyzor.
// Appelé par le bouton "Inviter le dirigeant" dans /cabinet/portefeuille.
//
// Modèle Firestore `invitations/{token}` :
//   { token, companyId, companyName, firmId, invitedBy (firm_member uid),
//     email, status: "pending" | "accepted" | "expired",
//     expiresAt: Timestamp, createdAt, acceptedBy?, acceptedAt? }
//
// L'email d'invitation est envoyé via Resend (lien d'activation tokenisé vers
// /activate). L'envoi est best-effort : si RESEND_API_KEY n'est pas configuré
// (dev) ou si l'envoi échoue, l'invitation est tout de même créée et l'URL est
// retournée pour un partage manuel de secours (champ `emailSent`).

import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { getCompany } from "@/services/companies/companyStore";
import { getFirm } from "@/services/companies/firmStore";
import { sendInvitationEmail } from "@/lib/server/invitationEmailService";
import { ROUTES } from "@/lib/config/routes";

export const runtime = "nodejs";

type Body = {
  companyId?: unknown;
  email?: unknown;
};

const INVITE_TTL_DAYS = 7;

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

  const companyId = typeof body.companyId === "string" ? body.companyId.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!companyId) return NextResponse.json({ error: "companyId requis." }, { status: 400 });
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Email invalide." }, { status: 400 });
  }

  const db = getFirebaseAdminFirestore();

  // Vérifie que l'user est firm_member et qu'il appartient bien à la firm
  // qui possède la Company.
  const userDoc = await db.collection("users").doc(userId).get();
  const userData = userDoc.exists ? userDoc.data() ?? {} : {};
  if ((userData.accountType as string | undefined) !== "firm_member") {
    return NextResponse.json(
      { error: "Réservé aux comptes cabinet." },
      { status: 403 }
    );
  }
  const firmId = userData.firmId as string | undefined;
  if (!firmId) return NextResponse.json({ error: "Aucun cabinet." }, { status: 404 });

  const company = await getCompany(companyId);
  if (!company) return NextResponse.json({ error: "Entreprise introuvable." }, { status: 404 });
  if (company.firmId !== firmId) {
    return NextResponse.json(
      { error: "Cette entreprise n'appartient pas à votre cabinet." },
      { status: 403 }
    );
  }

  // Blocage doublon : si l'email correspond DÉJÀ à un compte Firebase Auth,
  // l'invité ne pourrait pas s'inscrire avec cette adresse. On bloque AVANT de
  // créer le token et d'envoyer le mail. On ne révèle aucune info sensible
  // (ni nom, ni uid) — juste que l'adresse est déjà utilisée.
  try {
    await getFirebaseAdminAuth().getUserByEmail(email);
    // Pas d'exception → un compte existe pour cet email.
    return NextResponse.json(
      {
        error: "email_already_exists",
        message:
          "Cette adresse email correspond déjà à un compte existant. Contactez directement cette personne pour qu'elle se connecte, ou utilisez une autre adresse.",
      },
      { status: 409 }
    );
  } catch (err) {
    const code = (err as { code?: string }).code ?? "";
    if (code !== "auth/user-not-found") {
      // Erreur inattendue (admin/réseau) : on n'envoie pas l'invitation à
      // l'aveugle (un faux négatif créerait le doublon qu'on veut éviter).
      return NextResponse.json(
        { error: "Vérification de l'adresse impossible. Réessayez." },
        { status: 502 }
      );
    }
    // auth/user-not-found → aucun compte : on poursuit le flux normal.
  }

  const token = randomUUID();
  const expiresAt = Timestamp.fromDate(
    new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000)
  );
  const now = Timestamp.now();

  await db.collection("invitations").doc(token).set({
    token,
    companyId,
    companyName: company.name,
    firmId,
    invitedBy: userId,
    email,
    status: "pending",
    expiresAt,
    createdAt: now,
  });

  const baseUrl = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
  const activationUrl = `${baseUrl}${ROUTES.ACTIVATE(token)}`;

  // Envoi de l'email d'invitation (best-effort — ne bloque pas la création).
  const firm = await getFirm(firmId).catch(() => null);
  const emailResult = await sendInvitationEmail({
    to: email,
    companyName: company.name,
    activationUrl,
    firmName: firm?.name,
    expiresInDays: INVITE_TTL_DAYS,
  });

  return NextResponse.json({
    token,
    inviteUrl: activationUrl,
    expiresAt: expiresAt.toDate().toISOString(),
    emailSent: emailResult.sent,
  });
}
