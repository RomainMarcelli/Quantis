// File: components/financials/CashFlowStatementTable.tsx
// Role: rend le Tableau de Flux de Trésorerie (TFT — méthode indirecte) sous
// forme de tableau comptable lisible. 3 rubriques + contrôle d'équilibre en
// pied.
//
// REDESIGN_ETATS_FINANCIERS §2 (10/06/2026)
// ─────────────────────────────────────────
// Hiérarchie visuelle stricte (objectif : qu'on sache où regarder) :
//   • SOUS-TOTAUX de rubrique = héros visuels (gros, en évidence, signe
//     coloré, icône représentative). On les lit en 1 seconde.
//   • Lignes de DETAIL = secondaires (indentées, couleur tertiaire). Elles
//     EXPLIQUENT le sous-total, elles ne le concurrencent pas.
//   • Postes NON DISPONIBLES ("—") regroupés dans une ligne repliable
//     "X postes non disponibles dans cette source" plutôt que polluer
//     l'affichage avec 6 lignes "—". Le détail reste accessible si l'user
//     clique.
//   • CONTROLE FINAL = le verdict du DAF — bloc grand format avec pastille
//     statut, écart en gros, paragraphe explicatif si warning/error.
//
// Indicateurs entrée/sortie de cash :
//   • Sous-total positif (rubrique génère du cash) → couleur success +
//     icône ArrowDownToLine (cash qui rentre) ;
//   • Sous-total négatif (rubrique consomme du cash) → couleur danger +
//     icône ArrowUpFromLine (cash qui sort) ;
//   • Sous-total null/partiel → couleur tertiary + icône MinusCircle.
//
// AUCUN CALCUL N'EST MODIFIÉ — toutes les valeurs proviennent du builder
// `lib/financials/buildCashFlowStatement.ts`. Refonte 100 % visuelle.
"use client";

import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Equal,
  MinusCircle,
} from "lucide-react";
import type { CashFlowStatement, CashFlowLine, CashFlowSection } from "@/lib/financials/buildCashFlowStatement";
import { formatAmount } from "@/components/financials/FinancialsCommon";

type CashFlowStatementTableProps = {
  tft: CashFlowStatement;
  /** Libellé période en tête ("Du DD/MM/YYYY au DD/MM/YYYY" / "Exercice 2026"). */
  periodLabel: string;
  /** Libellé court de l'ouverture (ex: "31/12/2025"). Optionnel. */
  openingLabel?: string | null;
  /** Libellé court de la fermeture (ex: "31/12/2026"). Optionnel. */
  closingLabel?: string | null;
};

export function CashFlowStatementTable({
  tft,
  periodLabel,
  openingLabel,
  closingLabel,
}: CashFlowStatementTableProps) {
  return (
    <article
      className="rounded-2xl px-3 py-4 sm:px-5 sm:py-5"
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
        border: "1px solid var(--app-border)",
        backdropFilter: "blur(24px)",
      }}
      data-tft-root
    >
      <header
        className="mb-4 flex flex-wrap items-baseline justify-between gap-3 border-b pb-3"
        style={{ borderColor: "var(--app-border)" }}
      >
        <div>
          <h2 className="text-sm font-semibold tracking-wide" style={{ color: "var(--app-text-primary)" }}>
            Tableau de flux de trésorerie
          </h2>
          <p className="mt-0.5 text-[10px] uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
            Méthode indirecte — 3 rubriques (activité / investissement / financement)
          </p>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
          {periodLabel}
        </span>
      </header>

      {tft.missingOpening ? <NoOpeningBanner /> : null}

      <div className="space-y-3">
        <TfTSectionBlock section={tft.operating} />
        <TfTSectionBlock section={tft.investing} />
        <TfTSectionBlock section={tft.financing} />
      </div>

      <ControlBlock
        tft={tft}
        openingLabel={openingLabel ?? null}
        closingLabel={closingLabel ?? null}
      />

      <footer
        className="mt-4 border-t pt-3 text-[10px] leading-relaxed"
        style={{ borderColor: "var(--app-border)", color: "var(--app-text-tertiary)" }}
      >
        Les postes affichés « — » ne sont pas disponibles dans la source courante.
        Aucune valeur n'est inventée ; la fiabilité du contrôle dépend de la
        complétude du bilan.
      </footer>
    </article>
  );
}

// ─── Section block (sous-total = héros) ─────────────────────────────────

function TfTSectionBlock({ section }: { section: CashFlowSection }) {
  const [expanded, setExpanded] = useState(false);

  // Partition lignes disponibles / non disponibles. Les "—" sont groupées
  // dans une ligne dépliable pour ne pas polluer l'affichage.
  const availableLines = section.lines.filter((l) => !l.unavailable);
  const unavailableLines = section.lines.filter((l) => l.unavailable);

  const subtotal = section.subtotal;
  const flow = subtotal === null ? "neutral" : subtotal > 0 ? "in" : subtotal < 0 ? "out" : "neutral";
  const accent = FLOW_COLOR[flow];
  const FlowIcon = FLOW_ICON[flow];

  return (
    <section
      className="rounded-xl"
      style={{
        border: `1px solid ${section.partial ? "color-mix(in srgb, var(--app-warning) 35%, transparent)" : "var(--app-border)"}`,
        backgroundColor: "var(--app-surface-soft)",
      }}
      data-tft-section={section.id}
    >
      {/* HERO ROW — Le sous-total est le héros : icône flux + libellé + montant
          XL coloré selon le sens du cash. On peut le lire d'un coup d'œil. */}
      <div className="flex items-center gap-3 px-4 py-3">
        <span
          className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full"
          style={{
            color: accent,
            backgroundColor: `color-mix(in srgb, ${accent} 10%, transparent)`,
            border: `1px solid color-mix(in srgb, ${accent} 35%, transparent)`,
          }}
          aria-hidden
        >
          <FlowIcon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3
            className="text-[11px] font-semibold uppercase tracking-[0.14em]"
            style={{ color: "var(--app-text-primary)" }}
          >
            {section.title}
          </h3>
          <p
            className="mt-0.5 text-[10px]"
            style={{ color: section.partial ? "var(--app-warning)" : "var(--app-text-tertiary)" }}
          >
            {section.partial
              ? "Sous-total partiel — postes manquants dans cette source"
              : FLOW_LABEL[flow]}
          </p>
        </div>
        <span
          className="flex-shrink-0 font-mono tabular-nums"
          data-tft-subtotal={section.id}
          style={{
            color: subtotal === null ? "var(--app-text-tertiary)" : accent,
            fontSize: "1.125rem",
            fontWeight: 600,
          }}
        >
          {formatAmount(subtotal)}
        </span>
      </div>

      {/* TOGGLE DETAIL — chevron à droite, touch >= 44px, expand/collapse */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 border-t px-4 py-2 text-left motion-reduce:transition-none"
        style={{
          borderColor: "var(--app-border)",
          color: "var(--app-text-tertiary)",
          minHeight: 44,
        }}
        aria-expanded={expanded}
        aria-controls={`tft-detail-${section.id}`}
      >
        <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          {expanded ? "Masquer le détail" : "Voir le détail"}
          {unavailableLines.length > 0 ? (
            <span className="ml-1">
              ({availableLines.length} dispo · {unavailableLines.length} indispo)
            </span>
          ) : null}
        </span>
      </button>

      {expanded ? (
        <div
          id={`tft-detail-${section.id}`}
          className="space-y-0.5 border-t px-4 py-3"
          style={{ borderColor: "var(--app-border)" }}
        >
          {availableLines.map((line) => (
            <CashFlowLineRow key={line.id} line={line} />
          ))}
          {unavailableLines.length > 0 ? (
            <UnavailableLinesGroup lines={unavailableLines} />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

// ─── Lignes ─────────────────────────────────────────────────────────────

function CashFlowLineRow({ line }: { line: CashFlowLine }) {
  const negative = typeof line.value === "number" && line.value < 0;
  return (
    <div
      className="grid grid-cols-[1fr_auto] items-baseline gap-3 py-1 pl-3 text-xs"
      data-tft-line={line.id}
      data-tft-unavailable={line.unavailable ? "true" : "false"}
      title={line.tooltip ?? undefined}
    >
      <span className="truncate" style={{ color: "var(--app-text-secondary)" }}>
        {line.label}
      </span>
      <span
        className="flex-shrink-0 font-mono tabular-nums"
        style={{
          color: line.unavailable
            ? "var(--app-text-tertiary)"
            : negative
              ? "var(--app-danger)"
              : "var(--app-text-primary)",
        }}
      >
        {formatAmount(line.value)}
      </span>
    </div>
  );
}

/** Regroupe les postes "—" dans un bloc replié-par-défaut pour ne pas
 *  polluer la lecture. L'utilisateur peut toujours les voir s'il insiste. */
function UnavailableLinesGroup({ lines }: { lines: CashFlowLine[] }) {
  const [showRaw, setShowRaw] = useState(false);
  return (
    <div
      className="mt-1 rounded-lg px-3 py-2"
      style={{
        backgroundColor: "color-mix(in srgb, var(--app-warning) 5%, transparent)",
        border: "1px dashed color-mix(in srgb, var(--app-warning) 30%, transparent)",
      }}
      data-tft-unavailable-group
    >
      <button
        type="button"
        onClick={() => setShowRaw((v) => !v)}
        className="flex w-full items-center justify-between gap-2 text-left text-[11px] motion-reduce:transition-none"
        style={{ color: "var(--app-warning)", minHeight: 44 }}
        aria-expanded={showRaw}
      >
        <span className="inline-flex items-center gap-1.5">
          <MinusCircle className="h-3.5 w-3.5" aria-hidden />
          {lines.length} poste{lines.length > 1 ? "s" : ""} non disponible{lines.length > 1 ? "s" : ""} dans cette source
        </span>
        {showRaw ? (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        )}
      </button>
      {showRaw ? (
        <ul className="mt-1.5 space-y-0.5">
          {lines.map((line) => (
            <li
              key={line.id}
              className="grid grid-cols-[1fr_auto] items-baseline gap-3 py-0.5 pl-1 text-[11px]"
              data-tft-line={line.id}
              data-tft-unavailable="true"
              title={line.tooltip ?? undefined}
            >
              <span className="truncate" style={{ color: "var(--app-text-tertiary)" }}>
                {line.label}
              </span>
              <span
                className="font-mono tabular-nums"
                style={{ color: "var(--app-text-tertiary)" }}
              >
                {formatAmount(line.value)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ─── Bloc contrôle d'équilibre (verdict final) ───────────────────────────

function ControlBlock({
  tft,
  openingLabel,
  closingLabel,
}: {
  tft: CashFlowStatement;
  openingLabel: string | null;
  closingLabel: string | null;
}) {
  const { control } = tft;
  const StatusIcon = STATUS_ICON[control.status];
  const statusColor = STATUS_COLOR[control.status];
  const ecartFlow = control.ecart === null
    ? "neutral"
    : control.ecart > 0
      ? "in"
      : control.ecart < 0
        ? "out"
        : "neutral";
  return (
    <section
      className="mt-5 rounded-2xl px-4 py-4 sm:px-5"
      style={{
        border: `1px solid ${statusColor}`,
        backgroundColor: `color-mix(in srgb, ${statusColor} 6%, transparent)`,
      }}
      data-tft-control
      data-tft-control-status={control.status}
    >
      <header className="mb-3 flex items-center gap-3">
        <span
          className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full"
          style={{
            color: statusColor,
            backgroundColor: `color-mix(in srgb, ${statusColor} 12%, transparent)`,
            border: `1px solid ${statusColor}`,
          }}
          aria-hidden
        >
          <StatusIcon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--app-text-primary)" }}>
            Contrôle d'équilibre
          </h3>
          <p className="mt-0.5 text-[10px] uppercase tracking-wider" style={{ color: statusColor }}>
            {STATUS_LABEL[control.status]}
          </p>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <BigNumberBox
          label="Somme des 3 rubriques"
          value={control.sumRubriques}
          color="var(--app-text-primary)"
        />
        <BigNumberBox
          label={
            openingLabel && closingLabel
              ? `Variation trésorerie (${openingLabel} → ${closingLabel})`
              : "Variation de trésorerie"
          }
          value={control.variationTresorerie}
          sub={
            tft.openingDispo !== null || tft.closingDispo !== null
              ? `${formatAmount(tft.openingDispo)} → ${formatAmount(tft.closingDispo)}`
              : null
          }
          color="var(--app-text-primary)"
        />
        <BigNumberBox
          label="Écart"
          value={control.ecart}
          color={control.ecart === null ? "var(--app-text-tertiary)" : statusColor}
          flowIndicator={ecartFlow}
        />
      </div>

      {control.status === "warning" ? (
        <p className="mt-3 rounded-md px-3 py-2 text-[11px] leading-relaxed" style={{
          color: "var(--app-warning)",
          backgroundColor: "color-mix(in srgb, var(--app-warning) 8%, transparent)",
        }}>
          L'écart est attendu : une ou plusieurs rubriques sont calculées
          partiellement (postes sources manquants). À reconcilier dès qu'une
          source plus détaillée (PDF Vision, liasse 2033-SD complète) est
          chargée.
        </p>
      ) : null}
      {control.status === "error" ? (
        <p className="mt-3 rounded-md px-3 py-2 text-[11px] leading-relaxed" style={{
          color: "var(--app-danger)",
          backgroundColor: "color-mix(in srgb, var(--app-danger) 8%, transparent)",
        }}>
          Écart non expliqué par des données manquantes — possible décalage
          d'imputation (cessions d'actifs, dividendes versés, intérêts payés)
          non pris en charge par cette version simplifiée du TFT.
        </p>
      ) : null}
    </section>
  );
}

function BigNumberBox({
  label,
  value,
  sub,
  color,
  flowIndicator,
}: {
  label: string;
  value: number | null;
  sub?: string | null;
  color: string;
  flowIndicator?: "in" | "out" | "neutral";
}) {
  const FlowIcon = flowIndicator ? FLOW_ICON[flowIndicator] : null;
  return (
    <div
      className="rounded-lg px-3 py-2.5"
      style={{
        backgroundColor: "var(--app-card-bg)",
        border: "1px solid var(--app-border)",
      }}
    >
      <p
        className="text-[10px] uppercase tracking-wider"
        style={{ color: "var(--app-text-tertiary)" }}
      >
        {label}
      </p>
      <p
        className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums"
        style={{ color, fontSize: "1rem", fontWeight: 600 }}
      >
        {FlowIcon ? (
          <FlowIcon className="h-3.5 w-3.5 self-center" aria-hidden style={{ flexShrink: 0 }} />
        ) : null}
        <span>{formatAmount(value)}</span>
      </p>
      {sub ? (
        <p className="mt-1 truncate font-mono text-[10px]" style={{ color: "var(--app-text-tertiary)" }}>
          {sub}
        </p>
      ) : null}
    </div>
  );
}

function NoOpeningBanner() {
  return (
    <p
      className="mb-4 flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
      style={{
        color: "var(--app-warning)",
        backgroundColor: "color-mix(in srgb, var(--app-warning) 8%, transparent)",
        border: "1px solid color-mix(in srgb, var(--app-warning) 35%, transparent)",
      }}
    >
      <CircleAlert className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden />
      <span>
        Aucune analyse de l'exercice précédent disponible : les variations
        de bilan (BFR, immobilisations, emprunts, capital) ne peuvent pas être
        calculées. Importez un exercice N-1 pour obtenir un TFT complet.
      </span>
    </p>
  );
}

// ─── Constantes visuelles ───────────────────────────────────────────────

const FLOW_ICON: Record<"in" | "out" | "neutral", typeof ArrowDownToLine> = {
  in: ArrowDownToLine, // cash entrant — pointe vers le bas (vers le compte)
  out: ArrowUpFromLine, // cash sortant — pointe vers le haut (depuis le compte)
  neutral: Equal,
};

const FLOW_COLOR: Record<"in" | "out" | "neutral", string> = {
  in: "var(--app-success)",
  out: "var(--app-danger)",
  neutral: "var(--app-text-tertiary)",
};

const FLOW_LABEL: Record<"in" | "out" | "neutral", string> = {
  in: "Génère du cash sur la période",
  out: "Consomme du cash sur la période",
  neutral: "Pas d'impact net sur la trésorerie",
};

const STATUS_ICON: Record<CashFlowStatement["control"]["status"], typeof CheckCircle2> = {
  ok: CheckCircle2,
  warning: CircleAlert,
  error: CircleAlert,
  na: MinusCircle,
};

const STATUS_COLOR: Record<CashFlowStatement["control"]["status"], string> = {
  ok: "var(--app-success)",
  warning: "var(--app-warning)",
  error: "var(--app-danger)",
  na: "var(--app-text-tertiary)",
};

const STATUS_LABEL: Record<CashFlowStatement["control"]["status"], string> = {
  ok: "Équilibré",
  warning: "Écart attendu",
  error: "Écart à expliquer",
  na: "Non calculable",
};
