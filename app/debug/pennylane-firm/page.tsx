// app/debug/pennylane-firm/page.tsx
// Page diagnostic Firm OAuth — appelle /api/debug/pennylane-raw avec le
// Bearer Firebase ID token de l'utilisateur loggué et affiche le JSON
// renvoyé. Utilisé pour diagnostiquer "0 dossier dans le picker" après
// OAuth Firm Pennylane (cabinet sandbox 17/05/2026).
//
// Pré-remplit connectionId depuis ?connectionId=... dans l'URL.
"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AuthGate } from "@/components/auth/AuthGate";
import { firebaseAuthGateway } from "@/services/auth";

function PennylaneFirmDebugInner() {
  const searchParams = useSearchParams();
  const [connectionId, setConnectionId] = useState(
    searchParams.get("connectionId") ?? ""
  );
  const [testCompanyId, setTestCompanyId] = useState(
    searchParams.get("testCompanyId") ?? ""
  );
  const [testFirmId, setTestFirmId] = useState(
    searchParams.get("testFirmId") ?? ""
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<unknown | null>(null);

  async function runDiagnostic() {
    setBusy(true);
    setError(null);
    setPayload(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée — reconnectez-vous.");
      const qs = new URLSearchParams({ connectionId: connectionId.trim() });
      if (testCompanyId.trim()) qs.set("testCompanyId", testCompanyId.trim());
      if (testFirmId.trim()) qs.set("testFirmId", testFirmId.trim());
      const res = await fetch(`/api/debug/pennylane-raw?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data: unknown = await res.json();
      if (!res.ok) {
        const errMsg =
          (data as { error?: string })?.error ?? `HTTP ${res.status}`;
        throw new Error(errMsg);
      }
      setPayload(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setBusy(false);
    }
  }

  // Auto-run si connectionId pré-rempli en query.
  useEffect(() => {
    if (connectionId.trim().length > 0) {
      void runDiagnostic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Extrait les blocs qui m'intéressent pour ne pas inonder l'écran.
  const focusBlocks = payload
    ? {
        connection: (payload as { connection?: unknown }).connection,
        me: (payload as { me?: unknown }).me,
        samples_firm_companies: {
          // Probes élargies 17/05/2026 — 8 URLs Firm candidates testées en
          // parallèle + /me avec X-Company-Id placeholder.
          probes_firm_list: (payload as {
            samples?: { probes_firm_list?: unknown };
          }).samples?.probes_firm_list,
          me_with_company_id_header: (payload as {
            samples?: { me_with_company_id_header?: unknown };
          }).samples?.me_with_company_id_header,
          test_with_company_id: (payload as {
            samples?: { test_with_company_id?: unknown };
          }).samples?.test_with_company_id,
          test_with_firm_id: (payload as {
            samples?: { test_with_firm_id?: unknown };
          }).samples?.test_with_firm_id,
        },
      }
    : null;

  return (
    <div
      className="mx-auto w-full max-w-5xl py-8"
      style={{ color: "var(--app-text-primary)" }}
    >
      <h1 className="text-2xl font-semibold">Pennylane Firm OAuth — Diagnostic</h1>
      <p className="mt-1 text-sm" style={{ color: "var(--app-text-secondary)" }}>
        Tape /api/debug/pennylane-raw avec ton Firebase Bearer token et expose
        les 4 blocs utiles pour identifier pourquoi le picker affiche 0 dossier.
      </p>

      <div className="mt-6 flex flex-col gap-3">
        <label className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
          Connection ID
        </label>
        <input
          type="text"
          value={connectionId}
          onChange={(e) => setConnectionId(e.target.value)}
          placeholder="ALfkxozr6tAPkU2xzKPf"
          className="rounded-lg px-3 py-2 text-sm font-mono"
          style={{
            backgroundColor: "var(--app-surface-soft)",
            border: "1px solid var(--app-border)",
            color: "var(--app-text-primary)",
          }}
        />
        <label className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
          firm_id à tester (optionnel)
        </label>
        <input
          type="text"
          value={testFirmId}
          onChange={(e) => setTestFirmId(e.target.value)}
          placeholder="78443 (depuis /crm/firms/{id}/portfolio)"
          className="rounded-lg px-3 py-2 text-sm font-mono"
          style={{
            backgroundColor: "var(--app-surface-soft)",
            border: "1px solid var(--app-border)",
            color: "var(--app-text-primary)",
          }}
        />
        <label className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
          X-Company-Id à tester (optionnel)
        </label>
        <input
          type="text"
          value={testCompanyId}
          onChange={(e) => setTestCompanyId(e.target.value)}
          placeholder="230517 (récupéré depuis l'URL Pennylane UI)"
          className="rounded-lg px-3 py-2 text-sm font-mono"
          style={{
            backgroundColor: "var(--app-surface-soft)",
            border: "1px solid var(--app-border)",
            color: "var(--app-text-primary)",
          }}
        />
        <p className="text-xs" style={{ color: "var(--app-text-tertiary)" }}>
          Si rempli, on probe /me + /ledger_accounts + /journals + /trial_balance
          avec X-Company-Id={`{testCompanyId}`}. Un 200 OK confirme que le token
          marche comme un Company Token sur cette entreprise.
        </p>
        <button
          type="button"
          onClick={() => void runDiagnostic()}
          disabled={busy || !connectionId.trim()}
          className="w-fit rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
          style={{
            border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
            color: "var(--app-brand-gold-deep)",
            backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
          }}
        >
          {busy ? "Diagnostic en cours…" : "Lancer le diagnostic"}
        </button>
      </div>

      {error && (
        <pre
          className="mt-4 overflow-x-auto rounded-lg p-3 text-xs"
          style={{
            backgroundColor: "rgb(var(--app-danger-rgb, 239 68 68) / 10%)",
            color: "var(--app-danger, #EF4444)",
            border: "1px solid rgb(var(--app-danger-rgb, 239 68 68) / 30%)",
          }}
        >
          {error}
        </pre>
      )}

      {focusBlocks && (
        <div className="mt-6">
          <p className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
            Blocs critiques (copie-colle au support)
          </p>
          <pre
            className="mt-2 max-h-[70vh] overflow-auto rounded-lg p-4 text-xs"
            style={{
              backgroundColor: "var(--app-surface-soft)",
              border: "1px solid var(--app-border)",
              color: "var(--app-text-primary)",
            }}
          >
            {JSON.stringify(focusBlocks, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

export default function PennylaneFirmDebugPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-4 py-8">
      <AuthGate>
        <Suspense fallback={null}>
          <PennylaneFirmDebugInner />
        </Suspense>
      </AuthGate>
    </main>
  );
}
