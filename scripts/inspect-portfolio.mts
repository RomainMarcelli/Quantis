// scripts/inspect-portfolio.mts — LECTURE SEULE.
// Pour un cabinet (email), liste ses entreprises (companies du firm) avec l'état
// du dirigeant : ownerUserId, compte Auth encore existant ?, email, + invitations.
// Sert à diagnostiquer « Cette entreprise a déjà un dirigeant actif ».
//   npx tsx --env-file=.env.local scripts/inspect-portfolio.mts <email-cabinet>
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

const projectId = process.env.FIREBASE_PROJECT_ID!;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL!;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n")!;
if (getApps().length === 0) {
  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
}
const db = getFirestore();
const auth = getAuth();

const EMAIL = process.argv[2];
if (!EMAIL) {
  console.error("Usage: inspect-portfolio.mts <email-cabinet>");
  process.exit(1);
}

const user = await auth.getUserByEmail(EMAIL).catch(() => null);
if (!user) {
  console.log(`Aucun compte Firebase Auth pour ${EMAIL}.`);
  process.exit(0);
}
const userDoc = await db.collection("users").doc(user.uid).get();
const firmId = userDoc.data()?.firmId as string | undefined;
console.log(`cabinet uid=${user.uid} firmId=${firmId ?? "(aucun)"}`);
if (!firmId) {
  console.log("Ce compte n'a pas de firmId — ce n'est pas un cabinet configuré.");
  process.exit(0);
}

const cos = await db.collection("companies").where("firmId", "==", firmId).get();
console.log(`\n=== entreprises du cabinet (${cos.size}) ===`);
for (const d of cos.docs) {
  const c = d.data();
  const ownerUserId = (c.ownerUserId as string | undefined) ?? null;
  let ownerState = "(pas de ownerUserId)";
  if (ownerUserId) {
    const owner = await auth.getUser(ownerUserId).catch(() => null);
    ownerState = owner
      ? `ACTIF uid=${ownerUserId} email=${owner.email} verified=${owner.emailVerified}`
      : `FANTÔME uid=${ownerUserId} (compte Auth supprimé)`;
  }
  console.log(`\ncompanyId=${d.id}  name=${c.name}  status=${c.status}`);
  console.log(`  dirigeant: ${ownerState}`);
  const invs = await db.collection("invitations").where("companyId", "==", d.id).get();
  invs.forEach((i) =>
    console.log(`  invitation ${i.id.slice(0, 8)}… status=${i.data().status} email=${i.data().email}`)
  );
}
