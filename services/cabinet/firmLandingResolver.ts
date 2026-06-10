// File: services/cabinet/firmLandingResolver.ts
// Role: décide quelle Company "amorcer" pour un firm_member au moment du login.
//
// Règle UX (demande Romain) : si le cabinet possède déjà au moins une Company
// avec des analyses, on n'oblige plus l'utilisateur à passer par la liste
// portefeuille → on l'amène directement sur /synthese de la Company la plus
// récemment alimentée. Si AUCUNE Company n'a d'analyse, on reste sur le
// portefeuille (point d'entrée normal du cabinet).
//
// Fonction pure côté service : prend en entrée le Firestore admin + firmId,
// retourne `{ recentCompanyId, hasAnyAnalysis, totalCompanies }`. Aucune
// dépendance HTTP/Next : facilite les tests unitaires (mock Firestore admin).

import type { Firestore } from "firebase-admin/firestore";

export interface FirmLandingTarget {
  /** Nombre de Companies actives du cabinet (informatif, utile pour debug). */
  totalCompanies: number;
  /** True dès qu'au moins une Company du cabinet a une analyse. */
  hasAnyAnalysis: boolean;
  /**
   * companyId de la Company à amorcer comme `activeCompanyId` côté client,
   * ou null s'il n'y a aucune analyse. Pour le moment : la Company à laquelle
   * appartient l'analyse la plus récente (createdAt desc).
   */
  recentCompanyId: string | null;
}

const ANALYSES_PER_COMPANY_LIMIT = 1;
// Firestore "in" supporte au max 30 valeurs depuis Firestore SDK v10.
// Au-delà on parallélise via plusieurs requêtes "where in" disjointes.
const FIRESTORE_IN_BATCH = 30;

/**
 * Résout la cible de landing post-auth pour un firm_member.
 *
 * Stratégie :
 *  1. Récupère les Companies actives du cabinet (`companies.firmId == firmId && status == "active"`).
 *  2. Si aucune Company → `{ recentCompanyId: null, hasAnyAnalysis: false }`.
 *  3. Sinon, pour ces Companies, cherche l'analyse la plus récente
 *     (par batches `where companyId in [...]`, tri en mémoire sur createdAt
 *     desc → 1 seul "top 1" remporte).
 *  4. Renvoie le `companyId` du gagnant, ou null si aucune analyse.
 *
 * On ne fait PAS de requête `analyses.firmId == ...` parce que la collection
 * `analyses` n'a pas (historiquement) ce champ — la propriété d'une analyse
 * passe par `companyId` (Company → Firm). Voir multi-tenant audit.
 */
export async function resolveFirmLandingTarget(
  db: Firestore,
  firmId: string
): Promise<FirmLandingTarget> {
  if (!firmId) {
    return { totalCompanies: 0, hasAnyAnalysis: false, recentCompanyId: null };
  }

  const companiesSnap = await db
    .collection("companies")
    .where("firmId", "==", firmId)
    .where("status", "==", "active")
    .get();
  const companyIds = companiesSnap.docs.map((d) => d.id);
  if (companyIds.length === 0) {
    return { totalCompanies: 0, hasAnyAnalysis: false, recentCompanyId: null };
  }

  // Pour chaque batch (≤30), on récupère l'analyse la plus récente. Puis on
  // garde le maximum global. Firestore admin supporte `orderBy + limit` après
  // un `where ... in`, mais nécessite un index composite — on reste défensif
  // en récupérant N analyses puis en triant en mémoire (les volumes par
  // cabinet sont faibles : qq dizaines d'analyses au plus).
  let best: { companyId: string; createdAt: string } | null = null;
  let hasAnyAnalysis = false;

  for (let i = 0; i < companyIds.length; i += FIRESTORE_IN_BATCH) {
    const batch = companyIds.slice(i, i + FIRESTORE_IN_BATCH);
    const snap = await db
      .collection("analyses")
      .where("companyId", "in", batch)
      .get();
    if (snap.empty) continue;
    hasAnyAnalysis = true;
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as { companyId?: string; createdAt?: string } | undefined;
      const companyId = typeof data?.companyId === "string" ? data.companyId : null;
      const createdAt = typeof data?.createdAt === "string" ? data.createdAt : "";
      if (!companyId) continue;
      if (!best || createdAt.localeCompare(best.createdAt) > 0) {
        best = { companyId, createdAt };
      }
    }
    void ANALYSES_PER_COMPANY_LIMIT; // reserved pour un futur top-1 par batch
  }

  return {
    totalCompanies: companyIds.length,
    hasAnyAnalysis,
    recentCompanyId: best?.companyId ?? null,
  };
}
