// File: services/folders/companyFolderAdmin.ts
// Role: création automatique (côté serveur, Admin SDK) du dossier au nom d'une
// entreprise lors de sa création. Centralise la logique pour TOUTES les voies
// de création de Company (ajout manuel cabinet + OAuth Pennylane Firm) afin de
// ne pas dupliquer la création de dossier ni dépendre du client.
//
// Le dossier écrit a EXACTEMENT la même forme que `createUserFolder`
// (services/folderStore.ts, client Web SDK) pour rester lisible par
// `listUserFolders` / `toFolderRecord` :
//   { userId, companyId, name, nameLower, createdAt }
//
// L'Admin SDK bypasse les Firestore rules ; l'isolation est garantie par le
// `companyId` posé sur le dossier (lecture client scopée par companyId via
// canAccessCompany — cf. firestore.rules).

import { Timestamp } from "firebase-admin/firestore";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";

const COLLECTION = "folders";

/**
 * Garantit l'existence d'un dossier au nom de l'entreprise, scopé sur son
 * `companyId`. IDEMPOTENT : si un dossier de même nom existe déjà pour ce
 * companyId, on ne crée rien (pas de doublon). Best-effort : le caller doit
 * traiter l'erreur en non-bloquant (la Company est déjà créée).
 */
export async function ensureCompanyFolder(params: {
  userId: string;
  companyId: string;
  companyName: string;
}): Promise<{ created: boolean; folderId: string | null }> {
  const name = params.companyName.trim();
  if (!name || !params.companyId || !params.userId) {
    return { created: false, folderId: null };
  }

  const db = getFirebaseAdminFirestore();
  const col = db.collection(COLLECTION);

  // Idempotence : un dossier scopé sur ce companyId portant le même nom
  // (insensible à la casse) existe-t-il déjà ?
  const nameLower = name.toLowerCase();
  const existingSnap = await col.where("companyId", "==", params.companyId).get();
  const already = existingSnap.docs.find((d) => {
    const data = d.data();
    const candidate = String(data.nameLower ?? data.name ?? "").trim().toLowerCase();
    return candidate === nameLower;
  });
  if (already) {
    return { created: false, folderId: already.id };
  }

  const docRef = col.doc();
  await docRef.set({
    userId: params.userId,
    companyId: params.companyId,
    name,
    nameLower,
    createdAt: Timestamp.now(),
  });
  return { created: true, folderId: docRef.id };
}
