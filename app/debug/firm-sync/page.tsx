// Page diag : force un sync Pennylane Firm SYNCHRONE et affiche tout.
// Réservée firm_member.
"use client";

import { useEffect, useState } from "react";
import { firebaseAuthGateway } from "@/services/auth";

type Mapping = {
  id: string;
  companyId: string;
  externalCompanyId: string;
  externalCompanyName: string | null;
  isActive: boolean;
};

type FirmConnection = {
  connectionId: string;
  externalCompanyId: string;
  externalFirmId: string | null;
  status: string;
  lastSyncStatus: string;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  mappings: Mapping[];
};

type SyncResult = unknown;

export default function FirmSyncDebugPage() {
  const [firms, setFirms] = useState<FirmConnection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ connectionId: string; data: SyncResult } | null>(null);

  async function load() {
    setError(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      const res = await fetch("/api/debug/firm-sync", {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "load failed");
      setFirms(data.firms);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function runSync(connectionId: string) {
    setBusy(connectionId);
    setResult(null);
    setError(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      const res = await fetch("/api/debug/firm-sync", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId }),
      });
      const data = await res.json();
      setResult({ connectionId, data });
      if (!res.ok) {
        setError(`HTTP ${res.status} — voir résultat`);
      } else {
        await load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold" style={{ color: "var(--app-text-primary)" }}>
          Debug — Sync Firm Pennylane
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--app-text-secondary)" }}>
          Force un sync SYNCHRONE pour une firm connection et affiche le rapport complet
          (Pennylane API status, entités persistées, analyse générée).
        </p>
      </header>

      {error ? (
        <div
          className="rounded-lg p-3 text-sm"
          style={{ backgroundColor: "rgb(239 68 68 / 10%)", color: "rgb(239 68 68)" }}
        >
          {error}
        </div>
      ) : null}

      {firms === null ? (
        <p className="text-sm" style={{ color: "var(--app-text-tertiary)" }}>
          Chargement…
        </p>
      ) : firms.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--app-text-tertiary)" }}>
          Aucune firm connection Pennylane.
        </p>
      ) : (
        <ul className="space-y-3">
          {firms.map((f) => (
            <li
              key={f.connectionId}
              className="rounded-xl p-4"
              style={{
                border: "1px solid var(--app-border)",
                backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 text-xs" style={{ color: "var(--app-text-secondary)" }}>
                  <p className="font-mono text-[11px]" style={{ color: "var(--app-text-primary)" }}>
                    {f.connectionId}
                  </p>
                  <p>
                    ext={f.externalCompanyId || "—"} · firm={f.externalFirmId || "—"} · status=
                    {f.status} · lastSync={f.lastSyncStatus}
                    {f.lastSyncAt ? ` (${f.lastSyncAt})` : ""}
                  </p>
                  {f.lastSyncError ? (
                    <p className="mt-1" style={{ color: "rgb(239 68 68)" }}>
                      err: {f.lastSyncError.slice(0, 200)}
                    </p>
                  ) : null}
                  <p className="mt-1">
                    Mappings : {f.mappings.length} (
                    {f.mappings.filter((m) => m.isActive).length} actifs)
                  </p>
                  <ul className="ml-3 mt-1 list-disc">
                    {f.mappings.map((m) => (
                      <li key={m.id} className="font-mono text-[10px]">
                        {m.isActive ? "✓" : "✗"} {m.externalCompanyName || m.externalCompanyId} ·
                        companyId={m.companyId}
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => runSync(f.connectionId)}
                  disabled={busy !== null}
                  className="rounded-lg px-3 py-1.5 text-xs font-medium transition disabled:opacity-50"
                  style={{
                    border: "1px solid var(--app-brand-gold-deep)",
                    color: "var(--app-brand-gold-deep)",
                  }}
                >
                  {busy === f.connectionId ? "Sync…" : "Force sync"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {result ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold" style={{ color: "var(--app-text-primary)" }}>
            Résultat sync {result.connectionId}
          </h2>
          <pre
            className="overflow-x-auto rounded-lg p-3 text-[11px]"
            style={{
              backgroundColor: "rgb(0 0 0 / 40%)",
              border: "1px solid var(--app-border)",
              color: "var(--app-text-primary)",
            }}
          >
            {JSON.stringify(result.data, null, 2)}
          </pre>
        </section>
      ) : null}
    </div>
  );
}
