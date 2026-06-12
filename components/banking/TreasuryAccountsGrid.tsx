// File: components/banking/TreasuryAccountsGrid.tsx
// Grille riche pour l'onglet « Comptes » de la page Trésorerie :
//   - nom, banque, type, IBAN masqué, solde
//   - mini sparkline 30j (reconstituée depuis les transactions du compte)
//   - nombre de transactions ce mois vs M-1 (delta)
//   - clic → onAccountClick(id) (ex. ouvrir Transactions filtré sur ce compte)
"use client";

import { useMemo, useState } from "react";
import { Banknote, CalendarRange, CreditCard, Landmark, PiggyBank, Wallet, TrendingUp, TrendingDown, Minus, X } from "lucide-react";
import { AiSparkline } from "@/components/ai/AiSparkline";
import {
  buildAccountSparkline,
  countTransactionsForAccount,
  currentAndPreviousMonthKeys,
} from "@/lib/treasury/aggregations";
import type { BankAccount, BankAccountType, BankTransaction } from "@/types/banking";

function formatDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric" }).format(d);
}

const TYPE_META: Record<BankAccountType, { label: string; Icon: typeof Wallet }> = {
  checking: { label: "Compte courant", Icon: Banknote },
  savings: { label: "Épargne", Icon: PiggyBank },
  loan: { label: "Emprunt", Icon: Landmark },
  card: { label: "Carte", Icon: CreditCard },
  other: { label: "Autre", Icon: Wallet },
};

function fmt(v: number, currency: string): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(v);
}

function maskIban(iban: string | undefined): string | null {
  if (!iban) return null;
  const cleaned = iban.replace(/\s/g, "");
  if (cleaned.length < 8) return iban;
  return `${cleaned.slice(0, 4)} ···· ···· ${cleaned.slice(-4)}`;
}

export function TreasuryAccountsGrid({
  accounts,
  transactions,
  onAccountClick,
}: {
  accounts: ReadonlyArray<BankAccount>;
  transactions: ReadonlyArray<BankTransaction>;
  onAccountClick: (id: string) => void;
}) {
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");

  const filteredTransactions = useMemo(() => {
    if (!dateFrom && !dateTo) return transactions;
    return transactions.filter((tx) => {
      if (dateFrom && tx.date < dateFrom) return false;
      if (dateTo && tx.date > dateTo) return false;
      return true;
    });
  }, [transactions, dateFrom, dateTo]);

  const rangeActive = !!(dateFrom || dateTo);

  if (accounts.length === 0) {
    return (
      <article
        className="precision-card rounded-2xl p-5"
        style={{
          backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
          border: "1px solid var(--app-border)",
        }}
      >
        <p className="text-sm" style={{ color: "var(--app-text-secondary)" }}>
          Aucun compte synchronisé pour l'instant.
        </p>
      </article>
    );
  }

  const months = currentAndPreviousMonthKeys();

  return (
    <div className="space-y-3">
      <div
        className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2"
        style={{
          backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 70%)",
          border: "1px solid var(--app-border)",
        }}
      >
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
          <CalendarRange className="h-3.5 w-3.5" style={{ color: "var(--app-brand-gold-deep)" }} aria-hidden />
          Période
        </span>
        <label className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: "var(--app-text-secondary)" }}>
          Du
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Date de début pour le calcul des transactions par compte"
            className="rounded-md px-2 text-xs outline-none"
            style={{
              minHeight: 32,
              border: "1px solid var(--app-border-strong)",
              backgroundColor: "var(--app-surface-soft)",
              color: "var(--app-text-primary)",
              colorScheme: "dark",
            }}
          />
        </label>
        <label className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: "var(--app-text-secondary)" }}>
          Au
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Date de fin pour le calcul des transactions par compte"
            className="rounded-md px-2 text-xs outline-none"
            style={{
              minHeight: 32,
              border: "1px solid var(--app-border-strong)",
              backgroundColor: "var(--app-surface-soft)",
              color: "var(--app-text-primary)",
              colorScheme: "dark",
            }}
          />
        </label>
        {rangeActive ? (
          <button
            type="button"
            onClick={() => {
              setDateFrom("");
              setDateTo("");
            }}
            className="inline-flex items-center gap-1 rounded-md px-2 text-[11px] transition-colors"
            style={{
              minHeight: 28,
              color: "var(--app-text-secondary)",
              border: "1px solid var(--app-border-strong)",
            }}
          >
            <X className="h-3 w-3" /> Réinitialiser
          </button>
        ) : null}
      </div>

      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))" }}
      >
        {accounts.map((a) => {
          const txInRange = rangeActive
            ? filteredTransactions.filter((t) => t.accountId === a.id).length
            : countTransactionsForAccount(filteredTransactions, a.id, months.current);
          const txPrev = rangeActive
            ? null
            : countTransactionsForAccount(filteredTransactions, a.id, months.previous);
          return (
            <AccountCard
              key={a.id}
              account={a}
              spark={buildAccountSparkline(filteredTransactions, a.id, a.balance, 30)}
              txThisMonth={txInRange}
              txPrevMonth={txPrev}
              rangeActive={rangeActive}
              onClick={() => onAccountClick(a.id)}
            />
          );
        })}
      </div>
    </div>
  );
}

function AccountCard({
  account,
  spark,
  txThisMonth,
  txPrevMonth,
  rangeActive,
  onClick,
}: {
  account: BankAccount;
  spark: number[];
  txThisMonth: number;
  txPrevMonth: number | null;
  rangeActive: boolean;
  onClick: () => void;
}) {
  const meta = TYPE_META[account.type];
  const Icon = meta.Icon;
  const isNegative = account.balance < 0;
  const balanceColor = isNegative ? "var(--app-danger)" : "var(--app-text-primary)";
  const iban = maskIban(account.iban);
  const refreshedAt = formatDate(account.lastRefreshedAt);

  const delta = txPrevMonth === null ? 0 : txThisMonth - txPrevMonth;
  const DeltaIcon = delta > 0 ? TrendingUp : delta < 0 ? TrendingDown : Minus;
  const deltaColor =
    delta > 0 ? "var(--app-success)" : delta < 0 ? "var(--app-danger)" : "var(--app-text-tertiary)";
  const deltaLabel = rangeActive
    ? "sur la période"
    : delta === 0
      ? "stable vs M-1"
      : `${delta > 0 ? "+" : ""}${delta} vs M-1`;

  return (
    <button
      type="button"
      onClick={onClick}
      className="precision-card group flex flex-col gap-3 rounded-2xl p-4 text-left transition-colors"
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
        border: "1px solid var(--app-border)",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = "rgb(var(--app-brand-gold-deep-rgb) / 40%)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = "var(--app-border)";
      }}
      aria-label={`Voir les transactions de ${account.name}, solde ${fmt(account.balance, account.currency)}`}
    >
      <header className="flex items-start gap-2.5">
        <span
          aria-hidden
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg"
          style={{
            backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
            border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 28%)",
            color: "var(--app-brand-gold-deep)",
          }}
        >
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-sm font-semibold"
            style={{ color: "var(--app-text-primary)" }}
            title={account.name}
          >
            {account.name}
          </p>
          <p className="truncate text-[11px]" style={{ color: "var(--app-text-tertiary)" }}>
            {account.providerName} · {meta.label}
          </p>
        </div>
      </header>

      <p
        className="font-mono text-2xl font-bold leading-none tracking-tight tabular-nums"
        style={{ color: balanceColor }}
      >
        {fmt(account.balance, account.currency)}
      </p>

      <div style={{ height: 36, marginInline: -4 }}>
        <AiSparkline points={spark} height={36} width={252} />
      </div>

      <footer className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
            style={{
              color: deltaColor,
              backgroundColor: "var(--app-surface-soft)",
              border: "1px solid var(--app-border)",
            }}
          >
            <DeltaIcon className="h-3 w-3" aria-hidden />
            {txThisMonth} tx · {deltaLabel}
          </span>
          {iban ? (
            <span
              className="font-mono text-[10px] tabular-nums"
              style={{ color: "var(--app-text-tertiary)" }}
              title={account.iban}
            >
              {iban}
            </span>
          ) : null}
        </div>
        {refreshedAt ? (
          <span
            className="text-[10px]"
            style={{ color: "var(--app-text-tertiary)" }}
            title={`Dernière mise à jour : ${account.lastRefreshedAt}`}
          >
            Données au {refreshedAt}
          </span>
        ) : null}
      </footer>
    </button>
  );
}
