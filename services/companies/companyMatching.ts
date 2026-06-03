// File: services/companies/companyMatching.ts
// Role: helper de matching Connection → Company (Sprint B).
//
// Quand un callback OAuth Firm Pennylane retourne 3 dossiers clients,
// pour chacun on appelle `findOrCreateCompanyForConnection` qui :
//   - cherche un mapping existant via (connectionId, externalCompanyId)
//   - si trouvé : récupère la Company existante (réutilisation)
//   - sinon : crée une nouvelle Company + le caller s'occupe de créer
//     le mapping correspondant via connectionCompanyStore.createMapping
//
// Brief 17/05/2026 (audit-sprint-B Q1) : matching strict par
// (provider, externalCompanyId) — pas de matching cross-provider par
// SIREN en Sprint B. Si l'user reconnecte un dossier Pennylane déjà
// présent côté MyU avec le même SIREN, ce seront 2 Companies distinctes.

import { createCompany, getCompany } from "@/services/companies/companyStore";
import { findMappingByExternalRef } from "@/services/companies/connectionCompanyStore";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import type {
  CompanyRecord,
  CompanySource,
} from "@/services/companies/types";

const COMPANIES_COLLECTION = "companies";

/**
 * Cherche une Company active pour ce cabinet correspondant déjà à ce
 * dossier provider — clé (firmId, externalCompanyId, source). Utilisé
 * quand on n'a pas de mapping (cas re-OAuth Firm : nouvelle Connection,
 * pas encore de mapping vers les Companies existantes) pour éviter de
 * dupliquer un dossier qu'on avait déjà importé.
 */
async function findFirmCompanyByExternalRef(
  firmId: string,
  source: CompanySource,
  externalCompanyId: string
): Promise<CompanyRecord | null> {
  const db = getFirebaseAdminFirestore();
  // 4 equality conditions Firestore exige un composite index non
  // provisionné en prod (FAILED_PRECONDITION). On query par firmId
  // seul (ok via index single-field auto) puis on filtre source +
  // externalCompanyId + status côté JS. N companies par cabinet est
  // petit (<200 en pratique) → acceptable.
  const snap = await db
    .collection(COMPANIES_COLLECTION)
    .where("firmId", "==", firmId)
    .get();
  if (snap.empty) return null;
  const matches = snap.docs
    .map((d) => ({ ...(d.data() as Omit<CompanyRecord, "id">), id: d.id }))
    .filter(
      (c) =>
        c.status === "active" &&
        c.source === source &&
        c.externalCompanyId === externalCompanyId
    );
  if (matches.length === 0) return null;
  // Plus ancienne d'abord = canonique. createdAt peut être Timestamp ou string ISO.
  matches.sort((a, b) => {
    const aT =
      typeof a.createdAt === "string"
        ? Date.parse(a.createdAt)
        : (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    const bT =
      typeof b.createdAt === "string"
        ? Date.parse(b.createdAt)
        : (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    return aT - bT;
  });
  return matches[0]!;
}

export interface FindOrCreateCompanyParams {
  userId: string;
  connectionId: string;
  source: CompanySource;
  /**
   * ID externe côté provider (ex: Pennylane company_id). Clé de matching.
   */
  externalCompanyId: string;
  /**
   * Métadonnées du dossier — utilisées UNIQUEMENT lors de la création.
   * Si la Company existe déjà, les champs ne sont PAS écrasés (Sprint B
   * — pas de sync de métadonnées en automatique pour éviter d'écraser
   * une saisie utilisateur).
   */
  companyMetadata: {
    name?: string;
    siren?: string;
  };
  /**
   * Brief 17/05/2026 : firmId à rattacher quand la Company est créée via
   * un OAuth Firm (callback Pennylane cabinet). Sans ce champ, la Company
   * n'apparaît PAS dans /api/cabinet/portefeuille qui filtre sur firmId.
   * Si la Company existe déjà sans firmId et qu'on en fournit un, on
   * fait un backfill (update) pour la rendre visible dans le portefeuille.
   */
  firmId?: string;
}

export interface FindOrCreateCompanyResult {
  company: CompanyRecord;
  /**
   * `true` si une nouvelle Company a été créée, `false` si on a réutilisé
   * une Company existante via mapping. Utile pour le caller qui veut
   * logger / compter / dispatcher.
   */
  isNew: boolean;
}

/**
 * Trouve ou crée une Company correspondant à un dossier provider.
 *
 * Algorithme :
 *   1. Cherche un mapping existant `(connectionId, externalCompanyId)`.
 *   2. Si trouvé → récupère la Company + retourne `{ company, isNew: false }`.
 *      Cas Sprint B : reconnexion / re-sync — on réutilise.
 *   3. Si pas trouvé → crée une nouvelle Company via companyStore et
 *      retourne `{ company, isNew: true }`. Le caller doit ensuite créer
 *      le mapping `connection_companies` correspondant.
 *
 * NB : ce helper NE crée PAS le mapping lui-même. C'est le caller qui
 * gère cette étape (typiquement le callback OAuth Firm) — permet de
 * batcher proprement la création des mappings après plusieurs appels.
 */
export async function findOrCreateCompanyForConnection(
  params: FindOrCreateCompanyParams
): Promise<FindOrCreateCompanyResult> {
  const externalCompanyId = params.externalCompanyId.trim();
  if (!externalCompanyId) {
    throw new Error(
      "[companyMatching] externalCompanyId requis pour identifier le dossier provider."
    );
  }

  // 1. Cherche un mapping existant pour cette Connection + ce dossier.
  const existingMapping = await findMappingByExternalRef(
    params.connectionId,
    externalCompanyId
  );

  if (existingMapping) {
    const existingCompany = await getCompany(existingMapping.companyId);
    if (existingCompany) {
      // Backfill firmId : si la Company existante n'en a pas mais qu'on
      // en fournit un (cas migration des Companies créées avant le fix
      // 17/05/2026 sans firmId), on patch pour la rendre visible dans
      // /api/cabinet/portefeuille.
      let companyToReturn = existingCompany;
      if (params.firmId && !existingCompany.firmId) {
        const { updateCompany } = await import("@/services/companies/companyStore");
        await updateCompany(existingCompany.id, { firmId: params.firmId });
        companyToReturn = { ...existingCompany, firmId: params.firmId };
        console.info(
          `[companyMatching] backfill firmId=${params.firmId} on company=${existingCompany.id}`
        );
      }
      console.info(
        `[companyMatching] reuse company=${companyToReturn.id} ` +
          `for connection=${params.connectionId} externalCompanyId=${externalCompanyId}`
      );
      return { company: companyToReturn, isNew: false };
    }
    // Cas dégénéré : le mapping existe mais la Company a été supprimée
    // (hors-script, manuel console). On log + on retombe sur la création.
    console.warn(
      `[companyMatching] mapping ${existingMapping.id} orphelin ` +
        `(company ${existingMapping.companyId} introuvable) — création d'une nouvelle Company`
    );
  }

  // 2. Fallback firm-driven : avec un firmId, on cherche une Company
  //    déjà importée pour ce dossier provider dans CE cabinet, peu
  //    importe la Connection. Cas typique : re-OAuth Firm — nouvelle
  //    Connection, donc step 1 ne trouve rien, mais la Company existe
  //    déjà côté firm. Sans ce fallback on dupliquait la Company à
  //    chaque ré-OAuth (audit 18/05/2026 : 4 doublons A&A constatés).
  if (params.firmId) {
    const existing = await findFirmCompanyByExternalRef(
      params.firmId,
      params.source,
      externalCompanyId
    );
    if (existing) {
      console.info(
        `[companyMatching] reuse firm company=${existing.id} firmId=${params.firmId} ` +
          `externalCompanyId=${externalCompanyId} (no mapping, firm-driven match)`
      );
      return { company: existing, isNew: false };
    }
  }

  // 3. Crée une nouvelle Company.
  const name = params.companyMetadata.name?.trim() || `Dossier ${externalCompanyId}`;
  const siren = params.companyMetadata.siren?.trim() || undefined;

  const company = await createCompany({
    ownerUserId: params.userId,
    firmId: params.firmId,
    name,
    siren,
    source: params.source,
    status: "active",
    externalCompanyId,
  });

  console.info(
    `[companyMatching] create company=${company.id} name="${name}" ` +
      `source=${params.source} externalCompanyId=${externalCompanyId} for user=${params.userId}`
  );

  // Création auto du dossier au nom de l'entreprise (parité avec l'ajout manuel
  // cabinet). Scopé sur le companyId → cloisonné + partagé cabinet↔dirigeant.
  // Best-effort : ne bloque pas la création de la Company / le flow OAuth.
  try {
    const { ensureCompanyFolder } = await import(
      "@/services/folders/companyFolderAdmin"
    );
    await ensureCompanyFolder({
      userId: params.userId,
      companyId: company.id,
      companyName: name,
    });
  } catch (folderError) {
    console.warn(
      "[companyMatching] ensureCompanyFolder failed (non-blocking)",
      folderError
    );
  }

  return { company, isNew: true };
}
