// File: services/budget/budgetStore.ts
// Role: persistance Firestore d'un budget prévisionnel — scope STRICT par
// `(companyId, fiscalYear)`. Pattern aligné sur `services/analysisStore.ts`.
//
// Cloisonnement :
//   - L'ID du document est déterministe `{companyId}_{fiscalYear}`. Cela
//     interdit deux budgets concurrents pour le même couple ET facilite
//     les règles Firestore (matcher le pattern d'ID).
//   - La lecture exige `companyId` non vide ET `fiscalYear` numérique —
//     pas de "list all budgets" anonyme : on lit toujours un couple précis.
//   - Le upsert (`saveBudget`) écrase l'éventuel budget existant pour le
//     même couple, mais ne touche JAMAIS un budget d'une autre entreprise.

import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  collection,
  where,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";
import { firestoreDb } from "@/lib/firebase";
import type { BudgetDraft, BudgetRecord } from "@/types/budget";

import { budgetDocId } from "@/services/budget/budgetDocId";
export { budgetDocId };

const COLLECTION = "budgets";

/**
 * Upsert : crée OU remplace le budget pour `(companyId, fiscalYear)`.
 * Aucun risque de duplication — l'ID est déterministe.
 */
export async function saveBudget(draft: BudgetDraft): Promise<BudgetRecord> {
  const id = budgetDocId(draft.companyId, draft.fiscalYear);
  const ref = doc(firestoreDb, COLLECTION, id);
  await setDoc(
    ref,
    {
      ...draft,
      uploadedAt: draft.uploadedAt || new Date().toISOString(),
      _serverTimestamp: serverTimestamp(),
    },
    { merge: false }, // remplace ENTIÈREMENT — pas de résidu d'un budget précédent
  );
  return { ...draft, id };
}

/**
 * Lit le budget d'une entreprise pour une année donnée. Retourne null si
 * absent (cas "vs Budget" doit fallback proprement).
 */
export async function getBudget(
  companyId: string,
  fiscalYear: number,
): Promise<BudgetRecord | null> {
  const id = budgetDocId(companyId, fiscalYear);
  const ref = doc(firestoreDb, COLLECTION, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  // Sanity : on vérifie que le doc lu pointe bien sur le bon couple — détecte
  // les bugs de manipulation directe en console Firestore.
  if (data.companyId !== companyId || data.fiscalYear !== fiscalYear) {
    return null;
  }
  return {
    id: snap.id,
    companyId: data.companyId,
    fiscalYear: data.fiscalYear,
    mappedData: data.mappedData,
    sourceFileName: data.sourceFileName ?? "",
    uploadedBy: data.uploadedBy ?? "",
    uploadedAt:
      typeof data.uploadedAt === "string"
        ? data.uploadedAt
        : data.uploadedAt instanceof Timestamp
          ? data.uploadedAt.toDate().toISOString()
          : new Date().toISOString(),
  };
}

/**
 * Liste tous les budgets importés pour une entreprise (toutes années
 * confondues). Utilisé par la page Documents pour exposer les budgets
 * à côté des analyses comptables. Trié par `fiscalYear` décroissant.
 */
export async function listBudgetsForCompany(
  companyId: string,
): Promise<BudgetRecord[]> {
  if (!companyId) return [];
  const q = query(
    collection(firestoreDb, COLLECTION),
    where("companyId", "==", companyId),
  );
  const snap = await getDocs(q);
  const records: BudgetRecord[] = [];
  snap.forEach((d) => {
    const data = d.data();
    if (data.companyId !== companyId) return;
    records.push({
      id: d.id,
      companyId: data.companyId,
      fiscalYear: data.fiscalYear,
      mappedData: data.mappedData,
      sourceFileName: data.sourceFileName ?? "",
      uploadedBy: data.uploadedBy ?? "",
      uploadedAt:
        typeof data.uploadedAt === "string"
          ? data.uploadedAt
          : data.uploadedAt instanceof Timestamp
            ? data.uploadedAt.toDate().toISOString()
            : new Date().toISOString(),
    });
  });
  return records.sort((a, b) => b.fiscalYear - a.fiscalYear);
}

/**
 * Supprime un budget. Utilisé par l'utilisateur quand il veut retirer un
 * budget importé par erreur (mauvaise année, mauvais fichier).
 */
export async function deleteBudget(
  companyId: string,
  fiscalYear: number,
): Promise<void> {
  const id = budgetDocId(companyId, fiscalYear);
  await deleteDoc(doc(firestoreDb, COLLECTION, id));
}
