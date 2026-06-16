// POST /api/debug/firm-sync
// Force un sync Firm SYNCHRONE (attente du résultat) et retourne tout :
//   - liste des mappings actifs
//   - status runSync par dossier (incl. error si fail)
//   - counts d'entités persistées
//   - analyse créée (id, fiscalYear, KPIs principaux) ou erreur de build
//
// Pas de rate-limit, pas de fire-and-forget — pensé pour le diag manuel.
// L'idée est de voir tout ce qui se passe dans un seul aller-retour HTTP.

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { blockDebugRouteInProduction } from "@/lib/server/debugRouteGuard";
import { getUserConnectionById } from "@/services/integrations/storage/connectionStore";
import { listMappingsForConnection } from "@/services/companies/connectionCompanyStore";
import {
  runSync,
  DEFAULT_INITIAL_PERIOD_MONTHS,
} from "@/services/integrations/sync/syncOrchestrator";
import { buildAndPersistAnalysisFromSync } from "@/services/integrations/sync/buildAnalysisFromSync";
import {
  deleteAllEntitiesForConnection,
  listAccountingEntriesByConnection,
  listContactsByConnection,
  listInvoicesByConnection,
  listJournalsByConnection,
  listLedgerAccountsByConnection,
} from "@/services/integrations/storage/entityStore";

export const runtime = "nodejs";
export const maxDuration = 300;

// GET = liste mes connections Firm + leurs mappings (sans rien syncer).
export async function GET(request: NextRequest) {
  const blocked = blockDebugRouteInProduction();
  if (blocked) return blocked;

  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const { listUserConnections } = await import(
    "@/services/integrations/storage/connectionStore"
  );
  const all = await listUserConnections(userId);
  const firms = all.filter(
    (c) => c.provider === "pennylane" && c.providerSub === "pennylane_firm"
  );
  const items = await Promise.all(
    firms.map(async (c) => {
      const mappings = await listMappingsForConnection(c.id);
      return {
        connectionId: c.id,
        externalCompanyId: c.externalCompanyId,
        externalFirmId: c.externalFirmId,
        status: c.status,
        lastSyncStatus: c.lastSyncStatus,
        lastSyncAt: c.lastSyncAt,
        lastSyncError: c.lastSyncError,
        mappings: mappings.map((m) => ({
          id: m.id,
          companyId: m.companyId,
          externalCompanyId: m.externalCompanyId,
          externalCompanyName: m.externalCompanyName ?? null,
          isActive: m.isActive,
        })),
      };
    })
  );
  return NextResponse.json({ firms: items });
}

type PerCompanyReport = {
  mappingId: string;
  companyId: string;
  externalCompanyId: string;
  externalCompanyName: string | null;
  syncStatus: string;
  syncError: string | null;
  entitiesPersisted: Record<string, number>;
  entitiesInStoreAfter: {
    journals: number;
    ledgerAccounts: number;
    contacts: number;
    accountingEntries: number;
    invoices: number;
  };
  analysis: { analysisId: string; fiscalYear: number | null; trialBalanceUsed: boolean } | null;
  analysisError: string | null;
};

export async function POST(request: NextRequest) {
  const blocked = blockDebugRouteInProduction();
  if (blocked) return blocked;

  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  let body: { connectionId?: string };
  try {
    body = (await request.json()) as { connectionId?: string };
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const connectionId = body.connectionId?.trim();
  if (!connectionId) {
    return NextResponse.json({ error: "connectionId manquant." }, { status: 400 });
  }

  const connection = await getUserConnectionById(userId, connectionId);
  if (!connection) {
    return NextResponse.json({ error: "Connection introuvable." }, { status: 403 });
  }

  const mappings = (await listMappingsForConnection(connectionId)).filter((m) => m.isActive);
  if (mappings.length === 0) {
    return NextResponse.json({
      connectionId,
      provider: connection.provider,
      providerSub: connection.providerSub,
      externalCompanyId: connection.externalCompanyId,
      externalFirmId: connection.externalFirmId,
      mappings: [],
      perCompany: [],
      warning: "Aucun mapping actif sur cette Connection.",
    });
  }

  const periodEnd = new Date();
  const periodStart = new Date();
  periodStart.setMonth(periodStart.getMonth() - DEFAULT_INITIAL_PERIOD_MONTHS);

  const perCompany: PerCompanyReport[] = [];

  for (const mapping of mappings) {
    const report: PerCompanyReport = {
      mappingId: mapping.id,
      companyId: mapping.companyId,
      externalCompanyId: mapping.externalCompanyId,
      externalCompanyName: mapping.externalCompanyName ?? null,
      syncStatus: "pending",
      syncError: null,
      entitiesPersisted: {},
      entitiesInStoreAfter: {
        journals: 0,
        ledgerAccounts: 0,
        contacts: 0,
        accountingEntries: 0,
        invoices: 0,
      },
      analysis: null,
      analysisError: null,
    };

    try {
      await deleteAllEntitiesForConnection(userId, connectionId);
      const syncReport = await runSync({
        userId,
        connectionId,
        options: { mode: "initial", targetCompanyId: mapping.externalCompanyId },
      });
      report.syncStatus = syncReport.status;
      report.syncError = syncReport.error ?? null;
      for (const e of syncReport.entities) {
        report.entitiesPersisted[e.entity] = e.itemsPersisted;
      }

      const [journals, ledgerAccounts, contacts, entries, invoices] = await Promise.all([
        listJournalsByConnection(userId, connectionId),
        listLedgerAccountsByConnection(userId, connectionId),
        listContactsByConnection(userId, connectionId),
        listAccountingEntriesByConnection(userId, connectionId),
        listInvoicesByConnection(userId, connectionId),
      ]);
      report.entitiesInStoreAfter = {
        journals: journals.length,
        ledgerAccounts: ledgerAccounts.length,
        contacts: contacts.length,
        accountingEntries: entries.length,
        invoices: invoices.length,
      };

      if (syncReport.status === "success" || syncReport.status === "partial") {
        try {
          const analysis = await buildAndPersistAnalysisFromSync({
            userId,
            connectionId,
            companyId: mapping.companyId,
            periodStart,
            periodEnd,
          });
          report.analysis = analysis;
        } catch (e) {
          report.analysisError = e instanceof Error ? e.message : String(e);
        }
      }
    } catch (e) {
      report.syncStatus = "threw";
      report.syncError = e instanceof Error ? e.message : String(e);
    }

    perCompany.push(report);
  }

  return NextResponse.json({
    connectionId,
    provider: connection.provider,
    providerSub: connection.providerSub,
    externalCompanyId: connection.externalCompanyId,
    externalFirmId: connection.externalFirmId,
    mappingsCount: mappings.length,
    perCompany,
  });
}
