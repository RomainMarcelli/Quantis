// File: components/cabinet/PortfolioTable.tsx
// Role: table du portefeuille cabinet (redesign drawer-ux).
//   Colonnes : ENTREPRISE (nom + source + SIREN) · STATUT (cycle de vie) ·
//   PROFIL (dot complet/incomplet) · SYNC · ACTIONS (inviter / cockpit).
//   - Tri au clic sur Entreprise / Sync
//   - Recherche par nom
//   - Clic sur la ligne → ouvre le drawer entreprise (onSelect)
//   - ✉ inviter (si pas encore active) · → ouvre le cockpit du dossier
//
// CA / Résultat retirés (vides avant sync — reviendront avec de la vraie
// donnée). La forme attendue est `PortfolioCompany` ci-dessous, alignée sur
// le DTO de /api/cabinet/portefeuille.
"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, CheckCircle2, Mail, Search } from "lucide-react";
import { ROUTES } from "@/lib/config/routes";
import { useActiveCompany } from "@/lib/stores/activeCompanyStore";
import { Tooltip } from "@/components/ui/Tooltip";

export type LifecycleStatus = "pending" | "invited" | "active";

export interface PortfolioCompany {
  companyId: string;
  name: string;
  siren?: string | null;
  sector?: string | null;
  sizeCategory?: string | null;
  financeLevel?: string | null;
  ownerUserId?: string | null;
  lifecycleStatus?: LifecycleStatus;
  externalCompanyName?: string | null;
  source?: string | null;
  lastSyncedAt?: string | null;
  kpis?: {
    ca?: number | null;
    tresorerieNette?: number | null;
    ebitda?: number | null;
    resultatNet?: number | null;
    vyzorScore?: number | null;
  } | null;
}

type SortKey = "name" | "sync";
type SortDir = "asc" | "desc";

const PROVIDER_LABELS: Record<string, string> = {
  pennylane_oauth: "Pennylane",
  pennylane_manual: "Pennylane",
  pennylane: "Pennylane",
  myu: "MyUnisoft",
  myunisoft: "MyUnisoft",
  fec: "FEC",
  manual: "Manuel",
  static_file: "Manuel",
  bridge: "Bridge",
};

export function sourceLabel(source: string | null | undefined): string {
  if (!source) return "Manuel";
  return PROVIDER_LABELS[source] ?? source;
}

function daysSince(iso: string | null | undefined): number {
  if (!iso) return Infinity;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return Infinity;
  return Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatSync(iso: string | null | undefined): string {
  const days = daysSince(iso);
  if (days === Infinity) return "—";
  if (days === 0) return "aujourd'hui";
  if (days === 1) return "hier";
  if (days < 30) return `il y a ${days}j`;
  if (days < 365) return `il y a ${Math.floor(days / 30)} mois`;
  return `il y a ${Math.floor(days / 365)} an${days >= 730 ? "s" : ""}`;
}

const GRID = "2.2fr 1fr 1.2fr 0.7fr 0.7fr";

export function PortfolioTable({
  companies,
  onInvite,
  onSelect,
}: {
  companies: PortfolioCompany[];
  onInvite?: (company: PortfolioCompany) => void;
  onSelect?: (company: PortfolioCompany) => void;
}) {
  const router = useRouter();
  const { setActiveCompanyId } = useActiveCompany();

  function openCockpit(companyId: string): void {
    // Set le store global AVANT la navigation : sinon /synthese monte avec
    // l'ancien activeCompanyId pendant que CabinetDossierEntry fait son
    // setActiveCompanyId au mount → race condition.
    setActiveCompanyId(companyId);
    router.push(ROUTES.CABINET_DOSSIER(encodeURIComponent(companyId)));
  }

  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  function toggleSort(k: SortKey) {
    if (sortKey === k) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(k);
      setSortDir(k === "name" ? "asc" : "desc");
    }
  }

  const visible = useMemo(() => {
    let list = [...companies];
    if (search.trim()) {
      const s = search.toLowerCase();
      list = list.filter((c) => (c.externalCompanyName || c.name).toLowerCase().includes(s));
    }
    list.sort((a, b) => {
      let va: number | string;
      let vb: number | string;
      if (sortKey === "name") {
        va = (a.externalCompanyName || a.name).toLowerCase();
        vb = (b.externalCompanyName || b.name).toLowerCase();
      } else {
        va = daysSince(a.lastSyncedAt);
        vb = daysSince(b.lastSyncedAt);
      }
      if (va < vb) return sortDir === "asc" ? -1 : 1;
      if (va > vb) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
    return list;
  }, [companies, search, sortKey, sortDir]);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2
          className="text-[10px] font-semibold uppercase tracking-[0.12em]"
          style={{ color: "var(--app-text-tertiary)" }}
        >
          Tous les dossiers ({companies.length})
        </h2>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: "var(--app-text-tertiary)" }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher…"
            className="w-48 rounded-full py-1.5 pl-9 pr-3 text-xs outline-none transition"
            style={{
              border: "1px solid var(--app-border)",
              backgroundColor: "transparent",
              color: "var(--app-text-primary)",
            }}
          />
        </div>
      </div>

      <div
        className="precision-card overflow-hidden rounded-2xl"
        style={{
          backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
          border: "1px solid var(--app-border)",
        }}
      >
        <div
          className="grid items-center gap-3 px-5 py-3"
          style={{
            gridTemplateColumns: GRID,
            borderBottom: "1px solid var(--app-border)",
            backgroundColor: "var(--app-surface-soft)",
          }}
        >
          <SortHeader label="Entreprise" k="name" current={sortKey} dir={sortDir} onClick={toggleSort} align="left" />
          <ColHeader label="Statut" align="left" />
          <ColHeader label="Profil" align="left" />
          <SortHeader label="Sync" k="sync" current={sortKey} dir={sortDir} onClick={toggleSort} align="right" />
          <ColHeader label="" align="right" />
        </div>

        {visible.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm" style={{ color: "var(--app-text-tertiary)" }}>
            {search ? "Aucun dossier ne correspond à la recherche." : "Aucun dossier dans le portefeuille."}
          </div>
        ) : (
          <ul>
            {visible.map((c) => {
              const status = c.lifecycleStatus ?? "pending";
              const missing = missingProfileFields(c);
              const profileComplete = missing.length === 0;
              return (
                <li key={c.companyId}>
                  <div
                    onClick={() => onSelect?.(c)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onSelect?.(c);
                    }}
                    className="grid w-full cursor-pointer items-center gap-3 px-5 py-3.5 text-left transition"
                    style={{ gridTemplateColumns: GRID, borderBottom: "1px solid var(--app-border)" }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = "rgb(var(--app-brand-gold-deep-rgb) / 4%)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = "transparent";
                    }}
                  >
                    {/* ENTREPRISE (pastille initiale + nom + source + sous-ligne) */}
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden
                        className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl text-sm font-semibold"
                        style={{
                          backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                          border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 30%)",
                          color: "var(--app-brand-gold-deep)",
                        }}
                      >
                        {(c.externalCompanyName || c.name).charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-medium" style={{ color: "var(--app-text-primary)" }}>
                            {c.externalCompanyName || c.name}
                          </p>
                          <SourceBadge source={c.source} />
                        </div>
                        {(() => {
                          const sub = [c.siren ? `SIREN ${c.siren}` : null, c.sector].filter(Boolean).join(" · ");
                          return sub ? (
                            <p className="mt-0.5 truncate text-[11px]" style={{ color: "var(--app-text-tertiary)" }}>
                              {sub}
                            </p>
                          ) : null;
                        })()}
                      </div>
                    </div>

                    {/* STATUT (cycle de vie) */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={status} />
                    </div>

                    {/* PROFIL (complétude : barre segmentée + libellé, tooltip si incomplet) */}
                    <div className="flex items-center">
                      <ProfileCompleteness complete={profileComplete} missing={missing} />
                    </div>

                    {/* SYNC */}
                    <p
                      className="text-right font-mono text-[11px] tabular-nums"
                      style={{ color: "var(--app-text-tertiary)" }}
                    >
                      {formatSync(c.lastSyncedAt)}
                    </p>

                    {/* ACTIONS */}
                    <div className="flex items-center justify-end gap-1.5">
                      {onInvite && status !== "active" ? (
                        <Tooltip content="Inviter le dirigeant par e-mail">
                          <span className="inline-flex">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onInvite(c);
                              }}
                              aria-label="Inviter le dirigeant"
                              className="inline-flex h-11 w-11 items-center justify-center rounded-md transition"
                              style={{ color: "var(--app-text-tertiary)", border: "1px solid var(--app-border)" }}
                              onMouseEnter={(e) => {
                                (e.currentTarget as HTMLButtonElement).style.color = "var(--app-brand-gold-deep)";
                              }}
                              onMouseLeave={(e) => {
                                (e.currentTarget as HTMLButtonElement).style.color = "var(--app-text-tertiary)";
                              }}
                            >
                              <Mail className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        </Tooltip>
                      ) : null}
                      <Tooltip content="Ouvrir le cockpit du dossier">
                        <span className="inline-flex">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCockpit(c.companyId);
                            }}
                            aria-label="Ouvrir le cockpit"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md transition"
                            style={{ color: "var(--app-text-tertiary)", border: "1px solid var(--app-border)" }}
                            onMouseEnter={(e) => {
                              (e.currentTarget as HTMLButtonElement).style.color = "var(--app-brand-gold-deep)";
                            }}
                            onMouseLeave={(e) => {
                              (e.currentTarget as HTMLButtonElement).style.color = "var(--app-text-tertiary)";
                            }}
                          >
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      </Tooltip>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function SourceBadge({ source }: { source: string | null | undefined }) {
  return (
    <span
      className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide"
      style={{
        color: "var(--app-text-tertiary)",
        border: "1px solid var(--app-border)",
        backgroundColor: "var(--app-surface-soft)",
      }}
    >
      {sourceLabel(source)}
    </span>
  );
}

// Complétude du dossier entreprise : tous les champs renseignables (SIREN +
// secteur + taille + niveau en finance ; le nom est requis dès la création).
// Renvoie la liste (FR) des champs manquants — vide = profil complet.
export function missingProfileFields(c: {
  siren?: string | null;
  sector?: string | null;
  sizeCategory?: string | null;
  financeLevel?: string | null;
}): string[] {
  const missing: string[] = [];
  if (!c.siren) missing.push("SIREN");
  if (!c.sector) missing.push("secteur");
  if (!c.sizeCategory) missing.push("taille");
  if (!c.financeLevel) missing.push("niveau en finance");
  return missing;
}

const STATUS_STYLE: Record<LifecycleStatus, { label: string; color: string; bg: string; border: string }> = {
  pending: {
    label: "À inviter",
    color: "#9CA3AF",
    bg: "rgba(156,163,175,0.10)",
    border: "rgba(156,163,175,0.30)",
  },
  invited: {
    label: "Invitée",
    color: "#C5A059",
    bg: "rgba(197,160,89,0.10)",
    border: "rgba(197,160,89,0.35)",
  },
  active: {
    label: "Active",
    color: "#22C55E",
    bg: "rgba(34,197,94,0.10)",
    border: "rgba(34,197,94,0.30)",
  },
};

export function StatusBadge({ status }: { status: LifecycleStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium"
      style={{ color: s.color, backgroundColor: s.bg, border: `1px solid ${s.border}` }}
    >
      <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.color }} />
      {s.label}
    </span>
  );
}

// Indicateur de complétude du profil : 4 champs (SIREN, secteur, taille,
// niveau finance). Barre segmentée + libellé. Complet → check vert ; incomplet
// → barre orange + "x/4" avec tooltip listant les champs manquants (accessible).
const PROFILE_FIELD_COUNT = 4;

function ProfileCompleteness({ complete, missing }: { complete: boolean; missing: string[] }) {
  const filled = PROFILE_FIELD_COUNT - missing.length;

  if (complete) {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-[11px] font-medium"
        style={{ color: "var(--app-success)" }}
      >
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
        Complet
      </span>
    );
  }

  return (
    <Tooltip content={`Profil incomplet — manque : ${missing.join(", ")}. Cliquez sur la ligne pour compléter.`}>
      <span
        className="inline-flex items-center gap-2"
        tabIndex={0}
        role="img"
        aria-label={`Profil ${filled} sur ${PROFILE_FIELD_COUNT}, manque : ${missing.join(", ")}. Cliquez pour compléter`}
      >
        <span className="flex gap-0.5" aria-hidden>
          {Array.from({ length: PROFILE_FIELD_COUNT }).map((_, i) => (
            <span
              key={i}
              className="h-1.5 w-4 rounded-full"
              style={{
                backgroundColor: i < filled ? "var(--app-warning)" : "var(--app-surface-strong)",
              }}
            />
          ))}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium" style={{ color: "var(--app-warning)" }}>
          <AlertTriangle className="h-3 w-3" aria-hidden />
          {filled}/{PROFILE_FIELD_COUNT}
        </span>
      </span>
    </Tooltip>
  );
}

function ColHeader({ label, align }: { label: string; align: "left" | "right" | "center" }) {
  return (
    <span
      className="text-[10px] font-semibold uppercase tracking-[0.12em]"
      style={{
        color: "var(--app-text-tertiary)",
        textAlign: align,
      }}
    >
      {label}
    </span>
  );
}

function SortHeader({
  label,
  k,
  current,
  dir,
  onClick,
  align,
}: {
  label: string;
  k: SortKey;
  current: SortKey;
  dir: SortDir;
  onClick: (k: SortKey) => void;
  align: "left" | "right";
}) {
  const isActive = current === k;
  return (
    <button
      type="button"
      onClick={() => onClick(k)}
      className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] transition"
      style={{
        color: isActive ? "var(--app-brand-gold-deep)" : "var(--app-text-tertiary)",
        justifyContent: align === "right" ? "flex-end" : "flex-start",
      }}
    >
      {label}
      {isActive ? (
        <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 12 12" aria-hidden>
          {dir === "asc" ? <path d="M6 3l4 5H2z" /> : <path d="M6 9L2 4h8z" />}
        </svg>
      ) : null}
    </button>
  );
}
