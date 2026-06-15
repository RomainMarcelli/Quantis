// scripts/cleanup-orphan-signup.mts
// Supprime un compte Firebase ORPHELIN issu d'un signup cabinet interrompu
// (compte Auth créé mais firm/create a échoué → ni firm, ni accountType). Libère
// l'email pour un nouveau signup.
//
// GARDE-FOU : ne supprime QUE si le compte est réellement orphelin :
//   - users/{uid} sans accountType,
//   - aucune firm où ownerUserId == uid,
//   - aucune company où ownerUserId == uid.
// Sinon, abandon (on ne touche jamais un vrai compte).
//
//   npx tsx --env-file=.env.local scripts/cleanup-orphan-signup.mts <email>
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
  console.error("Usage: cleanup-orphan-signup.mts <email>");
  process.exit(1);
}

const user = await auth.getUserByEmail(EMAIL).catch(() => null);
if (!user) {
  console.log(`Aucun compte Firebase Auth pour ${EMAIL} — rien à nettoyer.`);
  process.exit(0);
}

const userDoc = await db.collection("users").doc(user.uid).get();
const accountType = userDoc.exists ? (userDoc.data()?.accountType as string | undefined) : undefined;
const firms = await db.collection("firms").where("ownerUserId", "==", user.uid).get();
const companies = await db.collection("companies").where("ownerUserId", "==", user.uid).get();

console.log(`uid=${user.uid} emailVerified=${user.emailVerified}`);
console.log(`accountType=${accountType ?? "(aucun)"} firms=${firms.size} companies=${companies.size}`);

if (accountType || firms.size > 0 || companies.size > 0) {
  console.log("⚠ Ce compte N'EST PAS orphelin (accountType/firm/company présents). Abandon, rien supprimé.");
  process.exit(0);
}

// Orphelin confirmé → purge users/{uid} (sous-collections incluses) + compte Auth.
await db.recursiveDelete(db.collection("users").doc(user.uid));
await auth.deleteUser(user.uid);
console.log(`✅ Orphelin supprimé : Auth + users/${user.uid} pour ${EMAIL}. Email libéré.`);
