// File: app/api/cabinet/reactivation-requests/route.ts
// Role: GET — liste les DEMANDES DE RÉACTIVATION en attente pour le cabinet de
// l'utilisateur (firm_member). Une demande = une Company `suspended` du cabinet
// dont l'entreprise a cliqué « Demander la réactivation » (champ
// companies/{id}.lastReactivationRequestAt renseigné).
//
// Le portefeuille affiche ces demandes comme une notification in-app ; accepter
// l'une d'elles réactive le dossier (POST .../access { action:"reactivate" }),
// qui réapparaît alors dans le portefeuille.

import { NextResponse, type NextRequest } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";

export const runtime = "nodejs";

type ReactivationRequestDto = {
  companyId: string;
  name: string;
  requestedAt: string | null;
};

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
  const userDoc = await db.collection("users").doc(userId).get();
  const userData = userDoc.exists ? userDoc.data() ?? {} : {};
  if ((userData.accountType as string | undefined) !== "firm_member") {
    return NextResponse.json({ error: "Réservé aux comptes cabinet." }, { status: 403 });
  }
  const firmId = userData.firmId as string | undefined;
  if (!firmId) {
    return NextResponse.json({ error: "Aucun cabinet rattaché." }, { status: 404 });
  }

  // Égalité simple `firmId` + filtre en mémoire (pas d'index composite) :
  // dossiers suspendus AVEC une demande de réactivation.
  const snap = await db.collection("companies").where("firmId", "==", firmId).get();
  const requests: ReactivationRequestDto[] = [];
  for (const d of snap.docs) {
    const data = d.data();
    if (data.status !== "suspended") continue;
    const requestedAt = data.lastReactivationRequestAt as Timestamp | undefined;
    if (!requestedAt) continue;
    requests.push({
      companyId: d.id,
      name: typeof data.name === "string" ? data.name : "Entreprise",
      requestedAt: requestedAt.toDate ? requestedAt.toDate().toISOString() : null,
    });
  }
  // Plus récentes d'abord.
  requests.sort((a, b) => (b.requestedAt ?? "").localeCompare(a.requestedAt ?? ""));

  return NextResponse.json({ requests, total: requests.length }, { status: 200 });
}
