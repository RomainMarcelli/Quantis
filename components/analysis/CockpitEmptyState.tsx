// File: components/analysis/CockpitEmptyState.tsx
// Role: état vide PARTAGÉ des pages cockpit (Synthèse, Tableau de bord). Même
// bloc que la Synthèse — centré, DA --app-*, touch ≥ 44 px, pas d'emoji.
// Affiché quand l'utilisateur n'a aucune analyse (jamais importé) ou quand
// l'exercice sélectionné n'a pas de données. Remplace les anciens messages
// "Aucune analyse disponible…" (bandeau rouge dupliqué).
"use client";

import { FileText, Inbox, Pencil, Plug } from "lucide-react";

export function CockpitEmptyState({
  hasAnyAnalysis,
  onImport,
  onConnect,
  onManualEntry,
}: {
  hasAnyAnalysis: boolean;
  onImport: () => void;
  onConnect: () => void;
  onManualEntry: () => void;
}) {
  const title = hasAnyAnalysis
    ? "Aucune donnée pour cet exercice"
    : "Aucune donnée à afficher";
  const description = hasAnyAnalysis
    ? "Aucune analyse n'est disponible pour l'année sélectionnée. Importez un fichier de cet exercice, connectez une source comptable, ou changez d'année dans le filtre."
    : "Importez vos états financiers ou connectez une source pour démarrer votre analyse Vyzor.";

  return (
    <section
      className="precision-card mx-auto flex w-full flex-col items-center rounded-2xl p-8 text-center md:p-12"
      style={{ maxWidth: 640 }}
    >
      <span
        className="mb-5 flex h-16 w-16 items-center justify-center rounded-full"
        style={{
          backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 10%)",
          border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 28%)",
        }}
      >
        <Inbox
          className="h-7 w-7"
          style={{ color: "var(--app-brand-gold-deep)" }}
          aria-hidden
        />
      </span>

      <h2
        className="text-lg font-semibold md:text-xl"
        style={{ color: "var(--app-text-primary)" }}
      >
        {title}
      </h2>
      <p
        className="mt-2 max-w-md text-sm leading-relaxed"
        style={{ color: "var(--app-text-secondary)" }}
      >
        {description}
      </p>

      <div className="mt-6 flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
        <button
          type="button"
          onClick={onImport}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors"
          style={{
            minHeight: 44,
            background: "linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%)",
            color: "#1a1505",
            boxShadow: "0 0 22px rgba(197,160,89,0.22)",
          }}
        >
          <FileText className="h-4 w-4" aria-hidden />
          Importer un fichier
        </button>
        <button
          type="button"
          onClick={onConnect}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors"
          style={{
            minHeight: 44,
            border: "1px solid var(--app-border-strong)",
            backgroundColor: "var(--app-card-bg)",
            color: "var(--app-text-primary)",
          }}
        >
          <Plug className="h-4 w-4" aria-hidden />
          Connecter une source
        </button>
        <button
          type="button"
          onClick={onManualEntry}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm transition-colors"
          style={{
            minHeight: 44,
            color: "var(--app-text-secondary)",
          }}
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden />
          Saisie manuelle
        </button>
      </div>
    </section>
  );
}
