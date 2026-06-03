// File: services/companies/companyDataPurge.ts
// Role: suppression DÉFINITIVE des données (analyses + dossiers) d'une Company
// — étape 2 (optionnelle, sur confirmation utilisateur) du retrait du
// portefeuille. Irréversible.
//
// SCOPE STRICT — IMPORTANT
// ────────────────────────
// Toutes les requêtes filtrent EXACTEMENT sur `companyId == params.companyId`.
// Aucun élément d'une autre entreprise ne peut être touché. Pas de fallback
// par userId ni par nom de dossier : si un doc n'a pas le bon companyId, on
// le laisse intact.
//
// Admin SDK : bypass des Firestore rules, autorisation faite par le caller
// via requireCompanyAccess en frontière (cf. route DELETE companies/[id]/data).

import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";

const ANALYSES = "analyses";
const FOLDERS = "folders";

export type PurgeResult = {
  analysesDeleted: number;
  foldersDeleted: number;
};

/**
 * Supprime définitivement TOUTES les analyses et tous les dossiers dont
 * `companyId === params.companyId`. NE TOUCHE PAS aux entités d'autres
 * companies, ni aux dossiers legacy (companyId null) — ces derniers
 * pourraient avoir été partagés avec d'autres dossiers et seraient
 * dangereux à purger ici.
 *
 * `companyId` doit être une chaîne non vide ; sinon on refuse (garde-fou
 * contre une suppression massive accidentelle).
 */
export async function purgeCompanyData(params: {
  companyId: string;
}): Promise<PurgeResult> {
  const companyId = params.companyId?.trim();
  if (!companyId) {
    throw new Error("purgeCompanyData: companyId requis (non vide).");
  }

  const db = getFirebaseAdminFirestore();

  const [analysesSnap, foldersSnap] = await Promise.all([
    db.collection(ANALYSES).where("companyId", "==", companyId).get(),
    db.collection(FOLDERS).where("companyId", "==", companyId).get(),
  ]);

  // Garde-fou défensif : on revérifie qu'aucun document ramené n'a un
  // companyId différent (impossible en théorie via la query, mais on
  // documente l'invariant explicitement).
  const analysesDocs = analysesSnap.docs.filter(
    (d) => String(d.data().companyId ?? "") === companyId
  );
  const foldersDocs = foldersSnap.docs.filter(
    (d) => String(d.data().companyId ?? "") === companyId
  );

  // Batched delete (max 500 ops par batch en Firestore Admin).
  await deleteInBatches([...analysesDocs.map((d) => d.ref), ...foldersDocs.map((d) => d.ref)]);

  return {
    analysesDeleted: analysesDocs.length,
    foldersDeleted: foldersDocs.length,
  };
}

async function deleteInBatches(
  refs: FirebaseFirestore.DocumentReference[]
): Promise<void> {
  if (refs.length === 0) return;
  const db = getFirebaseAdminFirestore();
  const CHUNK = 400;
  for (let i = 0; i < refs.length; i += CHUNK) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + CHUNK)) batch.delete(ref);
    await batch.commit();
  }
}
