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

      const [firestoreRes, portefeuilleRes] = await Promise.all([
        fetch("/api/debug/cabinet-firestore", { headers }),
        fetch("/api/cabinet/portefeuille", { headers }),
      ]);

      const firestoreJson = await firestoreRes.json();
      const portefeuilleJson = await portefeuilleRes.json();

      setFirestoreData(firestoreJson);
      setPortefeuilleData({
        status: portefeuilleRes.status,
        body: portefeuilleJson,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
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
      </div>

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

      {firestoreData !== null ? (
        <div className="mt-6">
          <h2 className="text-lg font-semibold">Firestore state (user + firm + mappings)</h2>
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
        </div>
      ) : null}

      {portefeuilleData !== null ? (
        <div className="mt-6">
          <h2 className="text-lg font-semibold">/api/cabinet/portefeuille response</h2>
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
        </div>
      ) : null}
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
