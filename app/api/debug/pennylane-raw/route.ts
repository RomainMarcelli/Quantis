// File: app/api/debug/pennylane-raw/route.ts
// Role: GET /api/debug/pennylane-raw?connectionId=...
// Tappe directement l'API Pennylane (sans appliquer le mapping interne)
// pour permettre au PM de voir :
//   1. Quelle base URL est utilisée (sandbox vs production)
//   2. À quelle entreprise/cabinet le token est rattaché (GET /me)
//   3. Le format JSON brut renvoyé par chaque endpoint principal
//      (ledger_accounts, ledger_entries + détail, journals, customers,
//       suppliers, trial_balance) — avec les noms de champs Pennylane natifs.
//
// Sert à valider visuellement, avant tout traitement, ce qui sort de
// l'API. Si la base URL est `app.pennylane.com/api/external/v2` → c'est
// la PROD. Si elle pointe ailleurs (override via PENNYLANE_API_BASE_URL),
// c'est qu'on tape un autre environnement (sandbox dédiée par exemple).

import { NextResponse, type NextRequest } from "next/server";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import {
  getUserConnectionById,
} from "@/services/integrations/storage/connectionStore";
import {
  pennylaneFetchPage,
  pennylaneRequest,
} from "@/services/integrations/adapters/pennylane/client";

import { blockDebugRouteInProduction } from "@/lib/server/debugRouteGuard";

export const runtime = "nodejs";

const DEFAULT_BASE_URL = "https://app.pennylane.com/api/external/v2";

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
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const url = new URL(request.url);
  const connectionId = url.searchParams.get("connectionId");
  const sampleSize = Math.min(Math.max(Number(url.searchParams.get("limit") ?? "3"), 1), 10);
  // Brief 17/05/2026 : Pennylane délivre un token company-scoped sur la
  // sandbox cabinet (cf. /me 400 + /companies 404). En attendant fix côté
  // Pennylane, on offre la possibilité de tester avec un X-Company-Id
  // récupéré manuellement depuis l'URL Pennylane UI.
  const testCompanyId = url.searchParams.get("testCompanyId")?.trim() || null;
  // 17/05/2026 piste cabinet : l'URL Pennylane UI cabinet a la forme
  //   /crm/firms/{firm_id}/portfolio
  // Le firm_id correspond au cabinet (pas à une company). On teste donc
  // des endpoints qui prennent ce firm_id comme path/header.
  const testFirmId = url.searchParams.get("testFirmId")?.trim() || null;

  if (!connectionId) {
    return NextResponse.json(
      { error: "Param `connectionId` requis." },
      { status: 400 }
    );
  }

  const connection = await getUserConnectionById(userId, connectionId);
  if (!connection) {
    return NextResponse.json(
      { error: "Connection introuvable ou non autorisée." },
      { status: 404 }
    );
  }
  if (connection.provider !== "pennylane") {
    return NextResponse.json(
      { error: "Cette vue debug est réservée aux connections Pennylane." },
      { status: 400 }
    );
  }

  const baseUrl = process.env.PENNYLANE_API_BASE_URL?.trim() || DEFAULT_BASE_URL;
  const baseUrlOverridden = Boolean(process.env.PENNYLANE_API_BASE_URL?.trim());

  // /me — révèle qui est rattaché au token. C'est le seul endpoint qui
  // confirme sans ambiguïté l'environnement (un token de prod et un de
  // sandbox renverront des entités distinctes même si l'URL est la même).
  const meResult = await safeCall(() => pennylaneRequest<unknown>(connection, "/me"));

  // Échantillons listes — on demande peu d'items et on garde le payload
  // complet (cursor inclus) pour montrer la forme exacte des réponses.
  const ledgerAccountsSample = await safeCall(() =>
    pennylaneFetchPage<unknown>(connection, "/ledger_accounts", { limit: sampleSize })
  );
  const journalsSample = await safeCall(() =>
    pennylaneFetchPage<unknown>(connection, "/journals", { limit: sampleSize })
  );
  const customersSample = await safeCall(() =>
    pennylaneFetchPage<unknown>(connection, "/customers", { limit: sampleSize })
  );
  const suppliersSample = await safeCall(() =>
    pennylaneFetchPage<unknown>(connection, "/suppliers", { limit: sampleSize })
  );
  const ledgerEntriesListSample = await safeCall(() =>
    pennylaneFetchPage<{ id: string | number }>(connection, "/ledger_entries", {
      limit: sampleSize,
    })
  );
  const customerInvoicesSample = await safeCall(() =>
    pennylaneFetchPage<unknown>(connection, "/customer_invoices", { limit: sampleSize })
  );
  const supplierInvoicesSample = await safeCall(() =>
    pennylaneFetchPage<unknown>(connection, "/supplier_invoices", { limit: sampleSize })
  );

  // Vue détail d'une seule écriture : c'est là qu'on voit `ledger_entry_lines`
  // (vue liste ne les expose pas). On prend la première entrée trouvée.
  let ledgerEntryDetailSample: SafeResult<unknown> = { ok: false, error: "skipped" };
  if (
    ledgerEntriesListSample.ok &&
    Array.isArray((ledgerEntriesListSample.value as { items?: unknown[] }).items) &&
    ((ledgerEntriesListSample.value as { items: unknown[] }).items.length ?? 0) > 0
  ) {
    const first = (ledgerEntriesListSample.value as { items: { id: string | number }[] })
      .items[0]!;
    ledgerEntryDetailSample = await safeCall(() =>
      pennylaneRequest<unknown>(connection, `/ledger_entries/${first.id}`)
    );
  }

  // Trial balance : Pennylane renvoie un format légèrement différent
  // (debits/credits as strings). On limite la fenêtre à 1 mois pour ne pas
  // exploser le volume.
  const today = new Date();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  const trialBalanceSample = await safeCall(() =>
    pennylaneFetchPage<unknown>(connection, "/trial_balance", {
      period_start: monthStart.toISOString().slice(0, 10),
      period_end: today.toISOString().slice(0, 10),
      limit: sampleSize,
    })
  );

  // Firm OAuth — diagnostic complet : on tape /companies + plusieurs URL
  // candidates en parallèle pour identifier la bonne. Diag 17/05/2026 :
  //   - /companies, /me/companies, /firms tous 404 sur /api/external/v2
  //   - /me répond 400 "Missing X-Company-Id" → le token semble company-scoped
  //     (et non firm-scoped) malgré scope companies:readonly accordé.
  //
  // On élargit la sonde : on tape DIRECTEMENT plusieurs base URLs + paths
  // sans passer par pennylaneRequest (qui est figé sur /api/external/v2).
  const accessToken = connection.auth.accessToken;
  const probesFirmList = await Promise.all([
    // 🎯 17/05/2026 — vraie base URL Firm Pennylane : /api/external/firm/v1/
    // Confirmé par curl anonyme : tous les /api/external/v2/* renvoient 404,
    // /api/external/firm/v1/companies renvoie 401 (= path correct, attend auth).
    rawProbe(accessToken, "https://app.pennylane.com/api/external/firm/v1/companies"),
    rawProbe(accessToken, "https://app.pennylane.com/api/external/firm/v1/companies?per_page=100"),
    rawProbe(accessToken, "https://app.pennylane.com/api/external/firm/v1/me"),
    rawProbe(accessToken, "https://app.pennylane.com/api/external/firm/v1/firm"),
    rawProbe(accessToken, "https://app.pennylane.com/api/external/firm/v1/firms"),
    // Anciennes tentatives (API Company, on garde pour comparaison)
    rawProbe(accessToken, "https://app.pennylane.com/api/external/v2/companies?per_page=100"),
    rawProbe(accessToken, "https://app.pennylane.com/api/external/v1/companies?per_page=100"),
    rawProbe(accessToken, "https://app.pennylane.com/api/external/v2/firm/companies?per_page=100"),
  ]);
  const companiesRawSample = probesFirmList[0]!;
  const companiesAltMeSample = probesFirmList[2]!;
  const companiesAltFirmsSample = probesFirmList[4]!;

  // /me avec X-Company-Id placeholder pour voir ce que Pennylane répond
  // quand l'header est présent. Si /me marche avec un header bidon, ça
  // signifie qu'on peut découvrir une vraie company_id ailleurs.
  const meWithHeader = await rawProbe(
    accessToken,
    "https://app.pennylane.com/api/external/v2/me",
    { "X-Company-Id": "1" }
  );

  // ─── Test avec un firm_id explicite (?testFirmId=XXX) ────────────────
  // L'URL Pennylane UI cabinet est /crm/firms/{id}/portfolio. On essaie
  // toutes les variantes d'endpoint qui prennent ce firm_id en path ou en
  // header pour identifier comment Pennylane expose l'API Firm.
  const testWithFirmId = testFirmId
    ? {
        firm_id: testFirmId,
        // Variantes path /firms/{id}/...
        firms_id_companies: await rawProbe(
          accessToken,
          `https://app.pennylane.com/api/external/v2/firms/${encodeURIComponent(testFirmId)}/companies?per_page=100`
        ),
        firms_id: await rawProbe(
          accessToken,
          `https://app.pennylane.com/api/external/v2/firms/${encodeURIComponent(testFirmId)}`
        ),
        firms_id_portfolio: await rawProbe(
          accessToken,
          `https://app.pennylane.com/api/external/v2/firms/${encodeURIComponent(testFirmId)}/portfolio`
        ),
        // Variantes via /crm/ (matche l'URL UI Pennylane)
        crm_firms_id_companies: await rawProbe(
          accessToken,
          `https://app.pennylane.com/api/external/v2/crm/firms/${encodeURIComponent(testFirmId)}/companies?per_page=100`
        ),
        // Variantes via /accountants/
        accountants_firms_id_companies: await rawProbe(
          accessToken,
          `https://app.pennylane.com/api/external/v2/accountants/firms/${encodeURIComponent(testFirmId)}/companies?per_page=100`
        ),
        accountants_companies: await rawProbe(
          accessToken,
          `https://app.pennylane.com/api/external/v2/accountants/companies?per_page=100`
        ),
        // Variantes via header X-Firm-Id
        me_with_firm_header: await rawProbe(
          accessToken,
          "https://app.pennylane.com/api/external/v2/me",
          { "X-Firm-Id": testFirmId }
        ),
        companies_with_firm_header: await rawProbe(
          accessToken,
          "https://app.pennylane.com/api/external/v2/companies?per_page=100",
          { "X-Firm-Id": testFirmId }
        ),
      }
    : null;

  // ─── Test avec un X-Company-Id explicite ────────────────────────────
  // Si ?testCompanyId=XXX est fourni dans l'URL, on probe /me + plusieurs
  // endpoints data avec ce header. Permet de valider que le token marche
  // bien comme un Company Token sur l'entreprise dont on a récupéré
  // manuellement l'ID (depuis l'UI Pennylane).
  const testWithCompanyId = testCompanyId
    ? {
        company_id: testCompanyId,
        me: await rawProbe(
          accessToken,
          "https://app.pennylane.com/api/external/v2/me",
          { "X-Company-Id": testCompanyId }
        ),
        ledger_accounts: await rawProbe(
          accessToken,
          "https://app.pennylane.com/api/external/v2/ledger_accounts?limit=2",
          { "X-Company-Id": testCompanyId }
        ),
        journals: await rawProbe(
          accessToken,
          "https://app.pennylane.com/api/external/v2/journals?limit=2",
          { "X-Company-Id": testCompanyId }
        ),
        trial_balance: await rawProbe(
          accessToken,
          "https://app.pennylane.com/api/external/v2/trial_balance?limit=2",
          { "X-Company-Id": testCompanyId }
        ),
        // Et en query param plutôt qu'en header — Pennylane supporte les deux
        // selon les endpoints, on teste les deux variantes.
        me_query: await rawProbe(
          accessToken,
          `https://app.pennylane.com/api/external/v2/me?company_id=${encodeURIComponent(testCompanyId)}`
        ),
      }
    : null;

  // Récup scope du token tel qu'il a été délivré par Pennylane à l'échange.
  // Si "companies:readonly" manque ici, ça explique le 403/404 ou un payload vide.
  const grantedScopes =
    connection.auth.mode === "oauth2" ? connection.auth.scopes : null;

  return NextResponse.json({
    environment: {
      baseUrl,
      baseUrlOverridden,
      defaultBaseUrl: DEFAULT_BASE_URL,
      hint: baseUrlOverridden
        ? "PENNYLANE_API_BASE_URL est défini dans l'env — l'app tape l'URL custom (sandbox dédiée)."
        : "Aucun override d'env. L'app tape la base URL par défaut (app.pennylane.com/api/external/v2). Pennylane ne propose pas d'URL sandbox publique distincte : la 'sandbox' est un compte de test sous le même domaine.",
    },
    connection: {
      id: connection.id,
      authMode: connection.authMode,
      tokenPreview: connection.tokenPreview,
      externalCompanyId: connection.externalCompanyId,
      externalFirmId: connection.externalFirmId,
      providerSub: connection.providerSub,
      grantedScopes,
      hasCompaniesReadonly: Array.isArray(grantedScopes)
        ? grantedScopes.includes("companies:readonly")
        : null,
      lastSyncAt: connection.lastSyncAt,
      lastSyncStatus: connection.lastSyncStatus,
    },
    me: meResult,
    samples: {
      ledger_accounts: ledgerAccountsSample,
      journals: journalsSample,
      customers: customersSample,
      suppliers: suppliersSample,
      ledger_entries_list: ledgerEntriesListSample,
      ledger_entry_detail: ledgerEntryDetailSample,
      customer_invoices: customerInvoicesSample,
      supplier_invoices: supplierInvoicesSample,
      trial_balance: trialBalanceSample,
      // Diagnostic Firm OAuth — 3 endpoints essayés en parallèle :
      //   companies_firm        = /companies (endpoint documenté)
      //   companies_alt_me      = /me/companies (alternative possible)
      //   companies_alt_firms   = /firms (peut être le scope racine)
      // Celui qui retourne ok:true avec une liste non-vide donne l'URL correcte.
      companies_firm: companiesRawSample,
      companies_alt_me: companiesAltMeSample,
      companies_alt_firms: companiesAltFirmsSample,
      // Diagnostic élargi 17/05/2026 — 8 URLs candidates testées en parallèle.
      // Aucune ne marche → problème de configuration côté Pennylane app OAuth
      // (token délivré company-scoped au lieu de firm-scoped).
      probes_firm_list: probesFirmList,
      me_with_company_id_header: meWithHeader,
      // Test avec un company_id manuel (?testCompanyId=XXX dans l'URL du
      // debug endpoint). Si /me, /ledger_accounts etc. répondent 200 ici,
      // ça veut dire que le token est un Company Token classique scopé à
      // cette company → on peut faire un fallback "OAuth → sync via header
      // X-Company-Id" en attendant que Pennylane active le mode Firm.
      test_with_company_id: testWithCompanyId,
      // Test avec un firm_id manuel (?testFirmId=XXX). 8 variantes de
      // path/header testées pour identifier comment Pennylane expose
      // l'API Firm (cf. /crm/firms/78443/portfolio dans l'UI).
      test_with_firm_id: testWithFirmId,
    },
  });
}

/**
 * Probe brut : tape une URL Pennylane avec le Bearer token + headers optionnels.
 * Renvoie status + body (limité à 1500 chars) sans transformer, pour observer
 * EXACTEMENT ce que Pennylane répond sur chaque URL candidate.
 */
async function rawProbe(
  accessToken: string,
  url: string,
  extraHeaders?: Record<string, string>
): Promise<{ url: string; status: number; bodyPreview: string; topKeys?: string[] }> {
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        ...(extraHeaders ?? {}),
      },
    });
    const text = await res.text();
    let topKeys: string[] | undefined;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        topKeys = Object.keys(parsed as Record<string, unknown>).slice(0, 10);
      } else if (Array.isArray(parsed)) {
        topKeys = ["__top_level_array__"];
      }
    } catch {
      /* not JSON */
    }
    return { url, status: res.status, bodyPreview: text.slice(0, 1500), topKeys };
  } catch (err) {
    return {
      url,
      status: 0,
      bodyPreview: `Network error: ${err instanceof Error ? err.message : "unknown"}`,
    };
  }
}

type SafeResult<T> = { ok: true; value: T } | { ok: false; error: string };

async function safeCall<T>(fn: () => Promise<T>): Promise<SafeResult<T>> {
  try {
    const value = await fn();
    return { ok: true, value };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "unknown error",
    };
  }
}
