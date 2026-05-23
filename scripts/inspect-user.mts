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

const EMAIL = process.argv[2] ?? "acayer@albertschool.com";

const user = await auth.getUserByEmail(EMAIL).catch(() => null);
if (!user) {
  console.log("Aucun compte Firebase Auth pour", EMAIL);
  process.exit(0);
}
console.log("=== Auth ===");
console.log("uid:", user.uid, "| emailVerified:", user.emailVerified, "| created:", user.metadata.creationTime);

const snap = await db.collection("users").doc(user.uid).get();
console.log("\n=== users/{uid} ===");
console.log(snap.exists ? JSON.stringify(snap.data(), null, 2) : "(doc absent)");

console.log("\n=== firms où ownerUserId == uid ===");
const firms = await db.collection("firms").where("ownerUserId", "==", user.uid).get();
console.log("count:", firms.size);
firms.forEach((d) => console.log(" ", d.id, JSON.stringify(d.data())));

console.log("\n=== companies où ownerUserId == uid ===");
const cos = await db.collection("companies").where("ownerUserId", "==", user.uid).get();
console.log("count:", cos.size);
cos.forEach((d) => console.log(" ", d.id, d.data().name, "firmId=", d.data().firmId));

console.log("\n=== invitations pour cet email ===");
const invs = await db.collection("invitations").where("email", "==", EMAIL.toLowerCase()).get();
console.log("count:", invs.size);
invs.forEach((d) => console.log(" ", d.id, "status=", d.data().status, "companyId=", d.data().companyId, "firmId=", d.data().firmId));
