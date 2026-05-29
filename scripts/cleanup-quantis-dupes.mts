// Nettoyage ciblé (test data) — firm m8gIRTbIZ4viXZ5wBulE :
//   - supprime le dossier DOUBLON "Quantis" qE91PsOAU4DskvM4vaMy (owner = cabinet)
//   - + sa/ses connexion(s) et entités synchronisées éventuelles
//   - + les invitations résiduelles (be9fc584 → qE91 ; 4864aa1b + 9f4262f2 pending
//     redondantes sur le vrai dossier 4cPtBQ)
// GARDE le vrai dossier 4cPtBQPOnS5TLx3jXKWY (dirigeant antoinecayer) intact.
//
// Garde-fou : refuse de supprimer qE91 s'il porte des analyses (donnée métier).
// Dry-run par défaut ; --apply pour exécuter.
//
// Usage : npx tsx --env-file=.env scripts/cleanup-quantis-dupes.mts [--apply]

import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const apply = process.argv.includes("--apply");
if (getApps().length === 0) initializeApp({ credential: cert({
  projectId: process.env.FIREBASE_PROJECT_ID!, clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
  privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, "\n") }) });
const db = getFirestore();

const DUP_COMPANY = "qE91PsOAU4DskvM4vaMy";
const KEEP_COMPANY = "4cPtBQPOnS5TLx3jXKWY";
const DELETE_INVITATIONS = [
  "be9fc584-3a31-499c-a7f3-6a6237ed3fe8",
  "4864aa1b-b716-417a-afe5-8607ed0098c9",
  "9f4262f2-e3e3-40c7-8ba7-94493ba82477",
];
// Collections d'entités potentiellement scopées par companyId / connectionId.
const ENTITY_COLLECTIONS = [
  "journals", "ledger_accounts", "contacts", "accounting_entries",
  "invoices", "bank_accounts", "bank_transactions",
];

console.log("=".repeat(64));
console.log(`Nettoyage doublon Quantis — ${apply ? "APPLY (destructif)" : "DRY-RUN"}`);
console.log(`Garde : ${KEEP_COMPANY} | Supprime : ${DUP_COMPANY}`);
console.log("=".repeat(64));

// Garde-fou : pas d'analyses sur le doublon.
const dupAnalyses = await db.collection("analyses").where("companyId", "==", DUP_COMPANY).get();
if (dupAnalyses.size > 0) {
  console.error(`\n⚠ ABANDON : ${DUP_COMPANY} porte ${dupAnalyses.size} analyse(s) — donnée métier. Nettoyage manuel requis.`);
  process.exit(1);
}

// Inventaire des cibles.
const dupCompany = await db.collection("companies").doc(DUP_COMPANY).get();
const conns = await db.collection("connections").where("companyId", "==", DUP_COMPANY).get();
const mappings = await db.collection("connection_companies").where("companyId", "==", DUP_COMPANY).get().catch(() => null);

console.log(`\ncompanies/${DUP_COMPANY} : ${dupCompany.exists ? "présent" : "absent"} (name="${dupCompany.data()?.name ?? "—"}")`);
console.log(`connections (companyId=${DUP_COMPANY}) : ${conns.size}`);
conns.forEach((d) => console.log(`   - ${d.id} (${d.data().provider})`));
console.log(`connection_companies : ${mappings?.size ?? 0}`);
for (const c of ENTITY_COLLECTIONS) {
  const snap = await db.collection(c).where("companyId", "==", DUP_COMPANY).get().catch(() => null);
  if (snap && snap.size > 0) console.log(`${c} (companyId) : ${snap.size}`);
}
console.log("\nInvitations à supprimer :");
for (const id of DELETE_INVITATIONS) {
  const inv = await db.collection("invitations").doc(id).get();
  console.log(`   - ${id.slice(0, 8)} : ${inv.exists ? `${inv.data()?.status} → ${inv.data()?.companyId}` : "absente"}`);
}

if (!apply) {
  console.log("\nDRY-RUN terminé. Relancer avec --apply pour supprimer.");
  process.exit(0);
}

// Exécution.
let n = 0;
for (const d of conns.docs) { await d.ref.delete(); n++; }
if (mappings) for (const d of mappings.docs) { await d.ref.delete(); n++; }
for (const c of ENTITY_COLLECTIONS) {
  const snap = await db.collection(c).where("companyId", "==", DUP_COMPANY).get().catch(() => null);
  if (snap) for (const d of snap.docs) { await d.ref.delete(); n++; }
}
if (dupCompany.exists) { await dupCompany.ref.delete(); n++; }
for (const id of DELETE_INVITATIONS) {
  const inv = await db.collection("invitations").doc(id).get();
  if (inv.exists) { await inv.ref.delete(); n++; }
}
console.log(`\n✓ ${n} document(s) supprimé(s). Dossier ${KEEP_COMPANY} conservé intact.`);
