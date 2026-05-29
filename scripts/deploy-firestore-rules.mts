// Déploie firestore.rules sur le projet live via l'API REST Firebase Rules
// (https://firebaserules.googleapis.com), en utilisant le token d'accès en
// mémoire du service account admin (mêmes creds que les autres scripts ; rien
// n'est écrit sur disque). C'est ce que fait `firebase deploy --only
// firestore:rules` sous le capot : (1) créer un ruleset, (2) faire pointer la
// release `cloud.firestore` dessus.
//
// NE TOUCHE AUCUNE DONNÉE — uniquement les règles d'accès.
//
// Usage : npx tsx --env-file=.env scripts/deploy-firestore-rules.mts [--apply]
// Sans --apply : dry-run (compare déployé vs repo, ne publie pas).

import { readFileSync } from "node:fs";
import { cert, getApps, initializeApp } from "firebase-admin/app";

const apply = process.argv.includes("--apply");
const projectId = process.env.FIREBASE_PROJECT_ID!;
const credential = cert({
  projectId,
  clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
  privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, "\n"),
});
if (getApps().length === 0) initializeApp({ credential });

const { access_token: token } = await credential.getAccessToken();
const H = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
const API = "https://firebaserules.googleapis.com/v1";

const localRules = readFileSync("firestore.rules", "utf8");

// État actuel déployé.
const relName = `projects/${projectId}/releases/cloud.firestore`;
const curRel = await (await fetch(`${API}/${relName}`, { headers: H })).json();
let deployedSrc = "";
if (curRel.rulesetName) {
  const rs = await (await fetch(`${API}/${curRel.rulesetName}`, { headers: H })).json();
  deployedSrc = (rs.source?.files || []).map((f: { content: string }) => f.content).join("\n");
}

console.log("=".repeat(64));
console.log(`Déploiement firestore.rules → ${projectId}`);
console.log(`Mode : ${apply ? "APPLY (publication live)" : "DRY-RUN"}`);
console.log("=".repeat(64));
console.log("Ruleset déployé actuel :", curRel.rulesetName ?? "(aucun)");
console.log(`Taille : déployé=${deployedSrc.length} | repo=${localRules.length} chars`);
console.log("Marqueurs (déployé → repo) :");
for (const m of ["match /companies", "match /firms", "canAccessCompany", "isFirmMember"]) {
  console.log(`  ${m.padEnd(20)} : ${deployedSrc.includes(m) ? "✓" : "✗"} → ${localRules.includes(m) ? "✓" : "✗"}`);
}

if (!apply) {
  console.log("\nDRY-RUN terminé. Relancer avec --apply pour publier.");
  process.exit(0);
}

// 1) Créer le ruleset.
const createRes = await fetch(`${API}/projects/${projectId}/rulesets`, {
  method: "POST",
  headers: H,
  body: JSON.stringify({ source: { files: [{ name: "firestore.rules", content: localRules }] } }),
});
const created = await createRes.json();
if (!createRes.ok) {
  console.error("\n✗ Échec création ruleset :", JSON.stringify(created, null, 2));
  process.exit(1);
}
console.log("\n✓ Ruleset créé :", created.name);

// 2) Pointer la release dessus.
const patchRes = await fetch(`${API}/${relName}?updateMask=rulesetName`, {
  method: "PATCH",
  headers: H,
  body: JSON.stringify({ release: { name: relName, rulesetName: created.name } }),
});
const patched = await patchRes.json();
if (!patchRes.ok) {
  console.error("\n✗ Échec mise à jour release :", JSON.stringify(patched, null, 2));
  process.exit(1);
}
console.log("✓ Release cloud.firestore → nouveau ruleset. Règles publiées.");
