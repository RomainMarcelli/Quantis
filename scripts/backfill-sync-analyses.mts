// Backfill ciblé : rattache les analyses "Sync ..." du cabinet (sans companyId)
// au dossier de leur connexion. Données déjà synchronisées, seul le companyId
// manque (analyses créées avant le fix buildAnalysisFromSync). Dry-run par
// défaut ; --apply pour écrire.
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
if (getApps().length === 0) initializeApp({ credential: cert({
  projectId: process.env.FIREBASE_PROJECT_ID!, clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
  privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, "\n") }) });
const db = getFirestore();
const apply = process.argv.includes("--apply");
const CABINET = "w0pbcdH8Q8NlHME1SESAlHtsEEq1";
const TARGET_COMPANY = "4cPtBQPOnS5TLx3jXKWY";

const snap = await db.collection("analyses").where("userId","==",CABINET).get();
const targets = snap.docs.filter(d => !d.data().companyId && String(d.data().folderName ?? "").startsWith("Sync "));
console.log(`Mode: ${apply ? "APPLY" : "DRY-RUN"} | analyses "Sync*" sans companyId: ${targets.length} → companyId=${TARGET_COMPANY}`);
targets.forEach(d => console.log("  ", d.id, "|", d.data().folderName, "|", d.data().createdAt?.toDate?.()?.toISOString?.()));
if (!apply) { console.log("\nDRY-RUN. Relancer avec --apply."); process.exit(0); }
for (const d of targets) await d.ref.update({ companyId: TARGET_COMPANY });
console.log(`\n✓ ${targets.length} analyse(s) rattachée(s) à ${TARGET_COMPANY}.`);
