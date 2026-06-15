// File: components/documents/BudgetCardGrid.tsx
// Affiche les budgets prévisionnels importés pour l'entreprise active dans
// la page Documents. Visuellement distinct des analyses comptables :
//   - icône Target (différent du FileText des analyses),
//   - badge "Budget" en accent or,
//   - sous-titre "Budget prévisionnel — Exercice 20XX".
// Actions : "Voir / Modifier" (→ /budget/import) et "Supprimer".
"use client";

import { Target, Trash2, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import type { BudgetRecord } from "@/types/budget";

type Props = {
  budgets: BudgetRecord[];
  onDelete: (fiscalYear: number) => void;
};

export function BudgetCardGrid({ budgets, onDelete }: Props) {
  const router = useRouter();

  if (budgets.length === 0) return null;

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {budgets.map((b) => (
        <article
          key={b.id}
          className="precision-card rounded-2xl p-4"
          style={{
            backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
            border: "1px solid var(--app-border)",
          }}
        >
          <header className="flex items-start gap-3">
            <span
              aria-hidden
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                color: "var(--app-brand-gold-deep)",
              }}
            >
              <Target className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span
                  className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                  style={{
                    backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                    color: "var(--app-brand-gold-deep)",
                    border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                  }}
                >
                  Budget
                </span>
                <span
                  className="text-xs"
                  style={{ color: "var(--app-text-tertiary)" }}
                >
                  Exercice {b.fiscalYear}
                </span>
              </div>
              <h3
                className="mt-1 truncate text-sm font-semibold"
                style={{ color: "var(--app-text-primary)" }}
                title={b.sourceFileName || `Budget ${b.fiscalYear}`}
              >
                {b.sourceFileName || `Budget ${b.fiscalYear}`}
              </h3>
              <p
                className="mt-0.5 text-[11px]"
                style={{ color: "var(--app-text-tertiary)" }}
              >
                Importé le{" "}
                {new Date(b.uploadedAt).toLocaleDateString("fr-FR", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </p>
            </div>
          </header>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                router.push(`/budget/import?year=${encodeURIComponent(b.fiscalYear)}`)
              }
              className="inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors"
              style={{
                minHeight: 36,
                border: "1px solid var(--app-border-strong)",
                backgroundColor: "var(--app-surface-soft)",
                color: "var(--app-text-primary)",
              }}
              aria-label={`Voir ou modifier le budget ${b.fiscalYear}`}
            >
              <Pencil className="h-3.5 w-3.5" />
              Voir / Modifier
            </button>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    `Supprimer le budget de l'exercice ${b.fiscalYear} ? Cette action est irréversible.`,
                  )
                ) {
                  onDelete(b.fiscalYear);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors"
              style={{
                minHeight: 36,
                border: "1px solid rgb(var(--app-danger-rgb, 239 68 68) / 35%)",
                backgroundColor: "transparent",
                color: "var(--app-danger)",
              }}
              aria-label={`Supprimer le budget ${b.fiscalYear}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Supprimer
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
