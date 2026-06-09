// File: components/dataQuality/DataQualityPanel.tsx
// Role: panneau "Contrôle qualité" — affiche le rapport produit par
// services/dataQuality/runQualityChecks. NON bloquant : informationnel.
//
// Présentation
// ------------
// - Badge global "Fiabilité X %" en évidence + statut (ok/warning/error).
// - Liste des anomalies regroupées par sévérité (errors d'abord, puis
//   warnings, puis info, puis skipped — informatif des contrôles non
//   effectués faute de donnée).
// - Tokens DA `--app-*`, tabular-nums pour les chiffres, touch ≥ 44 px sur
//   les en-têtes cliquables, accessibilité (role="region" + aria-label).
// - prefers-reduced-motion respecté (aucune transition critique).
//
// Le composant est SANS état interne — il consomme directement un
// QualityReport. La requête peut donc être lancée côté serveur ou en
// useMemo côté client selon le besoin.
"use client";

import { AlertCircle, AlertTriangle, CircleAlert, CircleCheck, Info, MinusCircle } from "lucide-react";
import type {
  QualityAnomaly,
  QualityReport,
  QualitySeverity,
} from "@/services/dataQuality/runQualityChecks";

type DataQualityPanelProps = {
  report: QualityReport;
  /** Titre custom (par défaut "Contrôle qualité des données"). */
  title?: string;
  className?: string;
};

export function DataQualityPanel({
  report,
  title = "Contrôle qualité des données",
  className = "",
}: DataQualityPanelProps) {
  const overallColor = OVERALL_COLOR[report.overall];

  return (
    <section
      role="region"
      aria-label={title}
      className={`rounded-2xl ${className}`}
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
        border: "1px solid var(--app-border)",
        backdropFilter: "blur(24px)",
      }}
    >
      <header
        className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5"
        style={{ borderColor: "var(--app-border)" }}
      >
        <div className="flex items-center gap-3">
          <OverallIcon overall={report.overall} />
          <div>
            <h2
              className="text-sm font-semibold tracking-wide"
              style={{ color: "var(--app-text-primary)" }}
            >
              {title}
            </h2>
            <p
              className="mt-0.5 text-[10px] uppercase tracking-wider"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              Contrôles déterministes — aucun ne bloque l'affichage du reporting
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums"
            style={{
              color: overallColor,
              border: `1px solid ${overallColor}`,
              backgroundColor: `color-mix(in srgb, ${overallColor} 8%, transparent)`,
              minHeight: 44,
              display: "inline-flex",
              alignItems: "center",
            }}
          >
            Fiabilité : {report.score} %
          </span>
        </div>
      </header>

      {report.anomalies.length === 0 ? (
        <p className="px-4 py-4 text-sm sm:px-5" style={{ color: "var(--app-text-secondary)" }}>
          Aucune anomalie détectée. Les données semblent cohérentes.
        </p>
      ) : (
        <div className="divide-y" style={{ borderColor: "var(--app-border)" }}>
          <CountsBar counts={report.counts} />
          <ul role="list" className="divide-y" style={{ borderColor: "var(--app-border)" }}>
            {report.anomalies.map((a) => (
              <li key={a.id}>
                <AnomalyRow anomaly={a} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ───────────────────────── pièces internes ────────────────────────────

const SEVERITY_LABEL: Record<QualitySeverity, string> = {
  error: "Erreur",
  warning: "Avertissement",
  info: "Information",
  skipped: "Non vérifié",
};

const OVERALL_COLOR: Record<QualityReport["overall"], string> = {
  ok: "var(--app-success)",
  warning: "var(--app-warning)",
  error: "var(--app-danger)",
};

function severityColor(s: QualitySeverity): string {
  switch (s) {
    case "error":
      return "var(--app-danger)";
    case "warning":
      return "var(--app-warning)";
    case "info":
      return "var(--app-text-secondary)";
    case "skipped":
      return "var(--app-text-tertiary)";
  }
}

function OverallIcon({ overall }: { overall: QualityReport["overall"] }) {
  const color = OVERALL_COLOR[overall];
  const Icon = overall === "error" ? AlertCircle : overall === "warning" ? AlertTriangle : CircleCheck;
  return (
    <span
      className="flex h-9 w-9 items-center justify-center rounded-full"
      style={{
        color,
        backgroundColor: `color-mix(in srgb, ${color} 10%, transparent)`,
        border: `1px solid ${color}`,
      }}
      aria-hidden
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

function CountsBar({ counts }: { counts: QualityReport["counts"] }) {
  const items: Array<{ severity: QualitySeverity; count: number }> = (
    [
      { severity: "error" as QualitySeverity, count: counts.error },
      { severity: "warning" as QualitySeverity, count: counts.warning },
      { severity: "info" as QualitySeverity, count: counts.info },
      { severity: "skipped" as QualitySeverity, count: counts.skipped },
    ]
  ).filter((i) => i.count > 0);
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2 px-4 py-3 sm:px-5">
      {items.map(({ severity, count }) => (
        <span
          key={severity}
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-mono tabular-nums"
          style={{
            color: severityColor(severity),
            backgroundColor: `color-mix(in srgb, ${severityColor(severity)} 10%, transparent)`,
            border: `1px solid color-mix(in srgb, ${severityColor(severity)} 35%, transparent)`,
          }}
        >
          {count} {SEVERITY_LABEL[severity].toLowerCase()}
          {count > 1 ? "s" : ""}
        </span>
      ))}
    </div>
  );
}

function AnomalyRow({ anomaly }: { anomaly: QualityAnomaly }) {
  const color = severityColor(anomaly.severity);
  const Icon = ICON_BY_SEVERITY[anomaly.severity];
  return (
    <div
      className="flex gap-3 px-4 py-3 sm:px-5"
      data-quality-anomaly={anomaly.severity}
      data-anomaly-id={anomaly.id}
    >
      <span className="mt-0.5 flex-shrink-0" style={{ color }} aria-hidden>
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p
          className="text-sm font-medium"
          style={{ color: "var(--app-text-primary)" }}
        >
          {anomaly.label}
        </p>
        <p
          className="mt-0.5 text-[11px] leading-relaxed"
          style={{ color: "var(--app-text-secondary)" }}
        >
          {anomaly.detail}
        </p>
        <p
          className="mt-1 text-[10px] uppercase tracking-wider"
          style={{ color }}
        >
          {SEVERITY_LABEL[anomaly.severity]}
        </p>
      </div>
    </div>
  );
}

const ICON_BY_SEVERITY: Record<QualitySeverity, typeof AlertCircle> = {
  error: AlertCircle,
  warning: AlertTriangle,
  info: Info,
  skipped: MinusCircle,
};

// Re-export pour faciliter l'import groupé côté pages.
export { CircleAlert };
