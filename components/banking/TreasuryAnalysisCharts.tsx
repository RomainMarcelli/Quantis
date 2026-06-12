// File: components/banking/TreasuryAnalysisCharts.tsx
// 4 graphes Recharts + sélecteur de fenêtre compact (7j / 30j / 6m / 12m / 24m).
// Note : l'évolution du solde reste en mensuel (balanceHistory mensuel only).
"use client";

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BankingSummary } from "@/types/banking";
import {
  buildBalanceTimeline,
  buildCategoryStackedSeries,
  buildExpenseSeries,
  buildInOutSeries,
  formatBucketLabel,
  type WindowSpec,
} from "@/lib/treasury/aggregations";

const WINDOWS: Array<{ id: string; label: string; spec: WindowSpec }> = [
  { id: "7j", label: "7 j", spec: { unit: "day", count: 7 } },
  { id: "30j", label: "30 j", spec: { unit: "day", count: 30 } },
  { id: "6m", label: "6 m", spec: { unit: "month", count: 6 } },
  { id: "12m", label: "12 m", spec: { unit: "month", count: 12 } },
  { id: "24m", label: "24 m", spec: { unit: "month", count: 24 } },
];

const C_GOLD = "var(--app-brand-gold-deep)";
const C_SUCCESS = "var(--app-success)";
const C_DANGER = "var(--app-danger)";
const C_TEXT_SOFT = "var(--app-text-secondary)";
const CATEGORY_PALETTE = [
  "var(--app-brand-gold-deep)",
  "var(--app-success)",
  "var(--app-warning)",
  "var(--app-danger)",
  "#7C9AED",
  "#B788F4",
  "#9CA3AF",
];

function fmtMoney(v: number): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(v);
}

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: "var(--app-card-bg)",
  border: "1px solid var(--app-border-strong)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--app-text-primary)",
};

function CardShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <article
      className="precision-card rounded-2xl p-5"
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
        border: "1px solid var(--app-border)",
      }}
    >
      <header className="mb-3">
        <h3 className="text-sm font-semibold" style={{ color: "var(--app-text-primary)" }}>
          {title}
        </h3>
        {subtitle ? (
          <p className="mt-0.5 text-xs" style={{ color: C_TEXT_SOFT }}>
            {subtitle}
          </p>
        ) : null}
      </header>
      <div style={{ width: "100%", height: 240 }}>{children}</div>
    </article>
  );
}

function CompactWindowPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Fenêtre temporelle"
      className="inline-flex rounded-lg p-0.5"
      style={{
        backgroundColor: "var(--app-surface-soft)",
        border: "1px solid var(--app-border)",
      }}
    >
      {WINDOWS.map((w) => {
        const active = w.id === value;
        return (
          <button
            key={w.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(w.id)}
            className="rounded-md px-2 text-[11px] font-semibold transition-colors"
            style={{
              minHeight: 28,
              minWidth: 36,
              backgroundColor: active
                ? "rgb(var(--app-brand-gold-deep-rgb) / 12%)"
                : "transparent",
              border: active
                ? "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)"
                : "1px solid transparent",
              color: active ? C_GOLD : C_TEXT_SOFT,
            }}
          >
            {w.label}
          </button>
        );
      })}
    </div>
  );
}

export function TreasuryAnalysisCharts({ summary }: { summary: BankingSummary }) {
  const [windowId, setWindowId] = useState("12m");
  const spec = WINDOWS.find((w) => w.id === windowId)!.spec;

  // Pour les vues MENSUELLES, on alimente les graphes depuis `monthlyFlows`
  // (pré-agrégés par Bridge, non bornés aux 90j). Pour les vues JOURNALIÈRES
  // on reste sur `recentTransactions` — c'est la seule granularité disponible.
  const expenses = useMemo(
    () => buildExpenseSeries(summary.recentTransactions, spec, summary.monthlyFlows),
    [summary.recentTransactions, summary.monthlyFlows, spec],
  );
  const inOut = useMemo(
    () => buildInOutSeries(summary.recentTransactions, spec, summary.monthlyFlows),
    [summary.recentTransactions, summary.monthlyFlows, spec],
  );
  const dailyEmpty = spec.unit === "day" && summary.recentTransactions.length === 0;
  const categoryStacked = useMemo(
    () =>
      buildCategoryStackedSeries(
        summary.recentTransactions,
        summary.topExpenseCategories,
        spec,
        5,
      ),
    [summary.recentTransactions, summary.topExpenseCategories, spec],
  );
  const balanceTimeline = useMemo(
    () => buildBalanceTimeline(summary.balanceHistory),
    [summary.balanceHistory],
  );

  const fmtX = (b: string) => formatBucketLabel(String(b), spec.unit);

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs" style={{ color: C_TEXT_SOFT }}>
          Vues mensuelles : alimentées par les flux pré-agrégés Bridge (12
          mois). Vues 7j/30j : nécessitent des transactions récentes (≤ 90 j).
        </p>
        <CompactWindowPicker value={windowId} onChange={setWindowId} />
      </header>

      {dailyEmpty ? (
        <div
          className="rounded-lg px-3 py-2 text-xs"
          style={{
            backgroundColor: "color-mix(in srgb, var(--app-warning) 8%, transparent)",
            border: "1px solid color-mix(in srgb, var(--app-warning) 35%, transparent)",
            color: "var(--app-warning)",
          }}
        >
          Pas de transactions sur les 90 derniers jours pour cette entreprise.
          Bascule sur une vue mensuelle (6/12/24 m) — les flux pré-agrégés
          restent disponibles.
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CardShell title="Dépenses totales" subtitle="Sorties de cash agrégées par bucket">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={expenses} margin={{ top: 5, right: 10, bottom: 0, left: -10 }}>
              <CartesianGrid stroke="var(--app-border)" strokeDasharray="3 3" />
              <XAxis dataKey="bucket" tickFormatter={fmtX} tick={{ fontSize: 11, fill: C_TEXT_SOFT }} stroke={C_TEXT_SOFT} />
              <YAxis tickFormatter={(v) => fmtMoney(Number(v))} tick={{ fontSize: 11, fill: C_TEXT_SOFT }} stroke={C_TEXT_SOFT} width={80} />
              <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(l) => fmtX(String(l))} formatter={(v) => [fmtMoney(Number(v)), "Dépenses"]} />
              <Line type="monotone" dataKey="value" stroke={C_DANGER} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
            </LineChart>
          </ResponsiveContainer>
        </CardShell>

        <CardShell title="Entrées vs sorties" subtitle="Net = entrées − sorties par bucket">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={inOut} margin={{ top: 5, right: 10, bottom: 0, left: -10 }}>
              <CartesianGrid stroke="var(--app-border)" strokeDasharray="3 3" />
              <XAxis dataKey="bucket" tickFormatter={fmtX} tick={{ fontSize: 11, fill: C_TEXT_SOFT }} stroke={C_TEXT_SOFT} />
              <YAxis tickFormatter={(v) => fmtMoney(Number(v))} tick={{ fontSize: 11, fill: C_TEXT_SOFT }} stroke={C_TEXT_SOFT} width={80} />
              <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(l) => fmtX(String(l))} formatter={(v, name) => [fmtMoney(Number(v)), String(name)]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="inflow" name="Entrées" stroke={C_SUCCESS} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="outflow" name="Sorties" stroke={C_DANGER} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="net" name="Net" stroke={C_GOLD} strokeWidth={2} strokeDasharray="4 4" dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </CardShell>

        <CardShell title="Dépenses par catégorie" subtitle="Top 5 + autres, aires empilées">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={categoryStacked.series} margin={{ top: 5, right: 10, bottom: 0, left: -10 }}>
              <CartesianGrid stroke="var(--app-border)" strokeDasharray="3 3" />
              <XAxis dataKey="bucket" tickFormatter={fmtX} tick={{ fontSize: 11, fill: C_TEXT_SOFT }} stroke={C_TEXT_SOFT} />
              <YAxis tickFormatter={(v) => fmtMoney(Number(v))} tick={{ fontSize: 11, fill: C_TEXT_SOFT }} stroke={C_TEXT_SOFT} width={80} />
              <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(l) => fmtX(String(l))} formatter={(v, name) => [fmtMoney(Number(v)), String(name)]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {categoryStacked.categories.map((cat, i) => (
                <Area key={cat} type="monotone" dataKey={cat} name={cat} stackId="1" stroke={CATEGORY_PALETTE[i % CATEGORY_PALETTE.length]} fill={CATEGORY_PALETTE[i % CATEGORY_PALETTE.length]} fillOpacity={0.35} />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </CardShell>

        <CardShell title="Évolution du solde" subtitle="Toujours mensuel (reconstitution Bridge)">
          {balanceTimeline.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={balanceTimeline} margin={{ top: 5, right: 10, bottom: 0, left: -10 }}>
                <CartesianGrid stroke="var(--app-border)" strokeDasharray="3 3" />
                <XAxis dataKey="bucket" tickFormatter={(b) => formatBucketLabel(String(b), "month")} tick={{ fontSize: 11, fill: C_TEXT_SOFT }} stroke={C_TEXT_SOFT} />
                <YAxis tickFormatter={(v) => fmtMoney(Number(v))} tick={{ fontSize: 11, fill: C_TEXT_SOFT }} stroke={C_TEXT_SOFT} width={80} />
                <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(l) => formatBucketLabel(String(l), "month")} formatter={(v) => [fmtMoney(Number(v)), "Solde"]} />
                <Line type="monotone" dataKey="balance" stroke={C_GOLD} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs" style={{ color: C_TEXT_SOFT }}>
              Pas d'historique de solde reconstruit pour cette période.
            </div>
          )}
        </CardShell>
      </div>
    </section>
  );
}
