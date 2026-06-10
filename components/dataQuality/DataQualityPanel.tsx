// File: components/dataQuality/DataQualityPanel.tsx
// Role: panneau "Contrôle qualité" — affiche le rapport produit par
// services/dataQuality/runQualityChecks. NON bloquant : informationnel.
//
// Présentation
// ------------
// - Badge global "Fiabilité X %" en évidence + statut (ok/warning/error).
// - REPLIABLE (REDESIGN_ETATS_FINANCIERS §1) :
//     * replié par défaut quand aucune anomalie bloquante (que des info /
//       skipped, ou fiabilité 100 %) — on affiche juste la barre compacte ;
//     * déplié par défaut si une anomalie error/warning existe — l'utilisateur
//       voit le problème sans cliquer ;
//     * choix utilisateur mémorisé en localStorage (clé namespacée), pattern
//       aligné sur lib/kpi/comparisonModeStore.
// - Liste des anomalies regroupées par sévérité (errors d'abord, puis
//   warnings, puis info, puis skipped — informatif des contrôles non
//   effectués faute de donnée).
// - Tokens DA `--app-*`, tabular-nums pour les chiffres, touch ≥ 44 px sur
//   les en-têtes cliquables, accessibilité (role="region" + aria-label +
//   aria-expanded sur le bouton de repli).
// - prefers-reduced-motion respecté (aucune transition critique).
"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  Info,
  MinusCircle,
} from "lucide-react";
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

const STORAGE_KEY = "vyzor.dataQualityPanel.collapsed.v1";

/** Repli par défaut : on n'embête pas l'utilisateur si rien de critique. */
function defaultCollapsed(report: QualityReport): boolean {
  if (report.counts.error > 0) return false;
  if (report.counts.warning > 0) return false;
  return true;
}

function readPersisted(): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    /* best-effort */
  }
  return null;
}

function writePersisted(value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? "true" : "false");
  } catch {
    /* best-effort */
  }
}

export function DataQualityPanel({
  report,
  title = "Contrôle qualité des données",
  className = "",
}: DataQualityPanelProps) {
  const overallColor = OVERALL_COLOR[report.overall];

  // Repli par défaut dépend du contenu ; on relit la pref user au mount
  // (pattern aligné sur ComparisonModeProvider — évite mismatch SSR/CSR).
  const [collapsed, setCollapsed] = useState<boolean>(() => defaultCollapsed(report));
  useEffect(() => {
    const persisted = readPersisted();
    if (persisted !== null) setCollapsed(persisted);
    // Quand le rapport change drastiquement (nouvelle analyse avec erreurs),
    // on respecte quand même la dernière préférence user — qui choisit a
    // toujours raison. Pas de reset auto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      writePersisted(next);
      return next;
    });
  }, []);

  const hasAnomalies = report.anomalies.length > 0;
  const headerId = "data-quality-panel-header";
  const bodyId = "data-quality-panel-body";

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
      <button
        id={headerId}
        type="button"
        onClick={toggle}
        aria-expanded={!collapsed}
        aria-controls={bodyId}
        className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left motion-reduce:transition-none sm:px-5"
        style={{
          borderBottom: collapsed ? "none" : "1px solid var(--app-border)",
          minHeight: 44,
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <OverallIcon overall={report.overall} />
          <div className="min-w-0">
            <h2
              className="text-sm font-semibold tracking-wide"
              style={{ color: "var(--app-text-primary)" }}
            >
              {title}
            </h2>
            {/* Quand replié : on affiche un résumé compact des compteurs.
                Quand déplié : on rappelle la nature des contrôles. */}
            {collapsed ? (
              <CollapsedSummary report={report} />
            ) : (
              <p
                className="mt-0.5 text-[10px] uppercase tracking-wider"
                style={{ color: "var(--app-text-tertiary)" }}
              >
                Contrôles déterministes — aucun ne bloque l'affichage du reporting
              </p>
            )}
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
          <span
            className="flex h-9 w-9 items-center justify-center rounded-full"
            style={{
              color: "var(--app-text-tertiary)",
              border: "1px solid var(--app-border)",
            }}
            aria-hidden
          >
            {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </span>
        </div>
      </button>

      {collapsed ? null : (
        <div id={bodyId} aria-labelledby={headerId}>
          {!hasAnomalies ? (
            <p
              className="px-4 py-4 text-sm sm:px-5"
              style={{ color: "var(--app-text-secondary)" }}
            >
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
      className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full"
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

/** Résumé compact affiché en état replié (sous le titre du panneau). */
function CollapsedSummary({ report }: { report: QualityReport }) {
  const { counts } = report;
  const parts: string[] = [];
  if (counts.error > 0) parts.push(`${counts.error} erreur${counts.error > 1 ? "s" : ""}`);
  if (counts.warning > 0) parts.push(`${counts.warning} avertissement${counts.warning > 1 ? "s" : ""}`);
  if (counts.info > 0) parts.push(`${counts.info} information${counts.info > 1 ? "s" : ""}`);
  if (counts.skipped > 0) parts.push(`${counts.skipped} non vérifié${counts.skipped > 1 ? "s" : ""}`);
  const summary = parts.length === 0 ? "Aucune anomalie détectée" : parts.join(" · ");
  return (
    <p
      className="mt-0.5 truncate text-[11px]"
      style={{ color: "var(--app-text-tertiary)" }}
    >
      {summary}
    </p>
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
