// File: app/api/cabinet/connections/[connectionId]/mappings/route.ts
//
// GET    : liste les mappings d'une Connection (pour alimenter le picker).
// PATCH  : active/désactive les mappings selon la sélection du picker.
//
// Sprint C Tâche 4. Auth obligatoire + ownership de la Connection vérifié.

import { NextResponse, type NextRequest } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";
import { getUserConnectionById } from "@/services/integrations/storage/connectionStore";
import { getCompany, archiveCompany, updateCompany } from "@/services/companies/companyStore";

export const runtime = "nodejs";

const MAPPINGS_COLLECTION = "connection_companies";

type MappingDto = {
  id: string;
  connectionId: string;
  companyId: string;
  externalCompanyId: string;
  externalCompanyName: string | null;
  isActive: boolean;
};

// ─── GET ─────────────────────────────────────────────────────────────────

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ connectionId: string }> }
) {
  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const { connectionId } = await context.params;

  // Vérifie l'ownership de la Connection.
  const connection = await getUserConnectionById(userId, connectionId);
  if (!connection) {
    return NextResponse.json({ error: "Connection introuvable ou accès refusé." }, { status: 403 });
  }

  // Liste tous les mappings (actifs + inactifs) pour cette Connection.
  // Le picker doit voir l'état complet pour permettre réactivation.
  const db = getFirebaseAdminFirestore();
  const snap = await db
    .collection(MAPPINGS_COLLECTION)
    .where("connectionId", "==", connectionId)
    .where("userId", "==", userId) // double check defense-in-depth
    .get();

  const mappings: MappingDto[] = snap.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      connectionId: String(data.connectionId ?? ""),
      companyId: String(data.companyId ?? ""),
      externalCompanyId: String(data.externalCompanyId ?? ""),
      externalCompanyName:
        typeof data.externalCompanyName === "string" ? data.externalCompanyName : null,
      isActive: Boolean(data.isActive),
    };
  });

  return NextResponse.json({ mappings }, { status: 200 });
}

// ─── PATCH ───────────────────────────────────────────────────────────────

type PatchBody = {
  /** Liste des IDs de mappings à activer. Les autres mappings de la
   *  Connection seront désactivés. */
  activatedMappingIds?: unknown;
};

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ connectionId: string }> }
) {
  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const { connectionId } = await context.params;

  const connection = await getUserConnectionById(userId, connectionId);
  if (!connection) {
    return NextResponse.json({ error: "Connection introuvable ou accès refusé." }, { status: 403 });
  }

  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  if (!Array.isArray(body.activatedMappingIds)) {
    return NextResponse.json(
      { error: "activatedMappingIds doit être un tableau." },
      { status: 400 }
    );
  }
  const activated = new Set<string>(
    body.activatedMappingIds
      .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      .map((id) => id.trim())
  );

  // Récupère tous les mappings de la Connection (scope userId pour défense).
  const db = getFirebaseAdminFirestore();
  const snap = await db
    .collection(MAPPINGS_COLLECTION)
    .where("connectionId", "==", connectionId)
    .where("userId", "==", userId)
    .get();

  let activatedCount = 0;
  let deactivatedCount = 0;
  const now = Timestamp.now();
  const batch = db.batch();
  for (const doc of snap.docs) {
    const wantActive = activated.has(doc.id);
    const current = Boolean(doc.data().isActive);
    if (current === wantActive) continue;
    batch.update(doc.ref, { isActive: wantActive, updatedAt: now });
    if (wantActive) activatedCount += 1;
    else deactivatedCount += 1;
  }
  await batch.commit();

  // Respect du choix du picker : un dossier NON sélectionné ne doit pas rester
  // dans le portefeuille. Le callback firm crée 1 Company par société Pennylane
  // (eager) — on ARCHIVE (status=archived → exclu du portefeuille) celles qui ne
  // sont pas sélectionnées, et on DÉSARCHIVE celles qu'on (ré)active.
  // Gardes anti-casse : on ne touche QU'aux dossiers d'import cabinet
  // (source "pennylane_oauth"), VIDES (aucune analyse) et TOUJOURS possédés par
  // le cabinet (jamais un dossier transféré à un dirigeant ou contenant des données).
  let archivedCount = 0;
  let unarchivedCount = 0;
  for (const doc of snap.docs) {
    const companyId = String(doc.data().companyId ?? "");
    if (!companyId) continue;
    const wantActive = activated.has(doc.id);
    try {
      const company = await getCompany(companyId);
      if (!company || company.ownerUserId !== userId) continue; // transféré dirigeant → on garde
      if (wantActive) {
        if (company.status === "archived") {
          await updateCompany(companyId, { status: "active" });
          unarchivedCount += 1;
        }
        continue;
      }
      // Non sélectionné : archive seulement si import cabinet vide.
      if (company.status !== "active") continue;
      if (company.source !== "pennylane_oauth") continue;
      const hasAnalyses = !(
        await db.collection("analyses").where("companyId", "==", companyId).limit(1).get()
      ).empty;
      if (hasAnalyses) continue;
      await archiveCompany(companyId);
      archivedCount += 1;
    } catch {
      /* best-effort : ne bloque pas l'activation */
    }
  }

  console.info(
    `[cabinet/mappings] connection=${connectionId} userId=${userId} ` +
      `→ activated=${activatedCount} deactivated=${deactivatedCount} ` +
      `archived=${archivedCount} unarchived=${unarchivedCount}`
  );

  // Audit 18/05/2026 : sans trigger explicite, l'activation n'écrit que
  // isActive=true côté Firestore — aucun appel Pennylane → les dossiers
  // restent vides (lastSyncStatus=never). On lance un sync best-effort
  // pour TOUS les mappings actifs de la connection (fire-and-forget).
  //
  // Idempotent côté trigger : on fire dès que le PATCH demande au moins
  // un mapping actif, MÊME si l'état Firestore était déjà à isActive=true
  // (cas : user clique "Activer" depuis le picker pour relancer un sync
  // sur un dossier déjà activé). Sans ça, le bouton ne servait plus à rien
  // après la 1re activation.
  const wantsAtLeastOneActive = activated.size > 0;
  const isFirmConnection =
    connection.provider === "pennylane" && connection.providerSub === "pennylane_firm";
  if (wantsAtLeastOneActive && isFirmConnection) {
    void triggerFirmSyncInBackground(userId, connectionId);
  }

  return NextResponse.json(
    {
      connectionId,
      activated: activatedCount,
      deactivated: deactivatedCount,
      syncTriggered: wantsAtLeastOneActive && isFirmConnection,
    },
    { status: 200 }
  );
}

async function triggerFirmSyncInBackground(userId: string, connectionId: string): Promise<void> {
  try {
    const { runSync, DEFAULT_INITIAL_PERIOD_MONTHS } = await import(
      "@/services/integrations/sync/syncOrchestrator"
    );
    const { buildAndPersistAnalysisFromSync } = await import(
      "@/services/integrations/sync/buildAnalysisFromSync"
    );
    const { listMappingsForConnection } = await import(
      "@/services/companies/connectionCompanyStore"
    );
    const { deleteAllEntitiesForConnection } = await import(
      "@/services/integrations/storage/entityStore"
    );

    const mappings = (await listMappingsForConnection(connectionId)).filter((m) => m.isActive);
    if (mappings.length === 0) {
      console.info(`[cabinet/mappings] no active mappings on connection=${connectionId}, skip sync`);
      return;
    }

    const periodEnd = new Date();
    const periodStart = new Date();
    periodStart.setMonth(periodStart.getMonth() - DEFAULT_INITIAL_PERIOD_MONTHS);

    // Séquentiel par company : EntityBase n'a pas de externalCompanyId,
    // donc 2 syncs parallèles écraseraient les entries l'un de l'autre.
    // On fait wipe → sync targeted → build analyse companyId-tagged, par dossier.
    let okCount = 0;
    for (const mapping of mappings) {
      try {
        await deleteAllEntitiesForConnection(userId, connectionId);
        const report = await runSync({
          userId,
          connectionId,
          options: { mode: "initial", targetCompanyId: mapping.externalCompanyId },
        });
        if (report.status === "success" || report.status === "partial") {
          await buildAndPersistAnalysisFromSync({
            userId,
            connectionId,
            companyId: mapping.companyId,
            // Permet à fetchTrialBalance d'envoyer X-Company-Id (Pennylane Firm
            // exige ce header sur /trial_balance — sans lui, 400 "Missing
            // company id" → fallback sur entries qui ne calcule pas le CA).
            externalCompanyId: mapping.externalCompanyId,
            periodStart,
            periodEnd,
          });
          okCount += 1;
          console.info(
            `[cabinet/mappings] sync+analyse OK company=${mapping.companyId} ` +
              `ext=${mapping.externalCompanyId}`
          );
        } else {
          console.warn(
            `[cabinet/mappings] sync failed company=${mapping.companyId} ` +
              `ext=${mapping.externalCompanyId} status=${report.status} err=${report.error ?? "?"}`
          );
        }
      } catch (err) {
        console.error(
          `[cabinet/mappings] per-company sync threw company=${mapping.companyId}`,
          err
        );
      }
    }
    console.info(
      `[cabinet/mappings] background sync done connection=${connectionId} ` +
        `ok=${okCount}/${mappings.length}`
    );
  } catch (err) {
    console.error(`[cabinet/mappings] background sync FAILED connection=${connectionId}`, err);
  }
}
