import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const projectId = process.env.FIREBASE_PROJECT_ID!;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL!;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n")!;
if (getApps().length === 0) {
  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
}
const db = getFirestore();

const UID = "2ZwWKFTuynU40HXjRV3FZY4I2pj2";
const FIRM_ID = "6veEM7VXpR6fI6wdI5xp";
const CANONICAL_AA = "HnK4MpuGHZqVmJg9NgVV";

console.log("=== Companies actives pour firm ===");
const cs = await db.collection("companies").where("firmId","==",FIRM_ID).where("status","==","active").get();
for (const d of cs.docs) {
  const data = d.data();
  console.log(`  ${d.id}  ${data.name}  ext=${data.externalCompanyId}  source=${data.source}`);
}

console.log("\n=== Mappings actifs pointant vers canonique ===");
const m = await db.collection("connection_companies").where("companyId","==",CANONICAL_AA).get();
for (const d of m.docs) {
  const data = d.data();
  console.log(`  mapping=${d.id} connectionId=${data.connectionId} ext=${data.externalCompanyId} isActive=${data.isActive}`);
}

console.log("\n=== Connections pennylane_firm avec mappings actifs ===");
const cn = await db.collection("connections").where("userId","==",UID).where("providerSub","==","pennylane_firm").get();
for (const d of cn.docs) {
  const data = d.data();
  console.log(`  ${d.id}  ext=${data.externalCompanyId}  externalFirmId=${data.externalFirmId}  status=${data.status}  lastSync=${data.lastSyncStatus} at=${data.lastSyncAt}  err=${data.lastSyncError?.slice(0,80) ?? "-"}`);
}

console.log("\n=== Analyses tagées companyId=canonique ===");
const a = await db.collection("analyses").where("companyId","==",CANONICAL_AA).get();
console.log(`  count: ${a.size}`);
for (const d of a.docs) {
  const data = d.data();
  console.log(`  ${d.id}  folder="${data.folderName}"  fiscalYear=${data.fiscalYear}  provider=${data.sourceMetadata?.provider}  createdAt=${data.createdAt?.toDate?.()?.toISOString() ?? data.createdAt}`);
}

console.log("\n=== Toutes analyses du user (pour repère) ===");
const all = await db.collection("analyses").where("userId","==",UID).get();
console.log(`  count: ${all.size}`);
const byProvider: Record<string, number> = {};
for (const d of all.docs) {
  const p = String(d.data().sourceMetadata?.provider ?? "—");
  byProvider[p] = (byProvider[p] ?? 0) + 1;
}
console.log("  par provider:", byProvider);
