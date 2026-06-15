// File: components/banking/TreasuryEmptyState.tsx
// Empty state Trésorerie REDESIGNÉ : deux choix mis en avant côte à côte.
//   1. Bridge (Open Banking) — temps réel, recommandé si la banque est compatible
//   2. Import Excel — fallback pour entreprises sans Open Banking
//
// Le composant détecte si une connexion Bridge existe déjà (mais sans data)
// pour proposer un bouton "Synchroniser maintenant" à la place de "Connecter".
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  Loader2,
  RefreshCcw,
  Sparkles,
  Upload,
} from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { useBridgeStatus } from "@/lib/banking/useBridgeStatus";

const C_GOLD = "var(--app-brand-gold-deep)";
const C_SUCCESS = "var(--app-success)";

export function TreasuryEmptyState() {
  const router = useRouter();
  const { status, refresh } = useBridgeStatus();
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bridgeConnected = !!status?.connected;

  async function handleSync() {
    setError(null);
    setSyncing(true);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée — reconnecte-toi.");
      const res = await fetch("/api/integrations/bridge/sync", {
        method: "POST",
        headers: {
          authorization: `Bearer ${idToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Synchronisation impossible.");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur inconnue.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <section className="space-y-5">
      <header className="text-center">
        <div
          aria-hidden
          className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{
            backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
            border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 35%)",
            color: C_GOLD,
          }}
        >
          <Sparkles className="h-5 w-5" />
        </div>
        <h2
          className="text-lg font-semibold"
          style={{ color: "var(--app-text-primary)" }}
        >
          Active ta vue Trésorerie
        </h2>
        <p
          className="mx-auto mt-1 max-w-lg text-sm"
          style={{ color: "var(--app-text-secondary)" }}
        >
          Choisis comment alimenter cette page. Tu peux changer de source à tout
          moment — les données ne sont pas perdues.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Option 1 — Bridge */}
        <article
          className="precision-card flex flex-col rounded-2xl p-5"
          style={{
            backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
            border: bridgeConnected
              ? "1px solid rgb(var(--app-brand-gold-deep-rgb) / 45%)"
              : "1px solid var(--app-border)",
            boxShadow: bridgeConnected
              ? "0 0 18px rgb(var(--app-brand-gold-deep-rgb) / 10%)"
              : undefined,
          }}
        >
          <div className="mb-3 flex items-start gap-3">
            <span
              aria-hidden
              className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                color: C_GOLD,
              }}
            >
              <Landmark className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h3
                  className="text-sm font-semibold"
                  style={{ color: "var(--app-text-primary)" }}
                >
                  Open Banking via Bridge
                </h3>
                <span
                  className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                    color: C_GOLD,
                  }}
                >
                  Recommandé
                </span>
              </div>
              <p
                className="mt-1 text-xs leading-relaxed"
                style={{ color: "var(--app-text-secondary)" }}
              >
                Connexion sécurisée PSD2 à ta banque. Mise à jour automatique
                des soldes, comptes, transactions et catégories.
              </p>
            </div>
          </div>

          <ul
            className="mb-4 space-y-1 text-xs"
            style={{ color: "var(--app-text-secondary)" }}
          >
            {[
              "Soldes et transactions temps réel",
              "Catégorisation automatique des dépenses",
              "Multi-comptes / multi-banques",
              "Données fraîches à chaque ouverture",
            ].map((l) => (
              <li key={l} className="flex items-center gap-1.5">
                <CheckCircle2
                  className="h-3 w-3 flex-shrink-0"
                  style={{ color: C_SUCCESS }}
                />
                <span>{l}</span>
              </li>
            ))}
          </ul>

          <div className="mt-auto">
            {bridgeConnected ? (
              <button
                type="button"
                onClick={handleSync}
                disabled={syncing}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-60"
                style={{
                  minHeight: 44,
                  color: "#1a1505",
                  background:
                    "linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%)",
                  boxShadow: "0 0 18px rgba(197,160,89,0.22)",
                }}
              >
                {syncing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Synchronisation…
                  </>
                ) : (
                  <>
                    <RefreshCcw className="h-4 w-4" />
                    Synchroniser maintenant
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => router.push("/documents")}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors"
                style={{
                  minHeight: 44,
                  color: "#1a1505",
                  background:
                    "linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%)",
                  boxShadow: "0 0 18px rgba(197,160,89,0.22)",
                }}
              >
                <Landmark className="h-4 w-4" />
                Connecter ma banque
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            <p
              className="mt-2 text-[10px]"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              {bridgeConnected
                ? "Connexion détectée. Lance une synchronisation pour récupérer tes comptes."
                : "Connexion gérée dans Documents (tuile Bridge)."}
            </p>
            {error ? (
              <p
                className="mt-2 rounded-lg px-2 py-1 text-[11px]"
                style={{
                  color: "var(--app-danger)",
                  backgroundColor:
                    "color-mix(in srgb, var(--app-danger) 8%, transparent)",
                  border:
                    "1px solid color-mix(in srgb, var(--app-danger) 35%, transparent)",
                }}
              >
                {error}
              </p>
            ) : null}
          </div>
        </article>

        {/* Option 2 — Import Excel */}
        <article
          className="precision-card flex flex-col rounded-2xl p-5"
          style={{
            backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
            border: "1px solid var(--app-border)",
          }}
        >
          <div className="mb-3 flex items-start gap-3">
            <span
              aria-hidden
              className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "var(--app-surface-soft)",
                border: "1px solid var(--app-border-strong)",
                color: "var(--app-text-primary)",
              }}
            >
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3
                className="text-sm font-semibold"
                style={{ color: "var(--app-text-primary)" }}
              >
                Import manuel Excel
              </h3>
              <p
                className="mt-1 text-xs leading-relaxed"
                style={{ color: "var(--app-text-secondary)" }}
              >
                Pour les entreprises sans Open Banking ou si tu veux importer
                un export comptable. Mêmes graphes, mêmes onglets.
              </p>
            </div>
          </div>

          <ul
            className="mb-4 space-y-1 text-xs"
            style={{ color: "var(--app-text-secondary)" }}
          >
            {[
              "Fichier .xlsx avec 2 feuilles : Comptes + Transactions",
              "Catégories libres (mots-clés)",
              "Mise à jour par ré-import",
              "Coexiste avec Bridge — toggle de source",
            ].map((l) => (
              <li key={l} className="flex items-center gap-1.5">
                <CheckCircle2
                  className="h-3 w-3 flex-shrink-0"
                  style={{ color: C_SUCCESS }}
                />
                <span>{l}</span>
              </li>
            ))}
          </ul>

          <div className="mt-auto">
            <button
              type="button"
              onClick={() => router.push("/tresorerie/import")}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors"
              style={{
                minHeight: 44,
                color: C_GOLD,
                backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
              }}
            >
              <Upload className="h-4 w-4" />
              Importer un fichier Excel
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <p
              className="mt-2 text-[10px]"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              Template documenté sur la page d'import. Limites : 5 Mo · 50
              comptes · 10 000 transactions.
            </p>
          </div>
        </article>
      </div>
    </section>
  );
}
