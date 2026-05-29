// Supprime un compte de TEST : l'utilisateur Firebase Auth (par email) + son doc
// `users/{uid}`. Ne touche PAS aux firms/companies/invitations (à purger à part
// si besoin). Dry-run par défaut ; ajouter --apply pour exécuter.
//
// Cas d'usage : un compte créé lors d'un essai d'activation/inscription mais
// resté orphelin (doc users sans accountType/email, aucune entité possédée),
// qui empêche de rejouer le flux (« email-already-in-use »).
//
// Usage : npx tsx --env-file=.env scripts/delete-account.mts <email> [--apply]

import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

const [, , email, ...flags] = process.argv;
const apply = flags.includes("--apply");
if (!email) {
  console.error("Usage : delete-account.mts <email> [--apply]");
  process.exit(1);
}

if (getApps().length === 0) {
  initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID!,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
      privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, "\n"),
    }),
  });
}
const db = getFirestore();
const auth = getAuth();

const user = await auth.getUserByEmail(email).catch(() => null);
if (!user) {
  console.log("Aucun compte Firebase Auth pour", email, "— rien à faire.");
  process.exit(0);
}

console.log("=".repeat(60));
console.log(`Suppression compte test — ${email}`);
console.log(`Mode : ${apply ? "APPLY (destructif)" : "DRY-RUN"}`);
console.log("=".repeat(60));
console.log("uid:", user.uid, "| emailVerified:", user.emailVerified);

// Garde-fou : refuse de supprimer un compte qui possède une firm/company
// (compte réel, pas un orphelin de test).
const ownsFirm = (await db.collection("firms").where("ownerUserId", "==", user.uid).limit(1).get()).size;
const ownsCompany = (await db.collection("companies").where("ownerUserId", "==", user.uid).limit(1).get()).size;
if (ownsFirm || ownsCompany) {
  console.error(
    `\n⚠ ABANDON : ce compte possède ${ownsFirm} firm(s) et ${ownsCompany} company(ies). ` +
      "Ce n'est pas un orphelin de test — purge manuelle requise."
  );
  process.exit(1);
}

const userDoc = await db.collection("users").doc(user.uid).get();
console.log("users/{uid} :", userDoc.exists ? "présent (sera supprimé)" : "absent");

if (!apply) {
  console.log("\nDRY-RUN terminé. Relancer avec --apply pour supprimer.");
  process.exit(0);
}

if (userDoc.exists) await db.collection("users").doc(user.uid).delete();
await auth.deleteUser(user.uid);
console.log("\n✓ Compte Auth + doc users supprimés. Le lien d'invitation peut être rejoué.");
