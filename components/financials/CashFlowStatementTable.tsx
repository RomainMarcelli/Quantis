// File: components/financials/CashFlowStatementTable.tsx
// Role: rend le Tableau de Flux de Trésorerie (TFT — méthode indirecte) sous
// forme de tableau comptable lisible. 3 rubriques + contrôle d'équilibre en
// pied. Aligné DA Vyzor : tokens --app-*, font-mono tabular-nums pour les
// montants, négatifs en parenthèses (convention comptable française).
//
// Source : `lib/financials/buildCashFlowStatement`. Affichage strictement
// informationnel — aucun input utilisateur, juste de la lecture.
"use client";

import { ArrowDownCircle, ArrowUpCircle, CheckCircle2, CircleAlert, MinusCircle } from "lucide-react";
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
        className="mb-3 flex flex-wrap items-baseline justify-between gap-3 border-b pb-3"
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

      {tft.missingOpening ? (
        <NoOpeningBanner />
      ) : null}

      <TfTSectionBlock section={tft.operating} />
      <TfTSectionBlock section={tft.investing} />
      <TfTSectionBlock section={tft.financing} />

      <ControlBlock
        tft={tft}
        openingLabel={openingLabel ?? null}
        closingLabel={closingLabel ?? null}
      />

      <footer
        className="mt-3 border-t pt-2 text-[10px] leading-relaxed"
        style={{ borderColor: "var(--app-border)", color: "var(--app-text-tertiary)" }}
      >
        Les lignes affichant « — » signalent un poste source non isolable dans
        la source (typique : dotations sur un fichier Excel agrégé). Aucune
        valeur n'est inventée ; la fiabilité du contrôle dépend de la
        complétude du bilan.
      </footer>
    </article>
  );
}

// ─── Blocks ─────────────────────────────────────────────────────────────

function TfTSectionBlock({ section }: { section: CashFlowSection }) {
  const Icon = SECTION_ICON[section.id];
  return (
    <section className="mt-4 first:mt-0" data-tft-section={section.id}>
      <div className="mb-1 flex items-center gap-2">
        <span style={{ color: "var(--app-brand-gold-deep)" }} aria-hidden>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--app-text-primary)" }}>
          {section.title}
        </h3>
      </div>
      <div className="space-y-0.5 pl-1">
        {section.lines.map((line) => (
          <CashFlowLineRow key={line.id} line={line} />
        ))}
      </div>
      <div
        className="mt-1.5 flex items-baseline justify-between border-t pt-1.5 text-xs font-semibold"
        style={{ borderColor: "var(--app-border)", color: "var(--app-text-primary)" }}
      >
        <span>Sous-total {section.title.toLowerCase()}</span>
        <span
          className="font-mono tabular-nums"
          data-tft-subtotal={section.id}
          style={{
            color:
              section.subtotal === null
                ? "var(--app-text-tertiary)"
                : section.subtotal < 0
                  ? "var(--app-danger)"
                  : "var(--app-brand-gold-deep)",
          }}
        >
          {formatAmount(section.subtotal)}
        </span>
      </div>
      {section.partial ? (
        <p className="mt-1 text-[10px] italic" style={{ color: "var(--app-warning)" }}>
          Sous-total partiel : au moins un poste source manque dans cette source.
        </p>
      ) : null}
    </section>
  );
}

function CashFlowLineRow({ line }: { line: CashFlowLine }) {
  const negative = typeof line.value === "number" && line.value < 0;
  return (
    <div
      className="grid grid-cols-[1fr_auto] items-baseline gap-3 py-1 text-xs"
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
  return (
    <section
      className="mt-5 rounded-xl border px-4 py-3"
      style={{ borderColor: "var(--app-border)", backgroundColor: "var(--app-surface-soft)" }}
      data-tft-control
      data-tft-control-status={control.status}
    >
      <div className="mb-2 flex items-center gap-2">
        <span style={{ color: statusColor }} aria-hidden>
          <StatusIcon className="h-4 w-4" />
        </span>
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--app-text-primary)" }}>
          Contrôle d'équilibre
        </h3>
        <span className="ml-auto text-[10px] uppercase tracking-wider" style={{ color: statusColor }}>
          {STATUS_LABEL[control.status]}
        </span>
      </div>
      <ControlRow
        label="Somme des 3 rubriques"
        value={control.sumRubriques}
        emphasis={false}
      />
      <ControlRow
        label={
          openingLabel && closingLabel
            ? `Variation de trésorerie (${openingLabel} → ${closingLabel})`
            : "Variation de trésorerie"
        }
        value={control.variationTresorerie}
        sub={
          tft.openingDispo !== null || tft.closingDispo !== null
            ? `Disponibilités : ${formatAmount(tft.openingDispo)} → ${formatAmount(tft.closingDispo)}`
            : null
        }
        emphasis={false}
      />
      <div className="mt-1.5 border-t pt-1.5" style={{ borderColor: "var(--app-border)" }}>
        <ControlRow label="Écart" value={control.ecart} emphasis />
      </div>
      {control.status === "warning" ? (
        <p className="mt-2 text-[10px] leading-relaxed" style={{ color: "var(--app-warning)" }}>
          L'écart est attendu : une ou plusieurs rubriques sont calculées
          partiellement (postes sources manquants). À reconcilier dès qu'une
          source plus détaillée (PDF Vision, liasse 2033-SD complète) est
          chargée.
        </p>
      ) : null}
      {control.status === "error" ? (
        <p className="mt-2 text-[10px] leading-relaxed" style={{ color: "var(--app-danger)" }}>
          Écart non expliqué par des données manquantes — possible décalage
          d'imputation (cessions d'actifs, dividendes versés, intérêts payés)
          non pris en charge par cette version simplifiée du TFT.
        </p>
      ) : null}
    </section>
  );
}

function ControlRow({
  label,
  value,
  sub,
  emphasis,
}: {
  label: string;
  value: number | null;
  sub?: string | null;
  emphasis: boolean;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-3 py-0.5">
      <div>
        <p
          className={`text-[11px] ${emphasis ? "font-semibold" : ""}`}
          style={{ color: emphasis ? "var(--app-text-primary)" : "var(--app-text-secondary)" }}
        >
          {label}
        </p>
        {sub ? (
          <p className="text-[10px]" style={{ color: "var(--app-text-tertiary)" }}>
            {sub}
          </p>
        ) : null}
      </div>
      <span
        className={`flex-shrink-0 font-mono tabular-nums ${emphasis ? "text-sm" : "text-xs"}`}
        style={{
          color:
            value === null
              ? "var(--app-text-tertiary)"
              : value < 0
                ? "var(--app-danger)"
                : emphasis
                  ? "var(--app-brand-gold-deep)"
                  : "var(--app-text-primary)",
        }}
      >
        {formatAmount(value)}
      </span>
    </div>
  );
}

function NoOpeningBanner() {
  return (
    <p
      className="mb-3 rounded-lg px-3 py-2 text-[11px]"
      style={{
        color: "var(--app-text-secondary)",
        backgroundColor: "color-mix(in srgb, var(--app-warning) 8%, transparent)",
        border: "1px solid color-mix(in srgb, var(--app-warning) 35%, transparent)",
      }}
    >
      Aucune analyse de l'exercice précédent n'est disponible : les variations
      de bilan (BFR, immobilisations, emprunts, capital) ne peuvent pas être
      calculées. Importez un exercice N-1 pour obtenir un TFT complet.
    </p>
  );
}

// ─── Constantes visuelles ───────────────────────────────────────────────

const SECTION_ICON: Record<CashFlowSection["id"], typeof ArrowDownCircle> = {
  operating: ArrowUpCircle,
  investing: ArrowDownCircle,
  financing: ArrowUpCircle,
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
