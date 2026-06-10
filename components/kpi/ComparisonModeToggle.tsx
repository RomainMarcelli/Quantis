// File: components/kpi/ComparisonModeToggle.tsx
// Role: segmented control "% / Volume" qui pilote l'affichage de la
// comparaison période précédente sur toutes les cartes KPI de la page.
//
// Persistance : la sélection est mémorisée par `ComparisonModeProvider`
// (lib/kpi/comparisonModeStore) → conservée d'une page à l'autre et au
// refresh. Le composant est purement présentationnel.
//
// DA : tokens --app-* (jamais de couleur en dur), accent or pour le
// segment actif (12 % bg / 40 % border / texte deep). Touch target 44 px
// par segment, transition courte respectant prefers-reduced-motion.
"use client";

import { useComparisonMode, type ComparisonMode } from "@/lib/kpi/comparisonModeStore";

type Segment = { value: ComparisonMode; label: string; ariaLabel: string };

const SEGMENTS: Segment[] = [
  { value: "percent", label: "%", ariaLabel: "Afficher l'évolution en pourcentage" },
  { value: "volume", label: "Vol.", ariaLabel: "Afficher l'évolution en valeur absolue" },
];

export function ComparisonModeToggle({ className }: { className?: string }) {
  const { mode, setMode } = useComparisonMode();

  return (
    <div
      role="radiogroup"
      aria-label="Mode d'affichage de l'évolution période précédente"
      className={`inline-flex items-center gap-0.5 rounded-lg p-0.5 ${className ?? ""}`.trim()}
      style={{
        backgroundColor: "var(--app-surface-soft)",
        border: "1px solid var(--app-border)",
      }}
    >
      {SEGMENTS.map((seg) => {
        const isActive = mode === seg.value;
        return (
          <button
            key={seg.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-label={seg.ariaLabel}
            onClick={() => setMode(seg.value)}
            className="inline-flex items-center justify-center rounded-md px-3 text-xs font-semibold transition-colors motion-reduce:transition-none"
            style={{
              minHeight: 36,
              minWidth: 44, // touch target horizontal — toggle compact mais cliquable
              backgroundColor: isActive
                ? "rgb(var(--app-brand-gold-deep-rgb) / 12%)"
                : "transparent",
              border: isActive
                ? "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)"
                : "1px solid transparent",
              color: isActive
                ? "var(--app-brand-gold-deep)"
                : "var(--app-text-secondary)",
            }}
          >
            {seg.label}
          </button>
        );
      })}
    </div>
  );
}
