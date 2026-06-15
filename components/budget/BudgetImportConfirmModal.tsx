// File: components/budget/BudgetImportConfirmModal.tsx
// Modale BLOQUANTE affichée quand le nom du fichier importé ne semble pas
// correspondre à l'entreprise active ni à ses documents — friction
// volontaire pour éviter d'importer un budget sur la MAUVAISE entreprise.
//
// DA Vyzor : tokens --app-*, lucide-react, touch >= 44px, accent or sur
// le CTA destructif. Pattern portail (z-fixed) + Escape + clic backdrop.
"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";

type Props = {
  open: boolean;
  fileName: string;
  companyName: string;
  fiscalYear: number;
  onConfirm: () => void;
  onCancel: () => void;
};

export function BudgetImportConfirmModal({
  open,
  fileName,
  companyName,
  fiscalYear,
  onConfirm,
  onCancel,
}: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="budget-confirm-title"
      aria-describedby="budget-confirm-desc"
      className="fixed inset-0 z-[9999] flex items-center justify-center px-4"
      style={{ backgroundColor: "var(--app-overlay)" }}
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl p-5 shadow-xl"
        style={{
          backgroundColor: "var(--app-card-bg)",
          border: "1px solid var(--app-border-strong)",
        }}
      >
        <header className="flex items-start gap-3">
          <span
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: "color-mix(in srgb, var(--app-warning) 12%, transparent)",
              border: "1px solid color-mix(in srgb, var(--app-warning) 40%, transparent)",
              color: "var(--app-warning)",
            }}
          >
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="budget-confirm-title"
              className="text-sm font-semibold"
              style={{ color: "var(--app-text-primary)" }}
            >
              Le fichier ne semble pas correspondre à l'entreprise
            </h2>
            <p
              id="budget-confirm-desc"
              className="mt-2 text-xs leading-relaxed"
              style={{ color: "var(--app-text-secondary)" }}
            >
              Le fichier <strong>« {fileName} »</strong> ne semble pas
              correspondre à l'entreprise active{" "}
              <strong>« {companyName || "(sans nom)"} »</strong> ni à ses
              documents déjà importés.
              <br />
              <br />
              Importer quand même comme budget de l'exercice{" "}
              <strong>{fiscalYear}</strong> pour{" "}
              <strong>« {companyName || "cette entreprise"} »</strong>&nbsp;?
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Fermer"
            className="rounded-md p-1 transition-colors"
            style={{ color: "var(--app-text-tertiary)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <footer className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center rounded-lg px-3 text-xs font-semibold transition-colors"
            style={{
              minHeight: 44,
              minWidth: 88,
              border: "1px solid var(--app-border-strong)",
              backgroundColor: "var(--app-surface-soft)",
              color: "var(--app-text-primary)",
            }}
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center justify-center rounded-lg px-3 text-xs font-semibold transition-colors"
            style={{
              minHeight: 44,
              minWidth: 140,
              backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 18%)",
              border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 55%)",
              color: "var(--app-brand-gold-deep)",
            }}
          >
            Importer quand même
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
