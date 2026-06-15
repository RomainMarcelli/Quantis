// File: app/api/invite/pending-for-me/route.ts
// Role: indique si l'utilisateur AUTHENTIFIÉ a une invitation entreprise EN
// ATTENTE pour son email. Sert au routage post-auth : un compte sans
// accountType qui a une invitation en attente est une ENTREPRISE à activer,
// PAS un cabinet à provisionner (cf. bug « invité créé comme cabinet »).
//
// Lecture autoritaire de l'email depuis Firebase Auth (le token vérifié), pas
// depuis users/{uid} (qui peut ne pas exister encore).

import { NextResponse, type NextRequest } from "next/server";
import type { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";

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

  let email = "";
  try {
    const record = await getFirebaseAdminAuth().getUser(userId);
    email = (record.email ?? "").trim().toLowerCase();
  } catch {
    /* compte Auth introuvable → pas d'invitation résoluble */
  }
  if (!email) return NextResponse.json({ pending: false });

  // Une seule égalité (`email`) → pas d'index composite requis ; on filtre le
  // statut + l'expiration en mémoire (volume borné par email).
  const db = getFirebaseAdminFirestore();
  const snap = await db.collection("invitations").where("email", "==", email).get();
  const now = new Date();
  for (const d of snap.docs) {
    const inv = d.data();
    if (inv.status !== "pending") continue;
    const exp = inv.expiresAt as Timestamp | undefined;
    if (exp?.toDate && exp.toDate() < now) continue;
    return NextResponse.json({
      pending: true,
      token: (inv.token as string | undefined) ?? d.id,
      companyName: (inv.companyName as string | undefined) ?? "",
    });
  }
  return NextResponse.json({ pending: false });
}
