// Déduplication des Companies importées en double (re-imports OAuth Firm avant
// le fix firmId-dans-le-state). Regroupe les companies ACTIVES par
// (firmId, source, externalCompanyId) et, pour chaque groupe de >1 :
//   - GARDE toutes celles qui ont des analyses (aucune perte de données) ;
//   - si aucune n'a d'analyses, garde la PLUS ANCIENNE (canonique) ;
//   - ARCHIVE (status=archived) les doublons restants SANS analyses + désactive
//     leurs mappings connection_companies.
// Non destructif (archive). Dry-run par défaut ; --apply pour exécuter.
//
// Usage : npx tsx --env-file=.env scripts/dedup-companies.mts [--apply]

import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const apply = process.argv.includes("--apply");
if (getApps().length === 0) initializeApp({ credential: cert({
  projectId: process.env.FIREBASE_PROJECT_ID!, clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
  privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, "\n") }) });
const db = getFirestore();

const millis = (v: unknown): number =>
  typeof v === "string" ? Date.parse(v) : (v as { toMillis?: () => number })?.toMillis?.() ?? 0;

const snap = await db.collection("companies").where("status", "==", "active").get();
type Co = { id: string; firmId?: string; source?: string; externalCompanyId?: string; name?: string; createdAt?: unknown };
const all: Co[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Co, "id">) }));

// Groupes (firmId, source, externalCompanyId) — uniquement clés complètes.
const groups = new Map<string, Co[]>();
for (const c of all) {
  if (!c.firmId || !c.source || !c.externalCompanyId) continue;
  const key = `${c.firmId}|${c.source}|${c.externalCompanyId}`;
  (groups.get(key) ?? groups.set(key, []).get(key)!).push(c);
}

const hasAnalyses = async (companyId: string): Promise<boolean> =>
  !(await db.collection("analyses").where("companyId", "==", companyId).limit(1).get()).empty;

console.log("=".repeat(64));
console.log(`Déduplication companies — ${apply ? "APPLY" : "DRY-RUN"}`);
console.log("=".repeat(64));

let toArchive = 0;
for (const [key, members] of groups) {
  if (members.length < 2) continue;
  // Annote chaque membre avec hasAnalyses.
  const annotated = await Promise.all(
    members.map(async (c) => ({ c, withData: await hasAnalyses(c.id) }))
  );
  const withData = annotated.filter((a) => a.withData);
  const empty = annotated.filter((a) => !a.withData);
  // Canonique : si au moins une a des données, on garde TOUTES celles avec
  // données + on archive les vides. Sinon on garde la plus ancienne vide.
  let keepEmptyId: string | null = null;
  if (withData.length === 0) {
    keepEmptyId = [...empty].sort((a, b) => millis(a.c.createdAt) - millis(b.c.createdAt))[0]!.c.id;
  }
  const archiveList = empty.filter((a) => a.c.id !== keepEmptyId);
  if (archiveList.length === 0) continue;
  const [firmId, source, ext] = key.split("|");
  console.log(`\n[${members[0]!.name}] firm=${firmId.slice(0,8)} src=${source} ext=${ext}`);
  console.log(`  total=${members.length} avecData=${withData.length} → archive ${archiveList.length} vide(s)`);
  for (const { c } of archiveList) {
    console.log(`    - ${c.id}`);
    toArchive += 1;
    if (apply) {
      await db.collection("companies").doc(c.id).update({ status: "archived" });
      const maps = await db.collection("connection_companies").where("companyId", "==", c.id).get();
      for (const m of maps.docs) await m.ref.update({ isActive: false });
    }
  }
}

console.log(`\n${apply ? "✓ Archivé" : "DRY-RUN : à archiver"} : ${toArchive} doublon(s) vide(s).`);
if (!apply) console.log("Relancer avec --apply pour exécuter.");
