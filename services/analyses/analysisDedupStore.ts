// File: services/analyses/analysisDedupStore.ts
// Role: déduplication des documents uploadés par HASH de contenu (SHA-256).
// Un doublon = même contenu binaire, dans le périmètre de la MÊME Company
// (deux entreprises peuvent légitimement avoir des fichiers identiques).
//
// Côté serveur on lit la collection `analyses` via l'Admin SDK (les analyses
// sont persistées côté client mais l'Admin peut les relire). La détection est
// FAIL-OPEN : si l'Admin n'est pas dispo (env manquant, erreur infra), on
// renvoie "pas de doublon" plutôt que de bloquer un upload légitime.

import { createHash } from "node:crypto";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";

const COLLECTION = "analyses";

/**
 * Calcule un hash SHA-256 DÉTERMINISTE pour un ensemble de fichiers. On hashe
 * chaque buffer, on trie les empreintes hex puis on les recombine — ainsi le
 * hash est indépendant de l'ORDRE des fichiers (même lot → même hash). Pour un
 * fichier unique (cas courant), c'est le hash de son contenu (re-haché).
 */
export function computeUploadHash(buffers: Buffer[]): string {
  const perFile = buffers
    .map((b) => createHash("sha256").update(b).digest("hex"))
    .sort();
  return createHash("sha256").update(perFile.join("|")).digest("hex");
}

export type DuplicateMatch = {
  id: string;
  name: string;
  /** ISO date de création de l'analyse existante. */
  date: string;
};

/**
 * Cherche une analyse existante portant le même `fileHash` dans le périmètre
 * de la Company (si `companyId` fourni) ou de l'utilisateur (legacy sans
 * Company). Renvoie la 1re correspondance, ou null si aucune / infra indispo.
 */
export async function findDuplicateAnalysis(params: {
  userId: string;
  companyId?: string | null;
  fileHash: string;
}): Promise<DuplicateMatch | null> {
  const { userId, companyId, fileHash } = params;
  if (!fileHash) return null;

  try {
    const db = getFirebaseAdminFirestore();
    // Scope : par Company si ciblée (un doublon = même contenu DANS la même
    // entreprise), sinon par userId (legacy company_owner sans dossier actif).
    let query = db.collection(COLLECTION).where("fileHash", "==", fileHash);
    query =
      companyId && companyId.length > 0
        ? query.where("companyId", "==", companyId)
        : query.where("userId", "==", userId);

    const snapshot = await query.limit(1).get();
    if (snapshot.empty) return null;

    const docSnap = snapshot.docs[0]!;
    const data = docSnap.data();
    return {
      id: docSnap.id,
      name: typeof data.folderName === "string" ? data.folderName : "Analyse",
      date: resolveCreatedAtIso(data.createdAt),
    };
  } catch (error) {
    // FAIL-OPEN : un échec de la recherche de doublon ne doit JAMAIS bloquer un
    // upload légitime. On log et on considère qu'il n'y a pas de doublon.
    console.warn(
      "[analysisDedup] lookup failed (fail-open, no duplicate enforced):",
      error instanceof Error ? error.message : "unknown"
    );
    return null;
  }
}

function resolveCreatedAtIso(value: unknown): string {
  // Firestore Admin Timestamp expose toDate(); sinon on tente une string ISO.
  if (value && typeof value === "object" && typeof (value as { toDate?: unknown }).toDate === "function") {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      /* ignore */
    }
  }
  if (typeof value === "string") return value;
  return new Date().toISOString();
}
