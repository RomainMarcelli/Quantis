// GET /api/cabinet/portefeuille
// Liste les dossiers (Companies) du cabinet de l'user authentifié avec
// leurs KPIs synthétiques pour affichage dans la vue Portefeuille.
//
// Réservé aux users avec accountType === "firm_member".
//
// Approche firm-driven (refacto cabinet-ux) : on liste toutes les Companies
// dont `firmId === user.firmId`, peu importe leur source. Pour chacune, on
// cherche optionnellement un mapping connection_companies pour enrichir
// avec lastSyncAt / lastSyncStatus / externalCompanyId. Les Companies
// ajoutées manuellement (FEC / Excel / PDF) sans Connection apparaissent
// désormais avec un statut "never" et pas d'externalCompanyId.
//
// L'ancien comportement (mapping-driven) ratait les Companies sans
// mapping — c'est ce bug qui faisait disparaître les ajouts manuels du
// portefeuille.

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { getFirm } from "@/services/companies/firmStore";

export const runtime = "nodejs";

type DossierDto = {
  companyId: string;
  name: string;
  siren: string | null;
  sector: string | null;
  sizeCategory: string | null;
  financeLevel: string | null;
  ownerUserId: string | null;
  // Cycle de vie déduit de la collection `invitations` (cf. enrichCompany) :
  //   "active"  : dirigeant a accepté (ownerUserId transféré ou invitation acceptée)
  //   "invited" : invitation pending non expirée
  //   "pending" : aucune invitation (ou seulement expirées)
  lifecycleStatus: "pending" | "invited" | "active";
  // Statut d'accès du dossier (suspension cabinet). "active" = normal,
  // "suspended" = accès bloqué par le cabinet (réversible).
  companyStatus: "active" | "suspended";
  externalCompanyId: string | null;
  externalCompanyName: string | null;
  connectionId: string | null;
  lastSyncedAt: string | null;
  lastSyncStatus: "success" | "failed" | "in_progress" | "partial" | "never" | "unknown";
  source: string | null;
  kpis: {
    ca: number | null;
    tresorerieNette: number | null;
    vyzorScore: number | null;
    ebitda: number | null;
    resultatNet: number | null;
  };
};

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const db = getFirebaseAdminFirestore();

  // 1. Vérifie firm_member + récupère firmId.
  const userDoc = await db.collection("users").doc(userId).get();
  const userData = userDoc.exists ? userDoc.data() ?? {} : {};
  const accountType = (userData.accountType as string | undefined) ?? "company_owner";
  if (accountType !== "firm_member") {
    return NextResponse.json(
      { error: "Accès réservé aux comptes cabinet (firm_member)." },
      { status: 403 }
    );
  }
  const firmId = userData.firmId as string | undefined;
  if (!firmId) {
    return NextResponse.json(
      { error: "Aucun cabinet rattaché à votre compte." },
      { status: 404 }
    );
  }
  const firm = await getFirm(firmId);
  if (!firm) {
    return NextResponse.json({ error: "Cabinet introuvable." }, { status: 404 });
  }
  if (!firm.memberUserIds.includes(userId)) {
    return NextResponse.json(
      { error: "Vous n'êtes pas membre de ce cabinet." },
      { status: 403 }
    );
  }

  // 2. Liste les Companies du cabinet (firm-driven). On ne montre que les
  //    dossiers ACTIFS : un dossier SUSPENDU (retiré du portefeuille → entreprise
  //    bloquée) DISPARAÎT de la liste et n'y réapparaît qu'à la réactivation
  //    (acceptation d'une demande). archived/closed sont aussi exclus. Égalité
  //    simple `firmId` + filtre en mémoire → pas d'index composite requis.
  const companiesSnap = await db
    .collection("companies")
    .where("firmId", "==", firmId)
    .get();
  const companiesRaw: Array<Record<string, unknown> & { id: string }> = companiesSnap.docs.map(
    (d) => ({ ...(d.data() as Record<string, unknown>), id: d.id })
  );
  const companies = companiesRaw.filter((c) => {
    const status = typeof c.status === "string" ? c.status : "active";
    return status === "active";
  });

  // 3. Pour chaque Company, on enrichit avec mapping (sync) + analyse (KPIs).
  // Perf : enrichissements en parallèle (Promise.all) au lieu d'une boucle
  // séquentielle. Avec ~20 dossiers et 3-4 reads Firestore chacun, on passe
  // de 60+ round-trips séquentiels à ~4 round-trips parallèles.
  const dossiers = await Promise.all(
    companies.map((company) => enrichCompany(db, userId, company, firm.memberUserIds))
  );

  return NextResponse.json(
    {
      firm: { firmId: firm.firmId, name: firm.name },
      dossiers,
      total: dossiers.length,
    },
    { status: 200 }
  );
}

type FirestoreDb = ReturnType<typeof getFirebaseAdminFirestore>;

async function enrichCompany(
  db: FirestoreDb,
  userId: string,
  company: Record<string, unknown> & { id: string },
  firmMemberIds: string[]
): Promise<DossierDto> {
    const companyId = company.id;
    const name = String(company.name ?? "Sans nom");
    const source = typeof company.source === "string" ? company.source : null;
    const ownerUserId = typeof company.ownerUserId === "string" ? company.ownerUserId : null;

    // Cycle de vie via la collection `invitations` (source de vérité fiable :
    // ownerUserId vaut l'uid du cabinet à la création, pas null).
    let lifecycleStatus: DossierDto["lifecycleStatus"] = "pending";
    try {
      const invSnap = await db
        .collection("invitations")
        .where("companyId", "==", companyId)
        .get();
      const nowMs = Date.now();
      let hasAccepted = false;
      let hasPending = false;
      for (const d of invSnap.docs) {
        const inv = d.data();
        if (inv.status === "accepted") hasAccepted = true;
        else if (inv.status === "pending") {
          const exp = inv.expiresAt as { toDate?: () => Date } | undefined;
          const expired = exp?.toDate ? exp.toDate().getTime() < nowMs : false;
          if (!expired) hasPending = true;
        }
      }
      // ownerUserId transféré à un non-membre du cabinet = dirigeant actif.
      const ownerIsDirigeant = ownerUserId !== null && !firmMemberIds.includes(ownerUserId);
      lifecycleStatus = hasAccepted || ownerIsDirigeant ? "active" : hasPending ? "invited" : "pending";
    } catch {
      /* swallow — best effort, défaut "pending" */
    }

    // Mapping optionnel (les ajouts manuels n'en ont pas).
    let connectionId: string | null = null;
    let externalCompanyId: string | null = null;
    let externalCompanyName: string | null = null;
    let lastSyncedAt: string | null = null;
    let lastSyncStatus: DossierDto["lastSyncStatus"] = "never";
    try {
      const mappingSnap = await db
        .collection("connection_companies")
        .where("companyId", "==", companyId)
        .where("isActive", "==", true)
        .limit(1)
        .get();
      if (!mappingSnap.empty) {
        const mapping = mappingSnap.docs[0]!.data();
        connectionId = (mapping.connectionId as string | null) ?? null;
        externalCompanyId = (mapping.externalCompanyId as string | null) ?? null;
        externalCompanyName = (mapping.externalCompanyName as string | null) ?? null;
        if (connectionId) {
          const connSnap = await db.collection("connections").doc(connectionId).get();
          if (connSnap.exists) {
            const cd = connSnap.data() ?? {};
            lastSyncedAt = (cd.lastSyncAt as string | null) ?? null;
            const status = cd.lastSyncStatus as string | undefined;
            if (
              status === "success" ||
              status === "failed" ||
              status === "in_progress" ||
              status === "partial" ||
              status === "never"
            ) {
              lastSyncStatus = status;
            }
          }
        }
      }
    } catch {
      /* swallow — read best effort */
    }

    // Dernière analyse pour les KPIs synthétiques (CA, tn, ebitda, score).
    // 18/05/2026 : on filtre par la source active du dossier (lue depuis
    // users/{uid}/settings/dataSources_{companyId}) pour que les KPIs
    // portefeuille soient COHÉRENTS avec ceux affichés sur /synthese
    // (qui filtre aussi par activeAccountingSource). Sans filtre, on
    // mélangerait analyses Pennylane / MyU / Excel d'un même dossier
    // et le portefeuille remonterait des chiffres divergents.
    let ca: number | null = null;
    let tresorerieNette: number | null = null;
    let vyzorScore: number | null = null;
    let ebitda: number | null = null;
    let resultatNet: number | null = null;
    try {
      // Source active du dossier.
      const dsSnap = await db
        .collection("users")
        .doc(userId)
        .collection("settings")
        .doc(`dataSources_${companyId}`)
        .get();
      const dsData = dsSnap.exists ? dsSnap.data() ?? {} : {};
      const activeSource =
        typeof dsData.activeAccountingSource === "string"
          ? (dsData.activeAccountingSource as string)
          : null;
      const activeFolder =
        typeof dsData.activeFecFolderName === "string"
          ? (dsData.activeFecFolderName as string)
          : null;

      // D3 (Option A) — scope par companyId SEUL (filtre userId retiré) : un
      // dossier montre toutes ses analyses, créées par le cabinet ET par le
      // dirigeant (continuité au transfert). L'accès est déjà borné en amont
      // (companies filtrées par firmId du cabinet).
      const analysesSnap = await db
        .collection("analyses")
        .where("companyId", "==", companyId)
        .get();
      const analysesAll: Array<Record<string, unknown> & { id: string }> =
        analysesSnap.docs.map((d) => ({
          ...(d.data() as Record<string, unknown>),
          id: d.id,
        }));

      // Filtre par source active. Sans source définie, on prend toutes
      // les analyses (rétrocompat — dossiers sans source choisie restent
      // visibles avec un best-effort KPIs depuis l'analyse la + récente).
      const analyses = analysesAll
        .filter((a) => {
          if (!activeSource) return true;
          const sm = a.sourceMetadata as { provider?: string } | undefined;
          const provider = sm?.provider;
          if (activeSource === "fec") {
            if (provider !== "fec" && provider !== "upload") return false;
            if (activeFolder) {
              const folder = typeof a.folderName === "string" ? a.folderName : "";
              return folder.trim().toLowerCase() === activeFolder.toLowerCase();
            }
            return true;
          }
          return provider === activeSource;
        })
        .sort((a, b) => {
          const av = String((a as Record<string, unknown>).createdAt ?? "");
          const bv = String((b as Record<string, unknown>).createdAt ?? "");
          return bv.localeCompare(av);
        });

      if (analyses.length > 0) {
        const latest = analyses[0]! as Record<string, unknown>;
        const kpis = latest.kpis as Record<string, number | null> | undefined;
        const mapped = latest.mappedData as Record<string, number | null> | undefined;
        if (kpis) {
          if (typeof kpis.ca === "number") ca = kpis.ca;
          if (typeof kpis.tn === "number") tresorerieNette = kpis.tn;
          if (typeof kpis.ebitda === "number") ebitda = kpis.ebitda;
          if (typeof kpis.resultat_net === "number") resultatNet = kpis.resultat_net;
          if (resultatNet === null && typeof kpis.resultatNet === "number") {
            resultatNet = kpis.resultatNet;
          }
        }
        if (ca === null && mapped && typeof mapped.total_prod_expl === "number") {
          ca = mapped.total_prod_expl;
        }
        // Fallback résultat net via mappedData.resultat_exercice si pas de kpi.
        if (resultatNet === null && mapped && typeof mapped.resultat_exercice === "number") {
          resultatNet = mapped.resultat_exercice;
        }
        const score = latest.quantisScore as { vyzor_score?: number } | undefined;
        if (score && typeof score.vyzor_score === "number") {
          vyzorScore = score.vyzor_score;
        }
      }
    } catch {
      /* swallow */
    }

    return {
      companyId,
      name,
      siren: typeof company.siren === "string" ? company.siren : null,
      sector: typeof company.sector === "string" ? company.sector : null,
      sizeCategory: typeof company.sizeCategory === "string" ? company.sizeCategory : null,
      financeLevel: typeof company.financeLevel === "string" ? company.financeLevel : null,
      ownerUserId,
      lifecycleStatus,
      companyStatus: company.status === "suspended" ? "suspended" : "active",
      externalCompanyId,
      externalCompanyName,
      connectionId,
      lastSyncedAt,
      lastSyncStatus,
      source,
      kpis: { ca, tresorerieNette, vyzorScore, ebitda, resultatNet },
    };
}
