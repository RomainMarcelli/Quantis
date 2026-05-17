// app/analysis/error.tsx
// Error boundary Next.js — affiche la stack trace si AnalysisDetailView
// crash au rendu (au lieu d'un écran noir).
"use client";

import { useEffect } from "react";

export default function AnalysisError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error("[analysis/error] caught:", error);
  }, [error]);

  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <div className="mx-auto max-w-3xl">
        <div
          className="rounded-2xl p-6"
          style={{
            backgroundColor: "rgb(var(--app-danger-rgb, 239 68 68) / 8%)",
            border: "1px solid rgb(var(--app-danger-rgb, 239 68 68) / 30%)",
          }}
        >
          <h1
            className="text-xl font-semibold"
            style={{ color: "var(--app-danger, #EF4444)" }}
          >
            Crash au rendu de /analysis
          </h1>
          <p className="mt-2 text-sm" style={{ color: "var(--app-text-secondary)" }}>
            Cette page est un fallback debug : normalement il y aurait un écran
            noir, ici on affiche l'erreur exacte.
          </p>

          <div className="mt-5">
            <p
              className="text-xs font-medium uppercase tracking-wider"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              Message
            </p>
            <pre
              className="mt-1 overflow-x-auto rounded-lg p-3 text-xs"
              style={{
                backgroundColor: "var(--app-surface-soft)",
                color: "var(--app-text-primary)",
                border: "1px solid var(--app-border)",
              }}
            >
              {error.message || "(no message)"}
            </pre>
          </div>

          {error.digest ? (
            <div className="mt-3">
              <p
                className="text-xs font-medium uppercase tracking-wider"
                style={{ color: "var(--app-text-tertiary)" }}
              >
                Digest
              </p>
              <pre
                className="mt-1 overflow-x-auto rounded-lg p-3 text-xs"
                style={{
                  backgroundColor: "var(--app-surface-soft)",
                  color: "var(--app-text-primary)",
                  border: "1px solid var(--app-border)",
                }}
              >
                {error.digest}
              </pre>
            </div>
          ) : null}

          {error.stack ? (
            <div className="mt-3">
              <p
                className="text-xs font-medium uppercase tracking-wider"
                style={{ color: "var(--app-text-tertiary)" }}
              >
                Stack trace
              </p>
              <pre
                className="mt-1 max-h-[50vh] overflow-auto rounded-lg p-3 text-xs"
                style={{
                  backgroundColor: "var(--app-surface-soft)",
                  color: "var(--app-text-primary)",
                  border: "1px solid var(--app-border)",
                }}
              >
                {error.stack}
              </pre>
            </div>
          ) : null}

          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={reset}
              className="rounded-lg px-4 py-2 text-sm font-medium"
              style={{
                border: "1px solid var(--app-border)",
                color: "var(--app-text-primary)",
                backgroundColor: "var(--app-surface-soft)",
              }}
            >
              Réessayer
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
