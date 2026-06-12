// File: services/treasury/manualSummaryStore.ts
// Persistance Firestore d'un BankingSummary IMPORTÉ MANUELLEMENT (Excel).
// Coexiste avec la connexion Bridge — l'utilisateur peut avoir les deux et
// switcher dans la page Trésorerie (voir useTreasurySummary).
//
// Cloisonnement :
//   - ID déterministe `{companyId}` → un seul snapshot manuel par entreprise.
//   - L'écrasement est explicite (setDoc merge:false).
//   - Les règles Firestore (à ajouter à firestore.rules) appliquent
//     `canAccessCompany(companyId)` côté serveur — voir firestore.rules.
"use client";

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { firestoreDb } from "@/lib/firebase";
import type { BankingSummary } from "@/types/banking";

const COLLECTION = "banking_summaries_manual";

export type ManualTreasurySummary = {
  id: string; // = companyId
  companyId: string;
  summary: BankingSummary;
  sourceFileName: string;
  uploadedBy: string;
  uploadedAt: string;
};

export type ManualTreasuryDraft = Omit<ManualTreasurySummary, "id">;

function docId(companyId: string): string {
  if (!companyId) throw new Error("manualSummaryStore: companyId required");
  return companyId;
}

export async function saveManualSummary(
  draft: ManualTreasuryDraft,
): Promise<ManualTreasurySummary> {
  const id = docId(draft.companyId);
  const ref = doc(firestoreDb, COLLECTION, id);
  await setDoc(
    ref,
    {
      ...draft,
      uploadedAt: draft.uploadedAt || new Date().toISOString(),
      _serverTimestamp: serverTimestamp(),
    },
    { merge: false },
  );
  return { ...draft, id };
}

export async function getManualSummary(
  companyId: string,
): Promise<ManualTreasurySummary | null> {
  if (!companyId) return null;
  const ref = doc(firestoreDb, COLLECTION, docId(companyId));
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  if (data.companyId !== companyId) return null;
  return {
    id: snap.id,
    companyId: data.companyId,
    summary: data.summary as BankingSummary,
    sourceFileName: data.sourceFileName ?? "",
    uploadedBy: data.uploadedBy ?? "",
    uploadedAt:
      typeof data.uploadedAt === "string"
        ? data.uploadedAt
        : new Date().toISOString(),
  };
}

export async function deleteManualSummary(companyId: string): Promise<void> {
  if (!companyId) return;
  await deleteDoc(doc(firestoreDb, COLLECTION, docId(companyId)));
}

// Re-export collection for tests / debugging.
export const MANUAL_TREASURY_COLLECTION = collection(firestoreDb, COLLECTION);
