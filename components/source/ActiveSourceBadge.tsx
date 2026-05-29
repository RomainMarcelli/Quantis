// File: components/source/ActiveSourceBadge.tsx
// Role: badge "source active" du header + SÉLECTEUR de source intégré.
// Au clic sur "Changer", on n'ouvre plus /documents : on déplie un menu
// (portail) qui liste les sources comptables et permet de basculer en un clic.
// La synthèse se met à jour immédiatement (useActiveDataSource est réactif via
// Firestore onSnapshot).
//
// Anti-bug synthèse vide : pour Documents ("fec"), on passe un dossier non vide
// via `resolveFolderForActivation` (helper partagé avec DocumentsView). Le
// recalage d'année est géré automatiquement par SyntheseView (fix précédent).
"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Check,
  Database,
  FileSpreadsheet,
  FileText,
  Landmark,
  RefreshCw,
  Settings2,
} from "lucide-react";
import { describeAnalysisSource } from "@/lib/source/sourceKind";
import {
  buildAccountingSourceMenu,
  resolveFolderForActivation,
} from "@/lib/source/sourceSelection";
import { useActiveDataSource } from "@/hooks/useActiveDataSource";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { listUserAnalyses } from "@/services/analysisStore";
import { firebaseAuthGateway } from "@/services/auth";
import type { AccountingSource } from "@/types/dataSources";
import type { AnalysisRecord } from "@/types/analysis";

type ActiveSourceBadgeProps = {
  analysis: AnalysisRecord | null;
};

function accountingIcon(source: AccountingSource) {
  if (source === "fec") return <FileSpreadsheet className="h-4 w-4 text-sky-400" />;
  return <Database className="h-4 w-4 text-emerald-400" />;
}

export function ActiveSourceBadge({ analysis }: ActiveSourceBadgeProps) {
  const router = useRouter();
  const companyId = useEffectiveCompanyId();
  const {
    activeAccountingSource,
    activeFecFolderName,
    activeBankingSource,
    setActiveAccountingSource,
  } = useActiveDataSource({ companyId });

  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  // Charge les analyses du dossier courant pour : (1) savoir quelles sources ont
  // des données, (2) résoudre le bon dossier Documents à activer. Rechargé quand
  // le dossier effectif change (mode cabinet).
  useEffect(() => {
    let cancelled = false;
    const user = firebaseAuthGateway.getCurrentUser();
    if (!user) return;
    void listUserAnalyses(user.uid, undefined, companyId)
      .then((rows) => {
        if (!cancelled) setAnalyses(rows);
      })
      .catch(() => {
        if (!cancelled) setAnalyses([]);
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, open]);

  // Position du dropdown (fixed), calée sous le bouton et recalculée au
  // scroll/resize — même pattern anti-clipping que NotificationsBell / kebab
  // (le header a un overflow:hidden qui clipperait un dropdown classique).
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPos({
        top: rect.bottom + 6,
        right: Math.max(8, window.innerWidth - rect.right),
      });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const menuItems = buildAccountingSourceMenu(analyses, activeAccountingSource);

  async function activate(source: AccountingSource, isActive: boolean, hasData: boolean) {
    setOpen(false);
    if (isActive) return;
    // Source sans données → on ne peut pas l'activer utilement depuis le header
    // (mènerait à "aucune synthèse"). On renvoie vers /documents pour la
    // connecter / synchroniser / uploader.
    if (!hasData) {
      router.push("/documents");
      return;
    }
    // Documents ("fec") → dossier non vide (anti-bug synthèse vide), en
    // privilégiant le dossier FEC déjà actif. Autres sources → null.
    const folder = resolveFolderForActivation(source, analyses, activeFecFolderName);
    try {
      await setActiveAccountingSource(source, folder);
    } catch {
      // best-effort : si l'écriture échoue, on laisse l'utilisateur réessayer.
    }
  }

  const menu =
    open && pos && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Sélection de la source de données"
            className="fixed z-[9999] overflow-hidden rounded-xl shadow-2xl"
            style={{
              top: pos.top,
              right: pos.right,
              width: 280,
              maxHeight: "min(70vh, 460px)",
              backgroundColor: "var(--app-card-bg)",
              border: "1px solid var(--app-border-strong)",
            }}
          >
            <div
              className="px-4 py-2.5"
              style={{ borderBottom: "1px solid var(--app-border)" }}
            >
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.06em]"
                style={{ color: "var(--app-text-secondary)" }}
              >
                Source de données
              </p>
            </div>

            <div className="overflow-y-auto p-1.5">
              {menuItems.map((item) => (
                <button
                  key={item.source}
                  type="button"
                  role="menuitemradio"
                  aria-checked={item.isActive}
                  onClick={() => void activate(item.source, item.isActive, item.hasData)}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition"
                  style={{
                    backgroundColor: item.isActive
                      ? "var(--app-surface-medium)"
                      : "transparent",
                    opacity: item.hasData || item.isActive ? 1 : 0.55,
                  }}
                  onMouseEnter={(e) => {
                    if (!item.isActive)
                      e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
                  }}
                  onMouseLeave={(e) => {
                    if (!item.isActive)
                      e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  {accountingIcon(item.source)}
                  <span
                    className="flex-1 truncate text-sm font-medium"
                    style={{ color: "var(--app-text-primary)" }}
                  >
                    {item.label}
                  </span>
                  {item.isActive ? (
                    <Check className="h-4 w-4 text-quantis-gold" />
                  ) : !item.hasData ? (
                    <span className="text-[10px]" style={{ color: "var(--app-text-secondary)" }}>
                      Connecter
                    </span>
                  ) : null}
                </button>
              ))}

              {/* Banque — catégorie distincte (indépendante de la source comptable). */}
              <div
                className="mt-1.5 px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.06em]"
                style={{
                  color: "var(--app-text-secondary)",
                  borderTop: "1px solid var(--app-border)",
                }}
              >
                Banque
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  router.push("/documents");
                }}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition"
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "transparent";
                }}
              >
                <Landmark className="h-4 w-4 text-violet-400" />
                <span
                  className="flex-1 truncate text-sm font-medium"
                  style={{ color: "var(--app-text-primary)" }}
                >
                  Bridge
                </span>
                <span className="text-[10px]" style={{ color: "var(--app-text-secondary)" }}>
                  {activeBankingSource === "bridge" ? "Connecté" : "Gérer"}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                router.push("/documents");
              }}
              className="flex w-full items-center gap-2 px-4 py-2.5 text-xs font-medium transition"
              style={{
                borderTop: "1px solid var(--app-border)",
                color: "var(--app-text-secondary)",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = "var(--app-text-primary)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = "var(--app-text-secondary)";
              }}
            >
              <Settings2 className="h-3.5 w-3.5" />
              Gérer les sources
            </button>
          </div>,
          document.body
        )
      : null;

  // ─── État "aucune source active" ──────────────────────────────────────────
  if (!analysis) {
    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={open}
          className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10"
          title="Choisir une source de données"
        >
          <Database className="h-3.5 w-3.5 text-white/40" />
          <span>Aucune source active</span>
          <span className="text-quantis-gold">▾</span>
        </button>
        {menu}
      </>
    );
  }

  // ─── État "source active" ─────────────────────────────────────────────────
  const desc = describeAnalysisSource(analysis);
  const faceIcon = (() => {
    switch (desc.kind) {
      case "pennylane":
      case "myunisoft":
      case "odoo":
        return <Database className="h-3.5 w-3.5 text-emerald-400" />;
      case "fec":
        return <FileSpreadsheet className="h-3.5 w-3.5 text-sky-400" />;
      default:
        return <FileText className="h-3.5 w-3.5 text-rose-400" />;
    }
  })();

  return (
    <>
      <div className="flex items-center gap-2 rounded-xl border border-quantis-gold/30 bg-quantis-gold/5 px-3 py-1.5">
        {faceIcon}
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-[11px] font-semibold text-white" title={desc.label}>
            {desc.label}
          </span>
          <span className="text-[10px] text-white/50">{desc.detail}</span>
        </div>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={open}
          className="ml-2 inline-flex min-h-[32px] items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-medium text-white/70 hover:bg-white/10"
          title="Changer de source"
        >
          <RefreshCw className="h-3 w-3" />
          Changer
        </button>
      </div>
      {menu}
    </>
  );
}
