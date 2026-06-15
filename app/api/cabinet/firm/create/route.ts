// POST /api/cabinet/firm/create
// Crée une Firm pour l'user authentifié + le passe en firm_member, de façon
// ATOMIQUE (fix D refonte onboarding) : la Firm et le users/{uid}.accountType
// sont écrits dans un seul batch → jamais de compte incohérent (Firm sans
// accountType, ou inverse). En cas d'échec, rien n'est écrit et la route
// renvoie une erreur que l'UI signup affiche (utilisateur bloqué, pas de
// continuation silencieuse).
//
// Appelée après le self-signup (parcours cabinet). Le firmId créé permet
// ensuite de connecter Pennylane Firm depuis « Ajouter une entreprise ».

import { NextResponse, type NextRequest } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import { validatePassword } from "@/lib/auth/passwordPolicy";

export const runtime = "nodejs";

type CreateFirmBody = {
  name?: unknown;
  // Transmis par le parcours signup (VyzorSignupPage) pour une validation
  // serveur de la politique de mot de passe. Optionnel : l'auto-réparation
  // (user déjà authentifié) ne l'envoie pas.
  password?: unknown;
};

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

  let body: CreateFirmBody;
  try {
    body = (await request.json()) as CreateFirmBody;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return NextResponse.json({ error: "Nom du cabinet requis." }, { status: 400 });
  }
  if (name.length > 120) {
    return NextResponse.json({ error: "Nom du cabinet trop long (max 120)." }, { status: 400 });
  }

  // Defense-in-depth : si le client transmet le mot de passe (parcours signup),
  // le serveur applique la MÊME politique forte que le client → un mot de passe
  // faible ne peut pas provisionner le cabinet. Le mot de passe n'est ni
  // journalisé ni stocké. L'auto-réparation (user déjà authentifié, sans mot de
  // passe en main) n'en envoie pas → pas de blocage de ce chemin.
  const password = typeof body.password === "string" ? body.password : null;
  if (password !== null && !validatePassword(password).valid) {
    return NextResponse.json(
      {
        error:
          "Mot de passe trop faible : 12 caractères minimum, avec majuscule, minuscule, chiffre et caractère spécial.",
      },
      { status: 400 }
    );
  }

  // GARDE ANTI-BUG « invité créé comme cabinet » (défense en profondeur,
  // autoritaire côté serveur) : un compte entreprise — ou un email avec une
  // invitation en attente/acceptée — NE DOIT JAMAIS être transformé en cabinet.
  // Sans cette garde, l'auto-réparation (EntryRedirect/VyzorLoginPage) écrasait
  // `accountType` en firm_member quand `invite/accept` n'avait pas (encore)
  // posé `company_owner`.
  {
    const db = getFirebaseAdminFirestore();
    const existingSnap = await db.collection("users").doc(userId).get();
    const existingType = existingSnap.exists
      ? (existingSnap.data()?.accountType as string | undefined)
      : undefined;
    if (existingType === ACCOUNT_TYPES.COMPANY_OWNER) {
      return NextResponse.json(
        { error: "Ce compte est une entreprise invitée : il ne peut pas devenir un cabinet." },
        { status: 409 }
      );
    }
    try {
      const record = await getFirebaseAdminAuth().getUser(userId);
      const email = (record.email ?? "").trim().toLowerCase();
      if (email) {
        const invSnap = await db.collection("invitations").where("email", "==", email).get();
        const nowDate = new Date();
        // On bloque UNIQUEMENT s'il existe une invitation entreprise PENDING NON
        // EXPIRÉE (le destinataire doit l'activer via /activate plutôt que créer
        // un cabinet). On NE bloque PLUS sur une invitation "accepted" : si un
        // compte entreprise ACTIF existait pour cet email, register() aurait déjà
        // échoué (auth/email-already-in-use) AVANT d'atteindre firm/create. Une
        // invitation "accepted" résiduelle (compte entreprise supprimé depuis)
        // ne doit donc pas empêcher de réutiliser l'email pour un cabinet.
        const hasEntrepriseInvite = invSnap.docs.some((d) => {
          const inv = d.data();
          if (inv.status !== "pending") return false;
          const exp = inv.expiresAt as { toDate?: () => Date } | undefined;
          return !(exp?.toDate && exp.toDate() < nowDate);
        });
        if (hasEntrepriseInvite) {
          return NextResponse.json(
            {
              error:
                "Cette adresse correspond à une invitation entreprise. Utilisez le lien d'activation reçu par email pour créer votre espace.",
            },
            { status: 409 }
          );
        }
      }
    } catch {
      /* best-effort : la garde principale (accountType) reste appliquée */
    }
  }

  try {
    const db = getFirebaseAdminFirestore();
    const now = Timestamp.now();
    const firmRef = db.collection("firms").doc();

    // Écriture ATOMIQUE : Firm + bascule du profil en firm_member dans un seul
    // batch. Soit les deux réussissent, soit aucun → pas d'état incohérent.
    const batch = db.batch();
    batch.set(firmRef, {
      name,
      ownerUserId: userId,
      memberUserIds: [userId],
      createdAt: now,
      updatedAt: now,
    });
    batch.set(
      db.collection("users").doc(userId),
      {
        accountType: ACCOUNT_TYPES.FIRM_MEMBER,
        firmId: firmRef.id,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    await batch.commit();

    // NB : l'email de vérification n'est PLUS envoyé ici. Il l'est désormais
    // côté client juste après ce succès, via l'endpoint dédié /api/auth/
    // send-verification (le même que le bouton « Renvoyer le mail » de /login),
    // awaité et donc fiable. Évite le double envoi et les échecs silencieux de
    // l'ancien envoi best-effort server-side. Cf. VyzorSignupPage.handleSubmit.

    return NextResponse.json({ firmId: firmRef.id, name }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      {
        error: "Échec de la création du cabinet.",
        detail: error instanceof Error ? error.message : "unknown",
      },
      { status: 500 }
    );
  }
}
