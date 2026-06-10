// File: components/financials/BalanceSheetTable.tsx
// Role: rend le bilan en TABLEAU avec colonne PHOTO d'OUVERTURE (début de
// période) + PHOTO de FERMETURE (fin de période) côte à côte. Le bilan est
// un STOCK — il ne s'additionne pas — donc deux colonnes "instantané" sans
// agrégation entre les deux.
//
// Source des photos :
//   - fermeture : analyse courante (mappedData après recomputeKpisForPeriod —
//     les champs bilan sont déjà des snapshots, recompute n'altère que les
//     flux P&L) ;
//   - ouverture : analyse N-1 du même dossier/source si elle existe. À défaut,
//     on n'affiche que la colonne fermeture et on signale l'absence avec un
//     état vide propre (pas de "—" cryptique partout).
//
// Comparaison : utilise computePeriodComparison + ComparisonMode pour
// l'évolution Δ(fermeture − ouverture) — à interpréter comme la variation
// du stock, PAS un agrégat de flux.
"use client";

import { useState, useMemo } from "react";
import { ChevronDown, ChevronRight, Equal, TrendingDown, TrendingUp } from "lucide-react";
import type { BalanceSheet as BalanceSheetT, FinancialLine, FinancialSection } from "@/lib/financials/types";
import { computePeriodComparison, type PeriodComparison } from "@/lib/kpi/periodComparison";
import { useComparisonMode } from "@/lib/kpi/comparisonModeStore";
import { formatAmount } from "@/components/financials/FinancialsCommon";

type BalanceSheetTableProps = {
  /** Bilan à la fin de période (= snapshot fermeture). */
  closing: BalanceSheetT;
  /** Bilan à l'ouverture de période (= snapshot N-1 si dispo). */
  opening?: BalanceSheetT | null;
  /** Date de fermeture (ISO YYYY-MM-DD) — affichée en tête de colonne. */
  closingDate: string;
  /** Date d'ouverture (ISO YYYY-MM-DD) — affichée si opening fourni. */
  openingDate?: string | null;
};

export function BalanceSheetTable({
  closing,
  opening,
  closingDate,
  openingDate,
}: BalanceSheetTableProps) {
  const hasOpening = Boolean(opening && openingDate);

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
            Bilan
          </h2>
          <p className="mt-0.5 text-[10px] uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
            Photo comptable au {formatDateLabel(closingDate)} — STOCK, ne s'additionne pas sur la période
          </p>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BalanceColumn
          title="Actif"
          sections={[
            closing.actif.immobilise,
            closing.actif.circulant,
          ]}
          extraLines={
            closing.actif.cca !== null && closing.actif.cca !== 0
              ? [{ label: "Charges constatées d'avance", value: closing.actif.cca, pcgCode: "CH" }]
              : []
          }
          total={closing.actif.total}
          openingSections={
            opening
              ? [opening.actif.immobilise, opening.actif.circulant]
              : null
          }
          openingExtraLines={
            opening && opening.actif.cca !== null && opening.actif.cca !== 0
              ? [{ label: "Charges constatées d'avance", value: opening.actif.cca, pcgCode: "CH" }]
              : null
          }
          openingTotal={opening?.actif.total ?? null}
          closingDate={closingDate}
          openingDate={openingDate ?? null}
          hasOpening={hasOpening}
        />
        <BalanceColumn
          title="Passif"
          sections={[
            closing.passif.capitauxPropres,
            closing.passif.provisions,
            closing.passif.dettes,
          ]}
          extraLines={
            closing.passif.pca !== null && closing.passif.pca !== 0
              ? [{ label: "Produits constatés d'avance", value: closing.passif.pca, pcgCode: "EB" }]
              : []
          }
          total={closing.passif.total}
          openingSections={
            opening
              ? [opening.passif.capitauxPropres, opening.passif.provisions, opening.passif.dettes]
              : null
          }
          openingExtraLines={
            opening && opening.passif.pca !== null && opening.passif.pca !== 0
              ? [{ label: "Produits constatés d'avance", value: opening.passif.pca, pcgCode: "EB" }]
              : null
          }
          openingTotal={opening?.passif.total ?? null}
          closingDate={closingDate}
          openingDate={openingDate ?? null}
          hasOpening={hasOpening}
        />
      </div>

      <footer
        className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-t pt-3 text-[10px]"
        style={{ borderColor: "var(--app-border)", color: "var(--app-text-tertiary)" }}
      >
        <span className="italic">
          Cliquez sur une section pour afficher sa ventilation 2033-SD. Les
          comptes individuels (411XXX, 401XXX…) ne sont pas exposés —
          uniquement les agrégats du tableau 2033-SD.
        </span>
        {!hasOpening ? (
          <span className="italic">
            Photo d'ouverture indisponible : aucun bilan N-1 rattaché à ce
            dossier.
          </span>
        ) : null}
      </footer>
    </article>
  );
}

function BalanceColumn({
  title,
  sections,
  extraLines,
  total,
  openingSections,
  openingExtraLines,
  openingTotal,
  hasOpening,
  closingDate,
  openingDate,
}: {
  title: string;
  sections: FinancialSection[];
  extraLines: FinancialLine[];
  total: number | null;
  openingSections: FinancialSection[] | null;
  openingExtraLines: FinancialLine[] | null;
  openingTotal: number | null;
  hasOpening: boolean;
  closingDate: string;
  openingDate: string | null;
}) {
  return (
    <div>
      <p
        className="mb-2 text-[10px] font-mono uppercase tracking-[0.16em]"
        style={{ color: "var(--app-text-tertiary)" }}
      >
        {title}
      </p>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr style={{ borderBottom: "1px solid var(--app-border)" }}>
            <th
              scope="col"
              className="py-2 pr-3 text-left text-[10px] font-mono uppercase tracking-[0.16em]"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              Poste
            </th>
            <th
              scope="col"
              className="py-2 px-2 text-right text-[10px] font-mono uppercase tracking-[0.16em]"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              Fermeture<br />
              <span className="text-[9px] normal-case">{formatDateLabel(closingDate)}</span>
            </th>
            {hasOpening ? (
              <>
                <th
                  scope="col"
                  className="py-2 px-2 text-right text-[10px] font-mono uppercase tracking-[0.16em]"
                  style={{ color: "var(--app-text-tertiary)" }}
                >
                  Ouverture<br />
                  <span className="text-[9px] normal-case">{formatDateLabel(openingDate ?? "")}</span>
                </th>
                <th
                  scope="col"
                  className="py-2 pl-2 text-right text-[10px] font-mono uppercase tracking-[0.16em]"
                  style={{ color: "var(--app-text-tertiary)" }}
                >
                  Δ
                </th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {sections.map((section, idx) => {
            const openingSection = openingSections?.[idx] ?? null;
            return (
              <BalanceSectionRows
                key={`${title}-${idx}`}
                section={section}
                openingSection={openingSection}
                hasOpening={hasOpening}
              />
            );
          })}
          {extraLines.map((line, idx) => {
            const openingLine = openingExtraLines?.[idx] ?? null;
            return (
              <BalanceLineRow
                key={`${title}-extra-${idx}`}
                line={line}
                openingValue={openingLine?.value ?? null}
                hasOpening={hasOpening}
              />
            );
          })}
        </tbody>
        <tfoot>
          {/* REDESIGN §3 — la ligne TOTAL est le héros visuel : fond doré
              renforcé, libellé et montant en gras + taille text-sm pour
              vraiment ressortir. Harmonisé avec les héros du TFT. */}
          <tr
            style={{
              borderTop: "2px solid rgb(var(--app-brand-gold-deep-rgb) / 55%)",
              backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 10%)",
            }}
            data-balance-total={title.toLowerCase()}
          >
            <th
              scope="row"
              className="py-2.5 pr-3 text-left text-sm"
              style={{ color: "var(--app-brand-gold-deep)", fontWeight: 700 }}
            >
              Total {title.toLowerCase()}
            </th>
            <td
              className="py-2.5 px-2 text-right font-mono tabular-nums text-sm"
              style={{
                color: total === null ? "var(--app-text-tertiary)" : "var(--app-brand-gold-deep)",
                fontWeight: 700,
              }}
            >
              {formatAmount(total)}
            </td>
            {hasOpening ? (
              <>
                <td
                  className="py-2.5 px-2 text-right font-mono tabular-nums text-xs"
                  style={{ color: openingTotal === null ? "var(--app-text-tertiary)" : "var(--app-text-secondary)" }}
                >
                  {formatAmount(openingTotal)}
                </td>
                <td className="py-2.5 pl-2 text-right">
                  <DeltaCell current={total} reference={openingTotal} />
                </td>
              </>
            ) : null}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function BalanceSectionRows({
  section,
  openingSection,
  hasOpening,
}: {
  section: FinancialSection;
  openingSection: FinancialSection | null;
  hasOpening: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const closingSubtotal = section.subtotal;
  const openingSubtotal = openingSection?.subtotal ?? null;
  const visibleLines = section.lines.filter((l) => l.value !== null && l.value !== 0);
  // Section "muette" = aucun chiffre disponible. On garde la ligne pour la
  // lecture comptable mais on la rend plus discrète et on désactive le
  // drill-down (rien à expand).
  const isMuted =
    (closingSubtotal === null || closingSubtotal === 0) &&
    (openingSubtotal === null || openingSubtotal === 0) &&
    visibleLines.length === 0;
  const headerColor = isMuted ? "var(--app-text-tertiary)" : "var(--app-text-primary)";
  const headerWeight = isMuted ? 400 : 500;
  const valueColor = isMuted ? "var(--app-text-tertiary)" : "var(--app-text-primary)";

  return (
    <>
      <tr style={{ borderBottom: "1px solid var(--app-border)" }}>
        <th scope="row" className="py-2 pr-3 text-left">
          <button
            type="button"
            onClick={() => !isMuted && setExpanded((v) => !v)}
            disabled={isMuted}
            className="flex items-center gap-2 text-left text-xs motion-reduce:transition-none disabled:cursor-default"
            aria-expanded={isMuted ? undefined : expanded}
            style={{ minHeight: 44, color: headerColor, fontWeight: headerWeight }}
          >
            {isMuted ? (
              <span className="inline-block h-3.5 w-3.5" aria-hidden />
            ) : expanded ? (
              <ChevronDown className="h-3.5 w-3.5" style={{ color: "var(--app-text-tertiary)" }} />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" style={{ color: "var(--app-text-tertiary)" }} />
            )}
            {section.title}
          </button>
        </th>
        <td className="py-2 px-2 text-right font-mono tabular-nums text-xs" style={{ color: valueColor }}>
          {formatAmount(closingSubtotal)}
        </td>
        {hasOpening ? (
          <>
            <td className="py-2 px-2 text-right font-mono tabular-nums text-xs" style={{ color: "var(--app-text-tertiary)" }}>
              {formatAmount(openingSubtotal)}
            </td>
            <td className="py-2 pl-2 text-right">
              <DeltaCell current={closingSubtotal} reference={openingSubtotal} />
            </td>
          </>
        ) : null}
      </tr>
      {expanded ? (
        <tr>
          <td colSpan={hasOpening ? 4 : 2} className="px-3 py-2" style={{ backgroundColor: "var(--app-surface-soft)" }}>
            {visibleLines.length === 0 ? (
              <p className="text-[11px] italic" style={{ color: "var(--app-text-tertiary)" }}>
                Pas de ventilation disponible pour cette source.
              </p>
            ) : (
              <ul className="space-y-1">
                {visibleLines.map((line, idx) => {
                  const openingValue = openingSection?.lines[idx]?.value ?? null;
                  return (
                    <li
                      key={idx}
                      className="grid grid-cols-[1fr_auto_auto] items-baseline gap-3 text-[11px]"
                      title={line.tooltip ?? (line.pcgCode ? `2033-SD : ${line.pcgCode}` : undefined)}
                    >
                      <span style={{ color: "var(--app-text-secondary)" }}>{line.label}</span>
                      <span className="font-mono tabular-nums" style={{ color: "var(--app-text-primary)" }}>
                        {formatAmount(line.value)}
                      </span>
                      {hasOpening ? (
                        <span className="font-mono tabular-nums text-right" style={{ color: "var(--app-text-tertiary)" }}>
                          {formatAmount(openingValue)}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </td>
        </tr>
      ) : null}
    </>
  );
}

function BalanceLineRow({
  line,
  openingValue,
  hasOpening,
}: {
  line: FinancialLine;
  openingValue: number | null;
  hasOpening: boolean;
}) {
  return (
    <tr style={{ borderBottom: "1px solid var(--app-border)" }}>
      <th scope="row" className="py-2 pr-3 text-left text-xs" style={{ color: "var(--app-text-secondary)" }}>
        {line.label}
      </th>
      <td className="py-2 px-2 text-right font-mono tabular-nums text-xs" style={{ color: "var(--app-text-primary)" }}>
        {formatAmount(line.value)}
      </td>
      {hasOpening ? (
        <>
          <td className="py-2 px-2 text-right font-mono tabular-nums text-xs" style={{ color: "var(--app-text-tertiary)" }}>
            {formatAmount(openingValue)}
          </td>
          <td className="py-2 pl-2 text-right">
            <DeltaCell current={line.value} reference={openingValue} />
          </td>
        </>
      ) : null}
    </tr>
  );
}

function DeltaCell({ current, reference }: { current: number | null; reference: number | null }) {
  const { mode } = useComparisonMode();
  const comparison = computePeriodComparison(current, reference, null);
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
  const Icon = comparison.deltaAbs === 0 ? Equal : comparison.deltaAbs > 0 ? TrendingUp : TrendingDown;
  // Pour un bilan, la "polarité" de la variation dépend du poste (un actif
  // qui augmente est positif, une dette qui augmente est négatif). On reste
  // neutre côté couleur ici — le sens est laissé à la lecture humaine.
  return (
    <span
      className="inline-flex items-center gap-1 font-mono tabular-nums text-[11px]"
      style={{ color: "var(--app-text-secondary)" }}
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

function formatDateLabel(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}
