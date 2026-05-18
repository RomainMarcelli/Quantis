// app/debug/cabinet/page.tsx
// Page diagnostic : affiche en clair le state Firestore du user
// (firmId, accountType, connections Pennylane, mappings, companies) +
// la réponse de /api/cabinet/portefeuille. Utile pour identifier où
// ça coince entre OAuth Firm et l'affichage du portefeuille.
"use client";

import { useEffect, useState } from "react";
import { AuthGate } from "@/components/auth/AuthGate";
import { firebaseAuthGateway } from "@/services/auth";

function CabinetDebugInner() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [firestoreData, setFirestoreData] = useState<unknown | null>(null);
  const [portefeuilleData, setPortefeuilleData] = useState<unknown | null>(null);
  const [backfillResult, setBackfillResult] = useState<unknown | null>(null);
  const [cleanupResult, setCleanupResult] = useState<unknown | null>(null);
  const [dedupeResult, setDedupeResult] = useState<unknown | null>(null);

  async function runDedupe() {
    if (!confirm("Archiver les Companies en doublon (même externalCompanyId) ? On garde celle qui a des analyses.")) return;
    setBusy(true);
    setError(null);
    setDedupeResult(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      const res = await fetch("/api/debug/dedupe-companies", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDedupeResult(data);
      await runDiagnostic();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setBusy(false);
    }
  }

  async function runCleanup() {
    if (!confirm("Archiver les Companies 'Dossier firm-XXXXXX' (placeholders OAuth pre-fix) ?")) return;
    setBusy(true);
    setError(null);
    setCleanupResult(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      const res = await fetch("/api/debug/cleanup-placeholders", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCleanupResult(data);
      await runDiagnostic();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setBusy(false);
    }
  }

  async function runBackfill() {
    setBusy(true);
    setError(null);
    setBackfillResult(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      const res = await fetch("/api/debug/backfill-firmid", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setBackfillResult(data);
      // Relance le diag pour voir la nouvelle situation.
      await runDiagnostic();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setBusy(false);
    }
  }

  async function runDiagnostic() {
    setBusy(true);
    setError(null);
    setFirestoreData(null);
    setPortefeuilleData(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée — reconnectez-vous.");
      const headers = { Authorization: `Bearer ${idToken}` };

      // Fire-and-forget : chaque requête met à jour son state dès qu'elle
      // termine. Évite que la lente (portefeuille = N+1 queries) bloque
      // l'affichage de l'autre.
      void fetch("/api/debug/cabinet-firestore", { headers })
        .then(async (res) => setFirestoreData(await res.json()))
        .catch((err) =>
          setFirestoreData({ error: err instanceof Error ? err.message : "Erreur inconnue" })
        );

      void fetch("/api/cabinet/portefeuille", { headers })
        .then(async (res) =>
          setPortefeuilleData({ status: res.status, body: await res.json() })
        )
        .catch((err) =>
          setPortefeuilleData({
            error: err instanceof Error ? err.message : "Erreur inconnue",
          })
        );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      // busy=false dès que les fetch sont lancés ; les blocs apparaissent
      // au fur et à mesure des résolutions.
      setBusy(false);
    }
  }

  useEffect(() => {
    void runDiagnostic();
  }, []);

  return (
    <div
      className="mx-auto w-full max-w-5xl py-8"
      style={{ color: "var(--app-text-primary)" }}
    >
      <h1 className="text-2xl font-semibold">Cabinet — Diagnostic Firestore + Portefeuille</h1>
      <p className="mt-1 text-sm" style={{ color: "var(--app-text-secondary)" }}>
        Affiche en clair : user doc (firmId/accountType), firm doc,
        connections Pennylane, mappings (active/inactive), companies, et
        la réponse de /api/cabinet/portefeuille.
      </p>

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void runDiagnostic()}
          disabled={busy}
          className="rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
          style={{
            border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
            color: "var(--app-brand-gold-deep)",
            backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
          }}
        >
          {busy ? "Diagnostic en cours…" : "Relancer le diagnostic"}
        </button>
        <button
          type="button"
          onClick={() => void runBackfill()}
          disabled={busy}
          className="rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
          style={{
            border: "1px solid var(--app-border)",
            color: "var(--app-text-primary)",
            backgroundColor: "var(--app-surface-soft)",
          }}
          title="Patch les Companies du user sans firmId set (pour valider le fix sans refaire un OAuth)"
        >
          Backfill firmId
        </button>
        <button
          type="button"
          onClick={() => void runCleanup()}
          disabled={busy}
          className="rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
          style={{
            border: "1px solid rgb(var(--app-danger-rgb, 239 68 68) / 30%)",
            color: "var(--app-danger, #EF4444)",
            backgroundColor: "rgb(var(--app-danger-rgb, 239 68 68) / 8%)",
          }}
          title="Archive les Companies 'Dossier firm-XXXXXX' créées par les anciens OAuth avant le fix base URL"
        >
          Archiver placeholders OAuth
        </button>
        <button
          type="button"
          onClick={() => void runDedupe()}
          disabled={busy}
          className="rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
          style={{
            border: "1px solid rgb(var(--app-danger-rgb, 239 68 68) / 30%)",
            color: "var(--app-danger, #EF4444)",
            backgroundColor: "rgb(var(--app-danger-rgb, 239 68 68) / 8%)",
          }}
          title="Archive les Companies en doublon (même externalCompanyId). Garde celle avec analyses."
        >
          Dédupliquer dossiers
        </button>
      </div>

      {dedupeResult !== null ? (
        <pre
          className="mt-4 overflow-x-auto rounded-lg p-3 text-xs"
          style={{
            backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 8%)",
            border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 30%)",
            color: "var(--app-text-primary)",
          }}
        >
          {`Dédupe : ${JSON.stringify(dedupeResult, null, 2)}`}
        </pre>
      ) : null}

      {cleanupResult !== null ? (
        <pre
          className="mt-4 overflow-x-auto rounded-lg p-3 text-xs"
          style={{
            backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 8%)",
            border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 30%)",
            color: "var(--app-text-primary)",
          }}
        >
          {`Cleanup : ${JSON.stringify(cleanupResult, null, 2)}`}
        </pre>
      ) : null}

      {backfillResult !== null ? (
        <pre
          className="mt-4 overflow-x-auto rounded-lg p-3 text-xs"
          style={{
            backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 8%)",
            border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 30%)",
            color: "var(--app-text-primary)",
          }}
        >
          {`Backfill : ${JSON.stringify(backfillResult, null, 2)}`}
        </pre>
      ) : null}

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

      <div className="mt-6">
        <h2 className="text-lg font-semibold">
          Firestore state (user + firm + mappings){" "}
          {firestoreData === null ? (
            <span className="text-xs font-normal" style={{ color: "var(--app-text-tertiary)" }}>
              — chargement (Firestore latency, peut prendre 10s)…
            </span>
          ) : null}
        </h2>
        {firestoreData !== null ? (
          <pre
            className="mt-2 max-h-[60vh] overflow-auto rounded-lg p-4 text-xs"
            style={{
              backgroundColor: "var(--app-surface-soft)",
              border: "1px solid var(--app-border)",
              color: "var(--app-text-primary)",
            }}
          >
            {JSON.stringify(firestoreData, null, 2)}
          </pre>
        ) : null}
      </div>

      <div className="mt-6">
        <h2 className="text-lg font-semibold">
          /api/cabinet/portefeuille response{" "}
          {portefeuilleData === null ? (
            <span className="text-xs font-normal" style={{ color: "var(--app-text-tertiary)" }}>
              — chargement (peut prendre 20-50s en local : N+1 queries sur tes companies)…
            </span>
          ) : null}
        </h2>
        {portefeuilleData !== null ? (
          <pre
            className="mt-2 max-h-[40vh] overflow-auto rounded-lg p-4 text-xs"
            style={{
              backgroundColor: "var(--app-surface-soft)",
              border: "1px solid var(--app-border)",
              color: "var(--app-text-primary)",
            }}
          >
            {JSON.stringify(portefeuilleData, null, 2)}
          </pre>
        ) : null}
      </div>
    </div>
  );
}

export default function CabinetDebugPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-4 py-8">
      <AuthGate>
        <CabinetDebugInner />
      </AuthGate>
    </main>
  );
}
