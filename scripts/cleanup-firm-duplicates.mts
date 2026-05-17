// Cleanup audit 18/05/2026 : duplicates Company "A&A" + placeholders
// "Dossier firm-XXX" générés par les ré-OAuth Firm Pennylane successifs
// avant le fix de findOrCreateCompanyForConnection (firmId fallback).
//
// Stratégie :
//   1. Pour chaque firm + externalCompanyId actif (source pennylane_oauth),
//      on garde la Company la plus ancienne comme canonique.
//   2. Toutes les autres Companies actives même clé sont archivées.
//   3. Tous les mappings actifs qui pointaient vers une duplicate sont
//      re-pointés vers la canonique (un par couple (connectionId, externalCompanyId)).
//   4. Les Companies "Dossier firm-XXX" (externalCompanyId préfixé "firm-",
//      typiquement les placeholders créés quand l'OAuth Firm n'avait pas
//      encore de companies[0]) sont archivées.
//
// Usage :
//   npx tsx --env-file=.env scripts/cleanup-firm-duplicates.mts          # dry-run
//   npx tsx --env-file=.env scripts/cleanup-firm-duplicates.mts --apply  # commit

import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp, FieldValue } from "firebase-admin/firestore";

const APPLY = process.argv.includes("--apply");

const projectId = process.env.FIREBASE_PROJECT_ID!;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL!;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n")!;
if (getApps().length === 0) {
  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
}
const db = getFirestore();

type Company = {
  id: string;
  name?: string;
  firmId?: string;
  externalCompanyId?: string;
  source?: string;
  status?: string;
  createdAt?: Timestamp;
};

function tsMillis(t: Timestamp | undefined): number {
  return t ? t.toMillis() : 0;
}

async function main() {
  console.log(`Mode: ${APPLY ? "APPLY (écrit en Firestore)" : "DRY-RUN (lecture seule)"}\n`);

  // Charge toutes les Companies pennylane_oauth (actives + archivées).
  const snap = await db.collection("companies").where("source", "==", "pennylane_oauth").get();
  const companies: Company[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Company, "id">) }));

  // ─── Step 1: dédupliquer les (firmId, externalCompanyId) actifs ────────
  const active = companies.filter((c) => c.status === "active" && c.firmId && c.externalCompanyId);
  const groups = new Map<string, Company[]>();
  for (const c of active) {
    const key = `${c.firmId}::${c.externalCompanyId}`;
    const arr = groups.get(key) ?? [];
    arr.push(c);
    groups.set(key, arr);
  }

  const archiveTargets: Company[] = [];
  const remaps: Array<{ mappingId: string; from: string; to: string }> = [];
  const canonicals: Company[] = [];

  for (const [key, group] of groups) {
    if (group.length === 1) continue;
    // Canonique = la plus ancienne (createdAt asc).
    group.sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));
    const canonical = group[0]!;
    const duplicates = group.slice(1);
    canonicals.push(canonical);
    console.log(`Clé ${key} : ${group.length} actives → canonique=${canonical.id} (${canonical.name})`);
    for (const dup of duplicates) {
      console.log(`  duplicate → archive: ${dup.id} (${dup.name})`);
      archiveTargets.push(dup);
    }

    // Mappings actifs pointant vers les duplicates → repoint vers canonique.
    for (const dup of duplicates) {
      const mappingsSnap = await db
        .collection("connection_companies")
        .where("companyId", "==", dup.id)
        .get();
      for (const mDoc of mappingsSnap.docs) {
        remaps.push({ mappingId: mDoc.id, from: dup.id, to: canonical.id });
        console.log(`    remap mapping=${mDoc.id} (${mDoc.data().externalCompanyName}) ${dup.id} → ${canonical.id}`);
      }
    }
  }

  // ─── Step 2: placeholders "firm-XXX" actifs → archive ────────────────────
  const placeholders = companies.filter(
    (c) =>
      c.status === "active" &&
      typeof c.externalCompanyId === "string" &&
      c.externalCompanyId.startsWith("firm-")
  );
  if (placeholders.length > 0) {
    console.log(`\nPlaceholders "firm-XXX" actifs : ${placeholders.length}`);
    for (const p of placeholders) {
      console.log(`  archive: ${p.id} (${p.name}) externalCompanyId=${p.externalCompanyId}`);
      archiveTargets.push(p);
    }
  }

  // ─── Récap ───────────────────────────────────────────────────────────────
  console.log(`\n=== Récap ===`);
  console.log(`Canoniques retenues : ${canonicals.length}`);
  console.log(`Companies à archiver: ${archiveTargets.length}`);
  console.log(`Mappings à repointer: ${remaps.length}`);

  if (!APPLY) {
    console.log("\nDry-run terminé. Relancer avec --apply pour écrire en Firestore.");
    return;
  }

  // ─── APPLY ───────────────────────────────────────────────────────────────
  const now = Timestamp.now();
  const batch = db.batch();
  for (const m of remaps) {
    batch.update(db.collection("connection_companies").doc(m.mappingId), {
      companyId: m.to,
      updatedAt: now,
    });
  }
  for (const c of archiveTargets) {
    batch.update(db.collection("companies").doc(c.id), {
      status: "archived",
      updatedAt: now,
    });
  }
  await batch.commit();
  console.log("\nOK — batch committed.");
}

void main().catch((e) => {
  console.error("Cleanup failed:", e);
  process.exit(1);
});
