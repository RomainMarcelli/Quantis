// File: components/financials/SigCascadeTable.tsx
// Role: rend la cascade SIG (compte de résultat en présentation française)
// sous forme de TABLEAU comptable lisible, avec :
//   - colonne période courante (alimentée par recomputeKpisForPeriod →
//     reflète la fenêtre TemporalityBar) ;
//   - colonne période de référence N-1 (optionnelle — masquée si pas d'analyse
//     précédente disponible) ;
//   - colonne d'évolution réutilisant computePeriodComparison + le toggle
//     volume/% global (ComparisonModeProvider) ;
//   - drill-down par ligne : clic → expand → composants signés détaillés.
//
// Tableau strict (vraiment un <table>) avec alignement à droite des montants
// + tabular-nums monospace. Aligné sur la DA : tokens --app-*, jamais de
// couleur en dur. Touch targets ≥ 44px (boutons d'expansion = 44 px).
"use client";

import { useState, useMemo } from "react";
import { ChevronDown, ChevronRight, Equal, TrendingDown, TrendingUp } from "lucide-react";
import type { SigCascade, SigComponent, SigStep } from "@/lib/financials/buildSigCascade";
import { computePeriodComparison, type PeriodComparison } from "@/lib/kpi/periodComparison";
import { useComparisonMode } from "@/lib/kpi/comparisonModeStore";
import { formatAmount } from "@/components/financials/FinancialsCommon";

type SigCascadeTableProps = {
  cascade: SigCascade;
  referenceCascade?: SigCascade | null;
  /** Libellé période en tête de colonne courante ("Du DD/MM/YYYY au DD/MM/YYYY"
   *  ou "Exercice 2025"). */
  periodLabel: string;
  /** Libellé colonne de référence ("Exercice 2024"). Masqué si null. */
  referenceLabel?: string | null;
};

export function SigCascadeTable({
  cascade,
  referenceCascade,
  periodLabel,
  referenceLabel,
}: SigCascadeTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { mode } = useComparisonMode();
  const hasReference = Boolean(referenceCascade && referenceLabel);

  // Indexe les steps de référence par id pour O(1) lookup ligne par ligne.
  const referenceById = useMemo(() => {
    const map = new Map<string, SigStep>();
    if (referenceCascade) {
      for (const s of referenceCascade.steps) map.set(s.id, s);
    }
    return map;
  }, [referenceCascade]);

  return (
    <article
      className="rounded-2xl px-3 py-4 sm:px-5 sm:py-5"
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
        border: "1px solid var(--app-border)",
        backdropFilter: "blur(24px)",
      }}
    >
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-3 border-b pb-3" style={{ borderColor: "var(--app-border)" }}>
        <div>
          <h2 className="text-sm font-semibold tracking-wide" style={{ color: "var(--app-text-primary)" }}>
            Compte de résultat (SIG)
          </h2>
          <p className="mt-0.5 text-[10px] uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
            Soldes intermédiaires de gestion — agrégés sur la période
          </p>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
          {periodLabel}
        </span>
      </header>

      {/* Vue tableau desktop ≥ md, accordéon empilé mobile.
          Le tableau natif permet l'alignement strict des montants + a11y
          screen-reader (caption + headers). */}
      <div className="hidden md:block">
        <table className="w-full border-collapse text-xs">
          <caption className="sr-only">Cascade SIG de {periodLabel}</caption>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--app-border)" }}>
              <th
                scope="col"
                className="py-2 pr-3 text-left text-[10px] font-mono uppercase tracking-[0.16em]"
                style={{ color: "var(--app-text-tertiary)" }}
              >
                Solde
              </th>
              <th
                scope="col"
                className="py-2 px-3 text-right text-[10px] font-mono uppercase tracking-[0.16em]"
                style={{ color: "var(--app-text-tertiary)" }}
              >
                {periodLabel}
              </th>
              {hasReference ? (
                <>
                  <th
                    scope="col"
                    className="py-2 px-3 text-right text-[10px] font-mono uppercase tracking-[0.16em]"
                    style={{ color: "var(--app-text-tertiary)" }}
                  >
                    {referenceLabel}
                  </th>
                  <th
                    scope="col"
                    className="py-2 pl-3 text-right text-[10px] font-mono uppercase tracking-[0.16em]"
                    style={{ color: "var(--app-text-tertiary)" }}
                  >
                    Évolution ({mode === "percent" ? "%" : "Vol."})
                  </th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {cascade.steps.map((step) => (
              <SigStepRow
                key={step.id}
                step={step}
                referenceValue={referenceById.get(step.id)?.value ?? null}
                hasReference={hasReference}
                mode={mode}
                expanded={expandedId === step.id}
                onToggle={() => setExpandedId(expandedId === step.id ? null : step.id)}
              />
            ))}
          </tbody>
        </table>
      </div>

      {/* Vue accordéon mobile : pile de cartes avec drill-down inline. */}
      <div className="md:hidden space-y-2">
        {cascade.steps.map((step) => (
          <SigStepCardMobile
            key={step.id}
            step={step}
            referenceValue={referenceById.get(step.id)?.value ?? null}
            hasReference={hasReference}
            mode={mode}
            expanded={expandedId === step.id}
            onToggle={() => setExpandedId(expandedId === step.id ? null : step.id)}
            periodLabel={periodLabel}
            referenceLabel={referenceLabel ?? null}
          />
        ))}
      </div>
    </article>
  );
}

// ───────────────────────── Desktop row ────────────────────────────────

function SigStepRow({
  step,
  referenceValue,
  hasReference,
  mode,
  expanded,
  onToggle,
}: {
  step: SigStep;
  referenceValue: number | null;
  hasReference: boolean;
  mode: "percent" | "volume";
  expanded: boolean;
  onToggle: () => void;
}) {
  // REDESIGN §3 — hiérarchie visuelle harmonisée avec le TFT :
  //   * "final" = héros (résultat net, etc.) : OR, GROS, fond doré
  //   * "step"  = soldes intermédiaires (CA, VA, EBE) : PRIMARY, semi-bold
  //   * autres = lignes de calcul intermédiaires : SECONDARY, taille normale
  // Quand `step.value === null`, on conserve l'intensité pour le LIBELLÉ
  // (on doit pouvoir lire qu'il s'agit de "Marge commerciale") mais la CELLULE
  // MONTANT passe en tertiary "—" : l'utilisateur voit que la donnée manque.
  const isFinal = step.intensity === "final";
  const isStep = step.intensity === "step";
  const isNullValue = step.value === null;
  const labelStyling = isFinal
    ? { color: "var(--app-brand-gold-deep)", fontWeight: 700, fontSize: "0.8125rem" }
    : isStep
      ? { color: "var(--app-text-primary)", fontWeight: 600 }
      : { color: "var(--app-text-secondary)" };
  const valueStyling = isNullValue
    ? { color: "var(--app-text-tertiary)", fontWeight: 400 }
    : isFinal
      ? { color: "var(--app-brand-gold-deep)", fontWeight: 700, fontSize: "0.875rem" }
      : isStep
        ? { color: "var(--app-text-primary)", fontWeight: 600 }
        : { color: "var(--app-text-secondary)" };
  const rowBg = isFinal ? "rgb(var(--app-brand-gold-deep-rgb) / 8%)" : undefined;
  const rowBorderTop = isFinal ? "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)" : undefined;
  const comparison = computePeriodComparison(step.value, referenceValue, null);

  return (
    <>
      <tr
        className="motion-reduce:transition-none transition-colors"
        style={{
          borderTop: rowBorderTop,
          borderBottom: "1px solid var(--app-border)",
          backgroundColor: rowBg,
        }}
        data-sig-step={step.id}
        data-sig-intensity={step.intensity}
      >
        <td className="py-2 pr-3">
          <button
            type="button"
            onClick={onToggle}
            className="flex items-center gap-2 text-left motion-reduce:transition-none"
            aria-expanded={expanded}
            aria-controls={`sig-drill-${step.id}`}
            style={{ minHeight: 44, ...labelStyling }}
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 flex-shrink-0" style={{ color: "var(--app-text-tertiary)" }} />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 flex-shrink-0" style={{ color: "var(--app-text-tertiary)" }} />
            )}
            <span>{step.label}</span>
          </button>
        </td>
        <td
          className="py-2 px-3 text-right font-mono tabular-nums"
          style={valueStyling}
        >
          {formatAmount(step.value)}
        </td>
        {hasReference ? (
          <>
            <td
              className="py-2 px-3 text-right font-mono tabular-nums"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              {formatAmount(referenceValue)}
            </td>
            <td className="py-2 pl-3 text-right">
              <EvolutionBadge comparison={comparison} mode={mode} />
            </td>
          </>
        ) : null}
      </tr>
      {expanded ? (
        <tr id={`sig-drill-${step.id}`}>
          <td
            colSpan={hasReference ? 4 : 2}
            className="px-3 py-3"
            style={{ backgroundColor: "var(--app-surface-soft)" }}
          >
            <DrillDownPanel step={step} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

// ───────────────────────── Mobile card ────────────────────────────────

function SigStepCardMobile({
  step,
  referenceValue,
  hasReference,
  mode,
  expanded,
  onToggle,
  periodLabel,
  referenceLabel,
}: {
  step: SigStep;
  referenceValue: number | null;
  hasReference: boolean;
  mode: "percent" | "volume";
  expanded: boolean;
  onToggle: () => void;
  periodLabel: string;
  referenceLabel: string | null;
}) {
  const comparison = computePeriodComparison(step.value, referenceValue, null);
  const isFinal = step.intensity === "final";
  const isNullValue = step.value === null;
  return (
    <div
      className="rounded-xl"
      style={{
        border: `1px solid ${isFinal ? "rgb(var(--app-brand-gold-deep-rgb) / 40%)" : "var(--app-border)"}`,
        backgroundColor: isFinal
          ? "rgb(var(--app-brand-gold-deep-rgb) / 6%)"
          : "var(--app-surface-soft)",
      }}
      data-sig-step={step.id}
      data-sig-intensity={step.intensity}
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-3 py-3 motion-reduce:transition-none"
        aria-expanded={expanded}
        style={{ minHeight: 44 }}
      >
        <span className="flex items-center gap-2 text-left" style={{
          color: isFinal ? "var(--app-brand-gold-deep)" : "var(--app-text-primary)",
          fontWeight: isFinal ? 700 : 500,
          fontSize: isFinal ? "0.8125rem" : "0.75rem",
        }}>
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" style={{ color: "var(--app-text-tertiary)" }} />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" style={{ color: "var(--app-text-tertiary)" }} />
          )}
          {step.label}
        </span>
        <span className="font-mono tabular-nums" style={{
          color: isNullValue
            ? "var(--app-text-tertiary)"
            : isFinal
              ? "var(--app-brand-gold-deep)"
              : "var(--app-text-primary)",
          fontWeight: isFinal ? 700 : 600,
          fontSize: isFinal ? "0.875rem" : "0.75rem",
        }}>
          {formatAmount(step.value)}
        </span>
      </button>
      {hasReference ? (
        <div className="flex items-center justify-between gap-3 px-3 pb-2 text-[11px]" style={{ color: "var(--app-text-tertiary)" }}>
          <span>vs {referenceLabel}</span>
          <span className="font-mono tabular-nums">{formatAmount(referenceValue)}</span>
          <EvolutionBadge comparison={comparison} mode={mode} />
        </div>
      ) : (
        <p className="px-3 pb-2 text-[10px] italic" style={{ color: "var(--app-text-tertiary)" }}>
          {periodLabel}
        </p>
      )}
      {expanded ? (
        <div className="border-t px-3 py-3" style={{ borderColor: "var(--app-border)" }}>
          <DrillDownPanel step={step} />
        </div>
      ) : null}
    </div>
  );
}

// ───────────────────────── Drill-down panel ───────────────────────────

function DrillDownPanel({ step }: { step: SigStep }) {
  const visible = step.components.filter((c) => c.value !== null && c.value !== 0);
  return (
    <div className="space-y-2">
      <p className="text-[11px] italic" style={{ color: "var(--app-text-tertiary)" }}>
        Formule : <span className="font-mono">{step.formulaHint}</span>
      </p>
      {visible.length === 0 ? (
        <p className="text-xs italic" style={{ color: "var(--app-text-tertiary)" }}>
          Aucune composante exploitable sur cette période. Les détails par
          compte (411XXX, 401XXX…) ne sont pas persistés dans l'analyse —
          seuls les agrégats 2033-SD sont disponibles.
        </p>
      ) : (
        <ul className="space-y-1">
          {visible.map((c, idx) => (
            <DrillDownLine key={`${step.id}-${idx}`} component={c} />
          ))}
        </ul>
      )}
    </div>
  );
}

function DrillDownLine({ component }: { component: SigComponent }) {
  const negative = typeof component.value === "number" && component.value < 0;
  return (
    <li
      className="grid grid-cols-[1fr_auto] items-baseline gap-3 py-1 text-[11px]"
      title={
        component.tooltip
          ? `${component.tooltip}${component.pcgCode ? ` (2033-SD : ${component.pcgCode})` : ""}`
          : component.pcgCode
            ? `2033-SD : ${component.pcgCode}`
            : undefined
      }
    >
      <span style={{ color: "var(--app-text-secondary)" }}>{component.label}</span>
      <span
        className="font-mono tabular-nums"
        style={{ color: negative ? "var(--app-danger)" : "var(--app-text-primary)" }}
      >
        {formatAmount(component.value)}
      </span>
    </li>
  );
}

// ───────────────────────── Evolution badge ────────────────────────────

function EvolutionBadge({
  comparison,
  mode,
}: {
  comparison: PeriodComparison | null;
  mode: "percent" | "volume";
}) {
  if (!comparison) {
    return (
      <span className="font-mono tabular-nums text-[11px]" style={{ color: "var(--app-text-tertiary)" }}>
        —
      </span>
    );
  }
  const effectiveMode = mode === "percent" && comparison.deltaPct === null ? "volume" : mode;
  const text = effectiveMode === "percent"
    ? formatPercent(comparison.deltaPct)
    : formatAmount(comparison.deltaAbs);
  const positive = comparison.isPositive === true;
  const negative = comparison.isPositive === false;
  const Icon = comparison.deltaAbs === 0 ? Equal : comparison.deltaAbs > 0 ? TrendingUp : TrendingDown;
  const color = positive
    ? "var(--app-success)"
    : negative
      ? "var(--app-danger)"
      : "var(--app-text-secondary)";
  return (
    <span
      className="inline-flex items-center gap-1 font-mono tabular-nums text-[11px]"
      style={{ color }}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {text}
    </span>
  );
}

function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)} %`;
}
