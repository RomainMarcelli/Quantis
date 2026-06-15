// File: components/kpi/ComparisonReferenceToggle.tsx
// Role: segmented control "N-1 / Budget" — bascule la RÉFÉRENCE de comparaison
// KPI globalement sur la page. Persistance via `ComparisonReferenceProvider`.
//
// Aligné stylistiquement sur `ComparisonModeToggle` (% / Vol.) — même DA :
// fond surface-soft, accent or sur le segment actif, touch-target 36 × 44.
//
// Le toggle est désactivé pour le segment "Budget" si `budgetAvailable=false`
// (= pas de budget importé pour la période). Le caller informe le toggle via
// cette prop ; l'utilisateur voit immédiatement que l'option est inactive,
// avec un tooltip natif explicatif.
"use client";

import {
  useComparisonReference,
  type ComparisonReference,
} from "@/lib/kpi/comparisonReferenceStore";
import { effectiveComparisonReference } from "@/lib/kpi/effectiveComparisonReference";

type Segment = {
  value: ComparisonReference;
  label: string;
  ariaLabel: string;
};

const SEGMENTS: Segment[] = [
  { value: "previous", label: "N-1", ariaLabel: "Comparer à la période précédente" },
  { value: "budget", label: "Budget", ariaLabel: "Comparer au budget prévisionnel" },
];

type ComparisonReferenceToggleProps = {
  className?: string;
  /** Si false, le segment "Budget" est désactivé (pas de budget pour la période). */
  budgetAvailable: boolean;
};

export function ComparisonReferenceToggle({
  className,
  budgetAvailable,
}: ComparisonReferenceToggleProps) {
  const { reference, setReference } = useComparisonReference();
  const effectiveReference = effectiveComparisonReference(reference, budgetAvailable);

  return (
    <div
      role="radiogroup"
      aria-label="Référence de comparaison KPI"
      className={`inline-flex items-center gap-0.5 rounded-lg p-0.5 ${className ?? ""}`.trim()}
      style={{
        backgroundColor: "var(--app-surface-soft)",
        border: "1px solid var(--app-border)",
      }}
    >
      {SEGMENTS.map((seg) => {
        const isActive = effectiveReference === seg.value;
        const isDisabled = seg.value === "budget" && !budgetAvailable;
        const labelClickable = !isDisabled;
        return (
          <button
            key={seg.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-disabled={isDisabled}
            aria-label={
              isDisabled
                ? `${seg.ariaLabel} — aucun budget importé pour cette période`
                : seg.ariaLabel
            }
            title={
              isDisabled
                ? "Aucun budget importé pour cette période. Importez un budget depuis la page Budget."
                : undefined
            }
            onClick={() => {
              if (labelClickable) setReference(seg.value);
            }}
            disabled={isDisabled}
            className="inline-flex items-center justify-center rounded-md px-3 text-xs font-semibold transition-colors motion-reduce:transition-none disabled:cursor-not-allowed"
            style={{
              minHeight: 36,
              minWidth: 60,
              backgroundColor: isActive
                ? "rgb(var(--app-brand-gold-deep-rgb) / 12%)"
                : "transparent",
              border: isActive
                ? "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)"
                : "1px solid transparent",
              color: isActive
                ? "var(--app-brand-gold-deep)"
                : isDisabled
                  ? "var(--app-text-tertiary)"
                  : "var(--app-text-secondary)",
              opacity: isDisabled ? 0.55 : 1,
            }}
          >
            {seg.label}
          </button>
        );
      })}
    </div>
  );
}
