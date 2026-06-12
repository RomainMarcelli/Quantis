// File: components/banking/TreasuryFiltersBar.tsx
// Barre de filtres ÉPURÉE pour l'onglet Transactions. Tous les menus
// déroulants sont rendus via portail (anti-clipping .precision-card) avec
// position calculée depuis le trigger + recalc sur scroll/resize, fond
// opaque, fermeture clic-extérieur + Escape.
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  Filter as FilterIcon,
  Save,
  Trash2,
  X,
} from "lucide-react";
import type { BankAccount, CategoryAggregate } from "@/types/banking";
import {
  EMPTY_FILTER,
  isEmptyFilter,
  loadPresets,
  savePresets,
  type TreasuryFilter,
  type TreasuryPreset,
} from "@/lib/treasury/filterPresets";

type Props = {
  accounts: ReadonlyArray<BankAccount>;
  categories: ReadonlyArray<CategoryAggregate>;
  companyId: string | null;
  value: TreasuryFilter;
  onChange: (next: TreasuryFilter) => void;
};

// ────────────────── helpers de positionnement portail ──────────────────

function useAnchorRect(open: boolean): {
  ref: React.RefObject<HTMLButtonElement | null>;
  rect: DOMRect | null;
} {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!open) {
      setRect(null);
      return;
    }
    const update = () => {
      const r = ref.current?.getBoundingClientRect();
      if (r) setRect(r);
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open]);

  return { ref, rect };
}

function PortalMenu({
  anchor,
  open,
  onClose,
  children,
  width,
}: {
  anchor: DOMRect | null;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !anchor || typeof document === "undefined") return null;

  const menuWidth = Math.max(width ?? anchor.width, 220);
  const left = Math.min(anchor.left, window.innerWidth - menuWidth - 8);
  const top = anchor.bottom + 6;

  return createPortal(
    <>
      <div
        aria-hidden
        onClick={onClose}
        style={{ position: "fixed", inset: 0, zIndex: 9998, background: "transparent" }}
      />
      <div
        role="menu"
        style={{
          position: "fixed",
          top,
          left,
          width: menuWidth,
          zIndex: 9999,
          backgroundColor: "var(--app-card-bg)",
          border: "1px solid var(--app-border-strong)",
          borderRadius: 12,
          boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
          overflow: "hidden",
        }}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}

// ────────────────── champs primitifs ──────────────────

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="mb-1 block text-[11px] font-medium uppercase tracking-wider"
      style={{ color: "var(--app-text-tertiary)" }}
    >
      {children}
    </span>
  );
}

function MultiSelectField<T extends string | number>({
  label,
  options,
  selected,
  onChange,
  emptyLabel,
}: {
  label: string;
  options: Array<{ value: T; label: string }>;
  selected: T[];
  onChange: (next: T[]) => void;
  emptyLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const { ref, rect } = useAnchorRect(open);

  const summary =
    selected.length === 0
      ? emptyLabel
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? `${selected[0]}`)
        : `${selected.length} sélectionnés`;

  function toggle(v: T) {
    const set = new Set(selected as Array<T>);
    if (set.has(v)) set.delete(v);
    else set.add(v);
    onChange([...set]);
  }

  return (
    <div className="flex flex-col">
      <FieldLabel>{label}</FieldLabel>
      <button
        ref={ref}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex w-full items-center justify-between gap-2 rounded-lg px-3 text-xs transition-colors"
        style={{
          minHeight: 40,
          border: "1px solid var(--app-border-strong)",
          backgroundColor: "var(--app-surface-soft)",
          color: selected.length === 0 ? "var(--app-text-secondary)" : "var(--app-text-primary)",
        }}
      >
        <span className="truncate">{summary}</span>
        <ChevronDown
          className="h-3.5 w-3.5 flex-shrink-0 transition-transform"
          style={{
            color: "var(--app-text-tertiary)",
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
          }}
        />
      </button>
      <PortalMenu anchor={rect} open={open} onClose={() => setOpen(false)}>
        {selected.length > 0 ? (
          <div
            className="flex items-center justify-between px-2 py-1.5"
            style={{ borderBottom: "1px solid var(--app-border)" }}
          >
            <span className="text-[10px]" style={{ color: "var(--app-text-tertiary)" }}>
              {selected.length} sélectionné{selected.length > 1 ? "s" : ""}
            </span>
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[10px] font-semibold"
              style={{ color: "var(--app-brand-gold-deep)" }}
            >
              Tout désélectionner
            </button>
          </div>
        ) : null}
        <ul role="listbox" className="max-h-64 overflow-y-auto py-1">
          {options.length === 0 ? (
            <li
              className="px-3 py-2 text-[11px]"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              Aucune option disponible
            </li>
          ) : (
            options.map((o) => {
              const checked = (selected as Array<T>).includes(o.value);
              return (
                <li key={String(o.value)}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={checked}
                    onClick={() => toggle(o.value)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors"
                    style={{
                      backgroundColor: checked
                        ? "rgb(var(--app-brand-gold-deep-rgb) / 10%)"
                        : "transparent",
                      color: "var(--app-text-primary)",
                    }}
                    onMouseEnter={(e) => {
                      if (!checked)
                        e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
                    }}
                    onMouseLeave={(e) => {
                      if (!checked) e.currentTarget.style.backgroundColor = "transparent";
                    }}
                  >
                    <span className="truncate">{o.label}</span>
                    {checked ? (
                      <span
                        className="text-[10px] font-bold"
                        style={{ color: "var(--app-brand-gold-deep)" }}
                      >
                        ✓
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </PortalMenu>
    </div>
  );
}

function DirectionField({
  value,
  onChange,
}: {
  value: TreasuryFilter["direction"];
  onChange: (v: TreasuryFilter["direction"]) => void;
}) {
  const opts: Array<{ id: TreasuryFilter["direction"]; label: string; Icon: typeof ArrowDownLeft | null }> = [
    { id: "all", label: "Tous", Icon: null },
    { id: "in", label: "Entrées", Icon: ArrowDownLeft },
    { id: "out", label: "Sorties", Icon: ArrowUpRight },
  ];
  return (
    <div className="flex flex-col">
      <FieldLabel>Sens</FieldLabel>
      <div
        role="radiogroup"
        aria-label="Sens du flux"
        className="inline-flex rounded-lg p-0.5"
        style={{
          minHeight: 40,
          backgroundColor: "var(--app-surface-soft)",
          border: "1px solid var(--app-border)",
        }}
      >
        {opts.map((o) => {
          const active = value === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(o.id)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors"
              style={{
                minHeight: 32,
                backgroundColor: active
                  ? "rgb(var(--app-brand-gold-deep-rgb) / 12%)"
                  : "transparent",
                border: active
                  ? "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)"
                  : "1px solid transparent",
                color: active
                  ? "var(--app-brand-gold-deep)"
                  : "var(--app-text-secondary)",
              }}
            >
              {o.Icon ? <o.Icon className="h-3 w-3" aria-hidden /> : null}
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  return (
    <div className="flex flex-col">
      <FieldLabel>{label}</FieldLabel>
      <input
        type="date"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
        className="w-full rounded-lg px-3 text-xs outline-none"
        style={{
          minHeight: 40,
          border: "1px solid var(--app-border-strong)",
          backgroundColor: "var(--app-surface-soft)",
          color: value ? "var(--app-text-primary)" : "var(--app-text-secondary)",
          colorScheme: "dark",
        }}
      />
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: "text" | "number";
}) {
  return (
    <div className="flex flex-col">
      <FieldLabel>{label}</FieldLabel>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg px-3 text-xs outline-none"
        style={{
          minHeight: 40,
          border: "1px solid var(--app-border-strong)",
          backgroundColor: "var(--app-surface-soft)",
          color: "var(--app-text-primary)",
        }}
      />
    </div>
  );
}

// ────────────────── composant principal ──────────────────

export function TreasuryFiltersBar({
  accounts,
  categories,
  companyId,
  value,
  onChange,
}: Props) {
  const [presets, setPresets] = useState<TreasuryPreset[]>([]);
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState("");

  useEffect(() => {
    setPresets(loadPresets(companyId));
  }, [companyId]);

  const accountOptions = useMemo(
    () => accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.providerName}` })),
    [accounts],
  );
  const categoryOptions = useMemo(
    () => categories.map((c) => ({ value: c.categoryId, label: c.categoryLabel })),
    [categories],
  );

  function update<K extends keyof TreasuryFilter>(key: K, v: TreasuryFilter[K]) {
    onChange({ ...value, [key]: v });
  }

  function persistPresets(next: TreasuryPreset[]) {
    setPresets(next);
    savePresets(companyId, next);
  }

  function commitSavePreset() {
    const name = newPresetName.trim();
    if (!name) return;
    const next: TreasuryPreset = {
      id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      filter: value,
      createdAt: new Date().toISOString(),
    };
    persistPresets([next, ...presets]);
    setSavePromptOpen(false);
    setNewPresetName("");
  }

  function applyPreset(id: string) {
    const p = presets.find((x) => x.id === id);
    if (p) onChange(p.filter);
  }

  function deletePreset(id: string) {
    persistPresets(presets.filter((p) => p.id !== id));
  }

  const empty = isEmptyFilter(value);

  return (
    <section
      className="rounded-2xl p-5"
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
        border: "1px solid var(--app-border)",
      }}
    >
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FilterIcon
            className="h-3.5 w-3.5"
            style={{ color: "var(--app-brand-gold-deep)" }}
            aria-hidden
          />
          <h3
            className="text-xs font-semibold uppercase tracking-wider"
            style={{ color: "var(--app-text-secondary)" }}
          >
            Filtres
          </h3>
        </div>
        <div className="flex items-center gap-2">
          {!empty ? (
            <button
              type="button"
              onClick={() => onChange(EMPTY_FILTER)}
              className="inline-flex items-center gap-1 rounded-md px-2.5 text-[11px] transition-colors"
              style={{
                minHeight: 32,
                color: "var(--app-text-secondary)",
                backgroundColor: "transparent",
                border: "1px solid var(--app-border-strong)",
              }}
            >
              <X className="h-3 w-3" /> Réinitialiser
            </button>
          ) : null}
          <PresetMenu
            presets={presets}
            onApply={applyPreset}
            onDelete={deletePreset}
            onSaveRequest={() => setSavePromptOpen(true)}
            saveDisabled={empty}
          />
        </div>
      </header>

      {/* Grille aérée : 1 col mobile, 2 cols tablette, 3 cols desktop */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <MultiSelectField
          label="Comptes"
          options={accountOptions}
          selected={value.accountIds}
          onChange={(v) => update("accountIds", v)}
          emptyLabel="Tous les comptes"
        />
        <MultiSelectField
          label="Catégories"
          options={categoryOptions}
          selected={value.categoryIds}
          onChange={(v) => update("categoryIds", v)}
          emptyLabel="Toutes catégories"
        />
        <DirectionField
          value={value.direction}
          onChange={(v) => update("direction", v)}
        />
        <TextField
          label="Recherche libellé"
          value={value.search}
          onChange={(v) => update("search", v)}
          placeholder="ex. URSSAF, Loyer…"
        />
        <TextField
          label="Montant min (€)"
          value={value.amountMin?.toString() ?? ""}
          onChange={(v) => update("amountMin", v === "" ? null : Number(v))}
          placeholder="0"
          type="number"
        />
        <TextField
          label="Montant max (€)"
          value={value.amountMax?.toString() ?? ""}
          onChange={(v) => update("amountMax", v === "" ? null : Number(v))}
          placeholder="∞"
          type="number"
        />
        <DateField
          label="Date début"
          value={value.dateFrom}
          onChange={(v) => update("dateFrom", v)}
        />
        <DateField
          label="Date fin"
          value={value.dateTo}
          onChange={(v) => update("dateTo", v)}
        />
      </div>

      {savePromptOpen ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-2 rounded-lg p-3"
          style={{
            backgroundColor: "var(--app-surface-soft)",
            border: "1px solid var(--app-border)",
          }}
        >
          <input
            type="text"
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
            placeholder="Nom du préset (ex. URSSAF > 500€)"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter") commitSavePreset();
              if (e.key === "Escape") {
                setSavePromptOpen(false);
                setNewPresetName("");
              }
            }}
            className="flex-1 rounded-md px-3 text-xs outline-none"
            style={{
              minHeight: 36,
              border: "1px solid var(--app-border-strong)",
              backgroundColor: "var(--app-card-bg)",
              color: "var(--app-text-primary)",
            }}
          />
          <button
            type="button"
            onClick={commitSavePreset}
            disabled={!newPresetName.trim()}
            className="inline-flex items-center gap-1 rounded-md px-3 text-xs font-semibold transition-colors disabled:opacity-50"
            style={{
              minHeight: 36,
              backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 18%)",
              border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 50%)",
              color: "var(--app-brand-gold-deep)",
            }}
          >
            <Save className="h-3 w-3" /> Sauvegarder
          </button>
          <button
            type="button"
            onClick={() => {
              setSavePromptOpen(false);
              setNewPresetName("");
            }}
            className="inline-flex items-center rounded-md px-3 text-xs transition-colors"
            style={{ minHeight: 36, color: "var(--app-text-secondary)" }}
          >
            Annuler
          </button>
        </div>
      ) : null}
    </section>
  );
}

function PresetMenu({
  presets,
  onApply,
  onDelete,
  onSaveRequest,
  saveDisabled,
}: {
  presets: TreasuryPreset[];
  onApply: (id: string) => void;
  onDelete: (id: string) => void;
  onSaveRequest: () => void;
  saveDisabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { ref, rect } = useAnchorRect(open);

  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors"
        style={{
          minHeight: 32,
          color: "var(--app-brand-gold-deep)",
          backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 8%)",
          border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 30%)",
        }}
      >
        <Bookmark className="h-3 w-3" /> Présets ({presets.length})
        <ChevronDown className="h-3 w-3" />
      </button>
      <PortalMenu anchor={rect} open={open} onClose={() => setOpen(false)} width={300}>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onSaveRequest();
          }}
          disabled={saveDisabled}
          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs transition-colors disabled:opacity-50"
          style={{ color: "var(--app-brand-gold-deep)" }}
          onMouseEnter={(e) => {
            if (!saveDisabled) e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = "transparent";
          }}
        >
          <Save className="h-3.5 w-3.5" /> Sauvegarder la combinaison actuelle
        </button>
        <div style={{ borderTop: "1px solid var(--app-border)" }} />
        {presets.length === 0 ? (
          <p
            className="px-3 py-3 text-[11px]"
            style={{ color: "var(--app-text-tertiary)" }}
          >
            Aucun préset enregistré. Combine les filtres puis sauvegarde.
          </p>
        ) : (
          <ul className="max-h-60 overflow-y-auto">
            {presets.map((p) => (
              <li
                key={p.id}
                className="flex items-center gap-1 px-2 py-1.5"
                style={{ borderTop: "1px solid var(--app-border)" }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onApply(p.id);
                  }}
                  className="flex-1 truncate rounded px-2 py-1 text-left text-xs transition-colors"
                  style={{ color: "var(--app-text-primary)" }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(p.id)}
                  aria-label={`Supprimer le préset ${p.name}`}
                  className="rounded p-1 transition-colors"
                  style={{ color: "var(--app-danger)" }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </PortalMenu>
    </>
  );
}
