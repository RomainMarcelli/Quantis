// File: app/api/cabinet/invite/route.ts
// Role: crée (ou RENVOIE) une invitation pour qu'un dirigeant rejoigne sa
// Company sur Vyzor. Appelé par "Inviter / Renvoyer l'invitation" dans
// /cabinet/portefeuille.
//
// Modèle Firestore `invitations/{token}` :
//   { token, companyId, companyName, firmId, invitedBy (firm_member uid),
//     email, status: "pending" | "accepted" | "expired" | "superseded",
//     expiresAt: Timestamp, createdAt, acceptedBy?, acceptedAt?, supersededAt? }
//
// RENVOI avec réinitialisation auto : si le dossier est bloqué "actif" à cause
// d'un dirigeant SUPPRIMÉ (ownerUserId fantôme), on réinitialise le dossier
// (ownerUserId effacé) + on invalide les anciennes invitations, puis on en crée
// une nouvelle. Si le dirigeant existe TOUJOURS, on refuse (pas de hijack).
//
// ANTI-ABUS (quota email) : rafale par IP (in-memory) + plafonds durables 24h :
//   - 5 envois max par ENTREPRISE / 24h (bloque le spam d'une adresse),
//   - 60 envois max par CABINET / 24h (permet d'onboarder ~20-30 entreprises).
//
// L'email d'invitation est envoyé via Resend (lien d'activation tokenisé vers
// /activate). L'envoi est best-effort : si l'envoi échoue, l'invitation est tout
// de même créée et l'URL est retournée pour un partage manuel (`emailSent`).

import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { enforceRouteRateLimit } from "@/lib/server/rateLimit";
import { getCompany } from "@/services/companies/companyStore";
import { getFirm } from "@/services/companies/firmStore";
import { sendInvitationEmail } from "@/lib/server/invitationEmailService";
import { ROUTES } from "@/lib/config/routes";

export const runtime = "nodejs";

type Body = {
  companyId?: unknown;
  email?: unknown;
  // Confirmation explicite du cabinet pour réutiliser l'email d'un ancien
  // compte ENTREPRISE désactivé (cabinet précédent supprimé) — cf. plus bas.
  allowClosedReuse?: unknown;
};

const INVITE_TTL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
// Plafonds durables (anti-spam quota email) — cf. en-tête.
const MAX_INVITES_PER_COMPANY_24H = 5;
const MAX_INVITES_PER_FIRM_24H = 60;

export async function POST(request: NextRequest) {
  // Rafale par IP (in-memory) — première barrière bon marché contre le flood.
  const burst = enforceRouteRateLimit(request, {
    routeId: "api-cabinet-invite",
    maxRequests: 20,
    windowMs: 60_000,
  });
  if (burst) return burst;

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
  const allowClosedReuse = body.allowClosedReuse === true;
  if (!companyId) return NextResponse.json({ error: "companyId requis." }, { status: 400 });
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Email invalide." }, { status: 400 });
  }

  const db = getFirebaseAdminFirestore();

  // Vérifie firm_member + appartenance à la firm propriétaire de la Company.
  const userDoc = await db.collection("users").doc(userId).get();
  const userData = userDoc.exists ? userDoc.data() ?? {} : {};
  if ((userData.accountType as string | undefined) !== "firm_member") {
    return NextResponse.json({ error: "Réservé aux comptes cabinet." }, { status: 403 });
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

  // ── ANTI-ABUS — plafonds durables sur 24h (par entreprise + par cabinet) ──
  // Une seule égalité (`firmId`) → pas d'index composite ; on filtre en mémoire.
  const cutoffMs = Date.now() - DAY_MS;
  const firmInvitesSnap = await db.collection("invitations").where("firmId", "==", firmId).get();
  let companyCount = 0;
  let firmCount = 0;
  for (const d of firmInvitesSnap.docs) {
    const inv = d.data();
    const createdMs = (inv.createdAt as Timestamp | undefined)?.toMillis?.() ?? 0;
    if (createdMs < cutoffMs) continue;
    firmCount += 1;
    if ((inv.companyId as string | undefined) === companyId) companyCount += 1;
  }
  if (companyCount >= MAX_INVITES_PER_COMPANY_24H) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: `Limite atteinte : ${MAX_INVITES_PER_COMPANY_24H} invitations max pour une même entreprise sur 24h. Réessayez plus tard.`,
      },
      { status: 429 }
    );
  }
  if (firmCount >= MAX_INVITES_PER_FIRM_24H) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: `Limite atteinte : ${MAX_INVITES_PER_FIRM_24H} invitations max par cabinet sur 24h. Réessayez demain.`,
      },
      { status: 429 }
    );
  }

  // ── ÉTAT DU DIRIGEANT — réinitialisation auto si fantôme/cabinet, refus si
  //    VRAI dirigeant actif ──
  const companyRef = db.collection("companies").doc(companyId);
  const companyRawSnap = await companyRef.get();
  const ownerUserId =
    typeof companyRawSnap.data()?.ownerUserId === "string"
      ? (companyRawSnap.data()!.ownerUserId as string)
      : null;
  let resetGhostOwner = false;
  if (ownerUserId) {
    // IMPORTANT : un dossier CRÉÉ par le cabinet porte transitoirement
    // ownerUserId = uid du cabinet (firm_member) — ce N'EST PAS un dirigeant.
    // On ne bloque l'invitation que pour un VRAI dirigeant, c.-à-d. un owner qui
    // n'est PAS membre du cabinet (même règle que le portefeuille / enrichCompany :
    // ownerIsDirigeant = owner ∉ memberUserIds). Sans ça, on ne pourrait jamais
    // inviter un dossier que le cabinet vient de créer.
    const ownerFirm = await getFirm(firmId).catch(() => null);
    const ownerIsFirmMember = ownerFirm?.memberUserIds.includes(ownerUserId) ?? false;

    if (!ownerIsFirmMember) {
      let ownerExists = false;
      try {
        await getFirebaseAdminAuth().getUser(ownerUserId);
        ownerExists = true;
      } catch (err) {
        const code = (err as { code?: string }).code ?? "";
        if (code !== "auth/user-not-found") {
          return NextResponse.json(
            { error: "Vérification du dirigeant impossible. Réessayez." },
            { status: 502 }
          );
        }
        // auth/user-not-found → dirigeant supprimé (fantôme) : on réinitialise.
      }
      if (ownerExists) {
        // Dirigeant réel actif (hors cabinet) → pas de ré-invitation (on ne
        // hijacke pas un accès existant).
        return NextResponse.json(
          {
            error: "already_active_owner",
            message:
              "Cette entreprise a déjà un dirigeant actif : aucune nouvelle invitation n'est nécessaire.",
          },
          { status: 409 }
        );
      }
    }
    // owner = cabinet (membre du firm) OU fantôme (compte supprimé) → on
    // réinitialise ownerUserId avant d'inviter (batch plus bas).
    resetGhostOwner = true;
  }

  // Blocage doublon : si l'email correspond DÉJÀ à un compte Firebase Auth
  // (encore existant), l'invité ne pourrait pas s'inscrire avec cette adresse.
  // (Après suppression d'un dirigeant fantôme, son email est libéré → OK.)
  let existingUid: string | null = null;
  try {
    existingUid = (await getFirebaseAdminAuth().getUserByEmail(email)).uid;
  } catch (err) {
    const code = (err as { code?: string }).code ?? "";
    if (code !== "auth/user-not-found") {
      return NextResponse.json(
        { error: "Vérification de l'adresse impossible. Réessayez." },
        { status: 502 }
      );
    }
    // auth/user-not-found → aucun compte : on poursuit le flux normal.
  }

  if (existingUid) {
    // CAS PARTICULIER — compte ENTREPRISE DÉSACTIVÉ (cabinet précédent supprimé).
    // Quand un cabinet supprime son compte, l'accès de ses entreprises passe en
    // `closed` (firm_deleted) mais leur compte Auth est CONSERVÉ (popup de
    // fermeture). Résultat : leur email reste "pris". On veut qu'un NOUVEAU
    // cabinet puisse réutiliser cette adresse — avec un avertissement.
    //
    // On qualifie le compte de "dormant" s'il possède au moins une entreprise
    // `closed` et AUCUNE entreprise vivante (active/suspendue). Sinon (compte
    // réellement utilisé, ou non lié à une entreprise fermée) → blocage ferme.
    const ownedSnap = await db
      .collection("companies")
      .where("ownerUserId", "==", existingUid)
      .get();
    let hasLive = false;
    const closedCompanyIds: string[] = [];
    for (const d of ownedSnap.docs) {
      const st = typeof d.data().status === "string" ? (d.data().status as string) : "active";
      if (st === "closed") closedCompanyIds.push(d.id);
      else if (st === "active" || st === "suspended") hasLive = true;
    }
    const isDormantClosed = closedCompanyIds.length > 0 && !hasLive;

    if (!isDormantClosed) {
      return NextResponse.json(
        {
          error: "email_already_exists",
          message:
            "Cette adresse email correspond déjà à un compte existant. Contactez directement cette personne pour qu'elle se connecte, ou utilisez une autre adresse.",
        },
        { status: 409 }
      );
    }

    // Compte entreprise désactivé → réutilisation possible, mais SEULEMENT après
    // confirmation explicite du cabinet (warning côté UI).
    if (!allowClosedReuse) {
      return NextResponse.json(
        {
          error: "email_closed_account",
          reusable: true,
          message:
            "Cette adresse appartient à une entreprise dont l'accès a été désactivé (son cabinet précédent a supprimé son compte). Vous pouvez l'inviter à nouveau : son ancien compte sera réinitialisé.",
        },
        { status: 409 }
      );
    }

    // Confirmé → on LIBÈRE l'email : suppression de l'ancien compte Auth + de son
    // doc users/{uid} + des anciennes entreprises fermées (orphelines, données
    // déjà purgées). L'invité pourra alors se réinscrire avec cette adresse.
    try {
      for (const cid of closedCompanyIds) {
        await db.collection("companies").doc(cid).delete();
      }
      await db.collection("users").doc(existingUid).delete().catch(() => {});
      await getFirebaseAdminAuth().deleteUser(existingUid);
    } catch (err) {
      console.warn("[invite] réinitialisation ancien compte entreprise échouée:", err);
      return NextResponse.json(
        { error: "Réinitialisation de l'ancien compte impossible. Réessayez." },
        { status: 502 }
      );
    }
  }

  const token = randomUUID();
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000));
  const now = Timestamp.now();

  // Écriture ATOMIQUE : réinitialisation dossier (si fantôme) + invalidation des
  // anciennes invitations + création de la nouvelle. Garantit un état cohérent.
  const batch = db.batch();
  if (resetGhostOwner) {
    batch.set(companyRef, { ownerUserId: null, updatedAt: now }, { merge: true });
  }
  // Invalide les invitations pending/accepted de cette entreprise (clean slate)
  // → débloque le lifecycle "actif" figé et évite les tokens concurrents.
  const priorSnap = await db.collection("invitations").where("companyId", "==", companyId).get();
  for (const d of priorSnap.docs) {
    const st = d.data().status;
    if (st === "pending" || st === "accepted") {
      batch.update(d.ref, { status: "superseded", supersededAt: now });
    }
  }
  batch.set(db.collection("invitations").doc(token), {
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
  await batch.commit();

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
    reset: resetGhostOwner,
  });
}
