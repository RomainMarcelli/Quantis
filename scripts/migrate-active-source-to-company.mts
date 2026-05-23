// Migration : recopie la source active par-utilisateur (users/{uid}/settings/
// dataSources_{companyId}) vers l'emplacement PARTAGÉ companies/{companyId}/
// settings/dataSources. Pour chaque company, on prend le réglage le plus récent
// parmi les users qui en avaient un. Idempotent (merge). Dry-run par défaut.
//
// Usage : npx tsx --env-file=.env scripts/migrate-active-source-to-company.mts [companyId] [--apply]
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
if (getApps().length === 0) initializeApp({ credential: cert({
  projectId: process.env.FIREBASE_PROJECT_ID!, clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
  privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, "\n") }) });
const db = getFirestore();
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const onlyCompany = args.find(a => !a.startsWith("--"));

// Collecte tous les docs users/*/settings/dataSources_* via collectionGroup.
const grp = await db.collectionGroup("settings").get();
type Entry = { companyId: string; data: FirebaseFirestore.DocumentData; updatedAt: number };
const byCompany = new Map<string, Entry>();
for (const d of grp.docs) {
  const m = d.id.match(/^dataSources_(.+)$/);
  if (!m) continue;
  const companyId = m[1];
  if (onlyCompany && companyId !== onlyCompany) continue;
  const data = d.data();
  const updatedAt = data.updatedAt?.toMillis?.() ?? 0;
  const prev = byCompany.get(companyId);
  if (!prev || updatedAt > prev.updatedAt) byCompany.set(companyId, { companyId, data, updatedAt });
}

console.log(`Mode: ${apply ? "APPLY" : "DRY-RUN"} | dossiers à migrer: ${byCompany.size}`);
for (const { companyId, data } of byCompany.values()) {
  const target = `companies/${companyId}/settings/dataSources`;
  const payload = {
    activeAccountingSource: data.activeAccountingSource ?? null,
    activeBankingSource: data.activeBankingSource ?? null,
    activeFecFolderName: data.activeFecFolderName ?? null,
  };
  console.log(`  ${target} ←`, JSON.stringify(payload));
  if (apply) await db.doc(target).set({ ...payload, migratedAt: new Date().toISOString() }, { merge: true });
}
if (!apply) console.log("\nDRY-RUN. Relancer avec --apply.");
else console.log("\n✓ Migration effectuée.");
