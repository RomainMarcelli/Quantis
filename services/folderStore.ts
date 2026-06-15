// File: services/folderStore.ts
// Role: persistance Firestore des dossiers (collection `folders`).
//
// SCOPE PAR ENTREPRISE (Fix C — dossiers par companyId)
// ─────────────────────────────────────────────────────
// Un dossier porte désormais un `companyId` (comme les analyses). Quand une
// entreprise est active, on lit les dossiers de CE companyId → ils sont
// PARTAGÉS entre tous les comptes qui accèdent au dossier (cabinet + dirigeant),
// exactement comme `listUserAnalyses(uid, undefined, companyId)`.
//
// MIGRATION SANS RISQUE (fallback de lecture, pas de backfill destructif)
// ──────────────────────────────────────────────────────────────────────
// Les dossiers créés AVANT ce fix n'ont pas de `companyId` (legacy). Pour ne
// JAMAIS les faire disparaître, `listUserFolders(uid, companyId)` renvoie
// l'UNION de :
//   1. les dossiers du `companyId` (partagés), ET
//   2. les dossiers legacy de l'utilisateur (companyId absent).
// Aucune écriture/suppression automatique sur l'existant : les dossiers legacy
// restent visibles pour leur créateur et sont progressivement remplacés par des
// dossiers scopés à mesure qu'on en crée de nouveaux.
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type QueryDocumentSnapshot
} from "firebase/firestore";
import { firestoreDb } from "@/lib/firebase";
import { FIRM_NO_COMPANY_SCOPE } from "@/lib/scope/companyReadScope";

const COLLECTION = "folders";

export type FolderRecord = {
  id: string;
  userId: string;
  /** Entreprise propriétaire du dossier. `null` = dossier legacy (avant Fix C). */
  companyId: string | null;
  name: string;
  createdAt: string;
};

/**
 * Liste les dossiers visibles dans le périmètre courant.
 * - `companyId` fourni → dossiers du companyId (partagés cabinet↔dirigeant)
 *   UNION les dossiers legacy (sans companyId) de l'utilisateur (fallback pour
 *   ne pas faire disparaître l'existant).
 * - sinon → scope historique par `userId`.
 */
export async function listUserFolders(
  userId: string,
  companyId?: string | null
): Promise<FolderRecord[]> {
  const collectionRef = collection(firestoreDb, COLLECTION);

  // firm_member sans dossier actif (sentinel) → aucun dossier. On NE fait PAS
  // l'union legacy (companyId null) : un cabinet ne doit voir AUCUN dossier
  // tant qu'aucun dossier client n'est sélectionné. Cf. lib/scope/companyReadScope.
  if (companyId === FIRM_NO_COMPANY_SCOPE) {
    return [];
  }

  if (typeof companyId === "string" && companyId.length > 0) {
    const [byCompanySnap, byUserSnap] = await Promise.all([
      getDocs(query(collectionRef, where("companyId", "==", companyId))),
      getDocs(query(collectionRef, where("userId", "==", userId)))
    ]);
    const byId = new Map<string, FolderRecord>();
    for (const d of byCompanySnap.docs) {
      byId.set(d.id, toFolderRecord(d.id, d.data()));
    }
    // Fallback legacy : uniquement les dossiers SANS companyId (ne ré-inclut pas
    // les dossiers rattachés à une AUTRE entreprise).
    for (const d of byUserSnap.docs) {
      if (d.data().companyId == null) {
        byId.set(d.id, toFolderRecord(d.id, d.data()));
      }
    }
    return [...byId.values()].sort((l, r) => l.name.localeCompare(r.name, "fr"));
  }

  const snapshot = await getDocs(query(collectionRef, where("userId", "==", userId)));
  const folders = snapshot.docs.map((docSnapshot) => toFolderRecord(docSnapshot.id, docSnapshot.data()));
  return folders.sort((left, right) => left.name.localeCompare(right.name, "fr"));
}

export async function createUserFolder(
  userId: string,
  folderName: string,
  companyId?: string | null
): Promise<FolderRecord | null> {
  const normalizedName = folderName.trim();
  if (!normalizedName) {
    return null;
  }

  // Anti-doublon dans le périmètre courant (companyId si fourni, sinon user).
  const existingFolders = await listUserFolders(userId, companyId);
  const existing = existingFolders.find((folder) => isSameFolderName(folder.name, normalizedName));
  if (existing) {
    return existing;
  }

  const scopedCompanyId = typeof companyId === "string" && companyId.length > 0 ? companyId : null;
  const docRef = await addDoc(collection(firestoreDb, COLLECTION), {
    userId,
    companyId: scopedCompanyId,
    name: normalizedName,
    nameLower: normalizedName.toLowerCase(),
    createdAt: serverTimestamp()
  });

  return {
    id: docRef.id,
    userId,
    companyId: scopedCompanyId,
    name: normalizedName,
    createdAt: new Date().toISOString()
  };
}

export async function renameUserFoldersByName(
  userId: string,
  previousFolderName: string,
  nextFolderName: string,
  companyId?: string | null
): Promise<number> {
  const normalizedNextName = nextFolderName.trim();
  if (!normalizedNextName) {
    return 0;
  }

  const candidates = await getFolderDocsInScope(userId, companyId);
  const foldersToRename = candidates.filter((docSnapshot) =>
    isSameFolderName(String(docSnapshot.data().name ?? ""), previousFolderName)
  );

  if (!foldersToRename.length) {
    await createUserFolder(userId, normalizedNextName, companyId);
    return 0;
  }

  await Promise.all(
    foldersToRename.map((docSnapshot) =>
      updateDoc(docSnapshot.ref, {
        name: normalizedNextName,
        nameLower: normalizedNextName.toLowerCase()
      })
    )
  );
  return foldersToRename.length;
}

export async function deleteUserFoldersByName(
  userId: string,
  folderName: string,
  companyId?: string | null
): Promise<number> {
  const candidates = await getFolderDocsInScope(userId, companyId);
  const foldersToDelete = candidates.filter((docSnapshot) =>
    isSameFolderName(String(docSnapshot.data().name ?? ""), folderName)
  );

  await Promise.all(foldersToDelete.map((docSnapshot) => deleteDoc(docSnapshot.ref)));
  return foldersToDelete.length;
}

export async function deleteUserFolders(userId: string): Promise<number> {
  const foldersSnapshot = await getDocs(query(collection(firestoreDb, COLLECTION), where("userId", "==", userId)));
  await Promise.all(foldersSnapshot.docs.map((docSnapshot) => deleteDoc(docSnapshot.ref)));
  return foldersSnapshot.docs.length;
}

/**
 * Supprime les DOSSIERS (entités d'affichage) d'une entreprise — appelé au
 * retrait de l'entreprise du portefeuille. NE TOUCHE PAS aux analyses
 * (collection `analyses`), qui restent en base (soft-delete des données).
 *
 * Supprime :
 *   - tous les dossiers `companyId === companyId` (nouveaux dossiers scopés), ET
 *   - les dossiers legacy (sans companyId) de l'utilisateur dont le nom
 *     correspond au nom de l'entreprise retirée (sauf le « Dossier principal »),
 *     pour nettoyer les dossiers fantômes créés avant le Fix C.
 */
export async function deleteFoldersForCompany(params: {
  userId: string;
  companyId: string;
  companyName?: string | null;
  protectedNames?: string[];
}): Promise<number> {
  const { userId, companyId, companyName, protectedNames = [] } = params;
  const collectionRef = collection(firestoreDb, COLLECTION);

  const [byCompanySnap, byUserSnap] = await Promise.all([
    getDocs(query(collectionRef, where("companyId", "==", companyId))),
    getDocs(query(collectionRef, where("userId", "==", userId)))
  ]);

  const protectedLower = new Set(protectedNames.map((n) => n.trim().toLowerCase()));
  const targets = new Map<string, QueryDocumentSnapshot>();

  for (const d of byCompanySnap.docs) {
    targets.set(d.id, d);
  }

  const companyNameLower = companyName?.trim().toLowerCase() ?? "";
  if (companyNameLower && !protectedLower.has(companyNameLower)) {
    for (const d of byUserSnap.docs) {
      const data = d.data();
      const nameLower = String(data.name ?? "").trim().toLowerCase();
      // Legacy uniquement (sans companyId) + nom == entreprise retirée.
      if (data.companyId == null && nameLower === companyNameLower) {
        targets.set(d.id, d);
      }
    }
  }

  await Promise.all([...targets.values()].map((d) => deleteDoc(d.ref)));
  return targets.size;
}

// Docs candidats pour rename/delete par nom, dans le périmètre courant :
// companyId (si fourni) + legacy (sans companyId) de l'utilisateur ; sinon tous
// les dossiers de l'utilisateur (scope historique).
async function getFolderDocsInScope(
  userId: string,
  companyId?: string | null
): Promise<QueryDocumentSnapshot[]> {
  const collectionRef = collection(firestoreDb, COLLECTION);
  if (typeof companyId === "string" && companyId.length > 0) {
    const [byCompanySnap, byUserSnap] = await Promise.all([
      getDocs(query(collectionRef, where("companyId", "==", companyId))),
      getDocs(query(collectionRef, where("userId", "==", userId)))
    ]);
    const byId = new Map<string, QueryDocumentSnapshot>();
    for (const d of byCompanySnap.docs) byId.set(d.id, d);
    for (const d of byUserSnap.docs) {
      if (d.data().companyId == null) byId.set(d.id, d);
    }
    return [...byId.values()];
  }
  const snap = await getDocs(query(collectionRef, where("userId", "==", userId)));
  return snap.docs;
}

function toFolderRecord(id: string, data: Record<string, unknown>): FolderRecord {
  const createdAt =
    data.createdAt instanceof Timestamp
      ? data.createdAt.toDate().toISOString()
      : new Date().toISOString();

  return {
    id,
    userId: String(data.userId ?? ""),
    companyId: typeof data.companyId === "string" && data.companyId ? data.companyId : null,
    name: String(data.name ?? ""),
    createdAt
  };
}

function isSameFolderName(leftFolderName: string, rightFolderName: string): boolean {
  return leftFolderName.trim().toLowerCase() === rightFolderName.trim().toLowerCase();
}
