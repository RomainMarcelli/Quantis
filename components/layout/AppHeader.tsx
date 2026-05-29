// File: components/layout/AppHeader.tsx
// Role: header global unifié — visible identiquement sur toutes les pages
// principales (Synthèse, Tableau de bord, États financiers, Documents,
// Assistant IA). Refonte 09/05/2026 selon le brief "Header unifié sur
// toute l'app" :
//
// - Suppression de la barre de recherche globale partout.
// - Suppression des bandeaux meta dupliqués (ANTOINEC / Analyse du… /
//   ANALYSE DYNAMIQUE / 32 jours avec écritures) — l'info source est
//   désormais portée uniquement par le contextBadge en ligne 1.
// - Deux variantes :
//     • "data"   : ligne 1 (identité + source) + ligne 2 (TemporalityBar
//                  + actions Simuler/Exporter/Personnaliser).
//                  Pour Synthèse, Tableau de bord, États financiers.
//     • "simple" : ligne 1 seule. Pour Assistant IA, Documents, Settings.
//
// Conventions :
//   - "use client" (useRouter + handlers async).
//   - Toutes les couleurs via CSS vars (--app-text-*, --app-border-*, etc.)
//     pour un flip auto dark/light.
//   - Aucune route hardcodée — la prop `variant` est explicite (testable).
"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Lock, LogOut, Menu, MoreVertical, Settings, UserCircle2 } from "lucide-react";
import { VyzorLogo } from "@/components/ui/VyzorLogo";
import { NotificationsBell } from "@/components/layout/NotificationsBell";
import { CompanySelector } from "@/components/cabinet/CompanySelector";
import { firebaseAuthGateway } from "@/services/auth";
import { useMobileNav } from "@/lib/stores/mobileNavStore";
import type { ReactNode } from "react";

export type AppHeaderVariant = "data" | "simple";

export type AppHeaderProps = {
  /** Variante d'affichage. "data" = 2 lignes (identité + temporalité/actions),
   *  "simple" = ligne 1 seule. Défaut "simple". */
  variant?: AppHeaderVariant;
  /** Nom de l'entreprise affiché en haut à gauche. Défaut "Vyzor". */
  companyName?: string;
  /** Sous-titre adapté à la page :
   *   - "Plateforme financière"          (Synthèse / Tableau de bord)
   *   - "Posez vos questions sur vos KPIs" (Assistant IA)
   *   - "Gestion de vos documents"       (Documents)
   *   - "États financiers détaillés"     (États financiers)
   *   etc. */
  subtitle?: string;
  /** Slot optionnel à droite du sous-titre, typiquement
   *  `<ActiveSourceBadge analysis={…} />` sur les pages d'analyse. */
  contextBadge?: ReactNode;
  /** Slot optionnel rendu dans la ligne 2 (à gauche). Typiquement la
   *  TemporalityBar globale. Visible uniquement pour variant="data". */
  temporalityBar?: ReactNode;
  /** Slot optionnel rendu dans la ligne 2 (à droite). Typiquement les
   *  boutons "Simuler / Exporter / Personnaliser". Visible uniquement
   *  pour variant="data". */
  headerActions?: ReactNode;
  /** Actions supplémentaires sur la ligne 1 (juste avant les utilitaires).
   *  Compat avec l'ancienne API — utilisé pour les pages spécifiques
   *  (ex. bouton "+ Nouvelle analyse" sur Documents). */
  actionSlot?: ReactNode;
};

export function AppHeader({
  variant = "simple",
  companyName = "Vyzor",
  subtitle = "Plateforme financière",
  contextBadge,
  temporalityBar,
  headerActions,
  actionSlot,
}: AppHeaderProps) {
  const router = useRouter();
  const { open: openMobileNav } = useMobileNav();

  // Brief 09/06/2026 : on toggle une classe "scrolled" dès que l'utilisateur
  // a quitté le top de la page. Ça permet d'afficher une bordure basse +
  // ombre subtile pour bien séparer visuellement le header sticky du
  // contenu qui défile en dessous (effet "frozen row" Excel).
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  async function onLogout() {
    await firebaseAuthGateway.signOut();
    router.replace("/");
  }

  return (
    <header
      // Brief 09/06/2026 : header figé en haut d'écran (style Excel) sur
      // DESKTOP uniquement (lg:sticky). Sur mobile/tablette (< lg), le header
      // n'est PAS collé : il défile normalement avec la page (demande user —
      // le bloc burger/titre/notif/kebab + boutons restait fixe à tort).
      // Le wrapper N'A PAS de precision-card / overflow:hidden — sinon le
      // halo serait clippé.
      className="relative z-50 lg:sticky lg:top-4"
    >
      {/* Halo de flou : surface semi-transparente + backdrop-filter qui
          s'étend de quelques pixels AU-DESSUS et EN-DESSOUS du card
          visible (brief 09/06/2026 — l'utilisateur veut le flou qui
          dépasse pour un effet "verre dépoli" plus enveloppant). Affiché
          uniquement quand `scrolled` (sinon transparent au top de page). */}
      {scrolled ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0"
          style={{
            top: "-12px",
            bottom: "-12px",
            zIndex: -1,
            // 17 px = +20 % par rapport aux 14 px précédents (brief user).
            backdropFilter: "blur(17px) saturate(140%)",
            WebkitBackdropFilter: "blur(17px) saturate(140%)",
            backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 45%)",
            borderRadius: "1.25rem",
          }}
        />
      ) : null}

      <div
        className="precision-card overflow-hidden rounded-2xl"
        style={{
          transition:
            "box-shadow 200ms ease, border-color 200ms ease, background-color 200ms ease, backdrop-filter 200ms ease",
          ...(scrolled
            ? {
                // Card lui-même également semi-transparent + blur pour la
                // continuité visuelle avec le halo. WebkitBackdropFilter
                // pour Safari.
                backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 72%)",
                backdropFilter: "blur(17px) saturate(140%)",
                WebkitBackdropFilter: "blur(17px) saturate(140%)",
                borderBottom: "1px solid var(--app-border-strong)",
                boxShadow: "0 4px 16px rgb(0 0 0 / 18%)",
              }
            : {}),
        }}
      >
      {/* ─── Ligne 1 — Identité + source + utilitaires ─────────────── */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {/* Burger — ouvre le drawer de navigation. Mobile/tablette
              uniquement (lg:hidden). Touch target 44px. */}
          <button
            type="button"
            onClick={openMobileNav}
            aria-label="Ouvrir le menu de navigation"
            className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl lg:hidden"
            style={{
              border: "1px solid var(--app-border)",
              backgroundColor: "var(--app-surface-soft)",
              color: "var(--app-text-secondary)",
            }}
          >
            <Menu className="h-5 w-5" />
          </button>
          {/* Logo — masqué sur mobile/tablette (< lg) : le burger suffit à
              gauche, le logo prenait une place inutile. Réapparaît dès lg. */}
          <div className="hidden lg:block">
            <VyzorLogo withText={false} size={28} />
          </div>
          <div className="hidden min-w-0 sm:block">
            <p
              className="truncate text-sm font-semibold"
              style={{ color: "var(--app-text-primary)" }}
            >
              Vyzor
            </p>
            <p
              className="truncate text-xs"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              {subtitle}
            </p>
          </div>
          {contextBadge ? (
            <div className="ml-2 hidden lg:block">{contextBadge}</div>
          ) : null}
        </div>

        {/* Titre centré mobile (< sm) : occupe l'espace entre le burger et les
            actions de droite pour que la ligne 1 ne soit pas déséquilibrée.
            Plus gros et centré (demande user). Dès sm, le bloc identité du
            cluster gauche prend le relais et celui-ci disparaît. */}
        <span
          className="flex-1 truncate text-center text-lg font-bold sm:hidden"
          style={{ color: "var(--app-text-primary)" }}
        >
          Vyzor
        </span>

        <div className="flex min-w-0 flex-shrink items-center gap-2 lg:flex-shrink-0">
          {/* Sélecteur de dossier — desktop uniquement (lg+). Sur mobile, il
              est déplacé en haut du drawer (AppSidebar) pour désaturer la
              ligne 1. Le composant se gate déjà aux firm_member en interne. */}
          <div className="hidden lg:block">
            <CompanySelector />
          </div>
          {actionSlot}
          <NotificationsBell />
          {/* Boutons utilitaires — visibles en ligne sur desktop/tablette
              large (md+). Sous md, repliés dans le menu kebab pour ne pas
              déborder la ligne 1. */}
          <div className="hidden items-center gap-2 md:flex">
            <UtilityButton
              ariaLabel="Paramètres"
              onClick={() => router.push("/settings")}
            >
              <Settings className="h-4 w-4" />
            </UtilityButton>
            <UtilityButton
              ariaLabel="Offres"
              title="Offre Free (verrouillée)"
              onClick={() => router.push("/pricing")}
            >
              <Lock className="h-4 w-4" />
            </UtilityButton>
            <UtilityButton
              ariaLabel="Compte"
              onClick={() => router.push("/account")}
            >
              <UserCircle2 className="h-4 w-4" />
            </UtilityButton>
            <UtilityButton ariaLabel="Se déconnecter" onClick={() => void onLogout()}>
              <LogOut className="h-4 w-4" />
            </UtilityButton>
          </div>
          {/* Menu kebab — mobile uniquement (md:hidden). Regroupe les
              actions utilitaires repliées. */}
          <HeaderKebabMenu
            className="md:hidden"
            extraTop={
              variant === "data" && temporalityBar ? (
                <div className="border-b px-3 py-2.5" style={{ borderColor: "var(--app-border)" }}>
                  {temporalityBar}
                </div>
              ) : null
            }
            onSettings={() => router.push("/settings")}
            onPricing={() => router.push("/pricing")}
            onAccount={() => router.push("/account")}
            onLogout={() => void onLogout()}
          />
        </div>
      </div>

      {/* ─── Ligne 2 — Temporalité + actions (variant="data" uniquement) ── */}
      {variant === "data" && (temporalityBar || headerActions) ? (
        <div
          className="flex flex-col gap-3 px-4 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5"
          style={{
            borderTop: "1px solid var(--app-border)",
            backgroundColor: "var(--app-surface-soft)",
          }}
        >
          {/* Exercice : Année — masqué sous md (déplacé dans le kebab sur
              mobile, cf. extraTop). Visible en ligne dès md. */}
          <div className="hidden min-w-0 md:block md:flex-1">{temporalityBar}</div>
          {headerActions ? (
            // Mobile (< sm) : actions empilées pleine largeur (lisibles sur
            // 375px, pas collées à droite). dès sm : retour en ligne à droite.
            // `[&>*]:w-full` étire chaque bouton enfant en pleine largeur sur
            // mobile sans toucher les composants boutons eux-mêmes.
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-shrink-0 sm:flex-row sm:flex-wrap sm:items-center [&>*]:min-h-[44px] [&>*]:w-full [&>*]:justify-center sm:[&>*]:min-h-0 sm:[&>*]:w-auto">
              {headerActions}
            </div>
          ) : null}
        </div>
      ) : null}
      </div>
    </header>
  );
}

// ─── Menu kebab mobile (actions utilitaires repliées sous md) ────────
function HeaderKebabMenu({
  className,
  extraTop,
  onSettings,
  onPricing,
  onAccount,
  onLogout,
}: {
  className?: string;
  /** Contenu optionnel rendu en haut du dropdown (ex. sélecteur d'exercice
   *  sur mobile, déplacé depuis la ligne 2). */
  extraTop?: ReactNode;
  onSettings: () => void;
  onPricing: () => void;
  onAccount: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);

  useEffect(() => setMounted(true), []);

  // Position du menu (fixed) calculée depuis le trigger — recalcul au
  // scroll/resize. Même pattern que CompanySelector : le dropdown est porté
  // dans <body> via createPortal pour échapper à l'`overflow-hidden` du
  // header card (qui le clippait et le faisait passer DERRIÈRE le contenu).
  useEffect(() => {
    if (!open) return;
    const update = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      setMenuPos({ top: r.bottom + 8, right: window.innerWidth - r.right });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open]);

  // Click-outside (gère le trigger ET le menu porté dans body).
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      const inTrigger = triggerRef.current?.contains(target);
      const inMenu = menuRef.current?.contains(target);
      if (!inTrigger && !inMenu) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const items: Array<{ label: string; icon: ReactNode; onClick: () => void }> = [
    { label: "Paramètres", icon: <Settings className="h-4 w-4" />, onClick: onSettings },
    { label: "Offres", icon: <Lock className="h-4 w-4" />, onClick: onPricing },
    { label: "Mon compte", icon: <UserCircle2 className="h-4 w-4" />, onClick: onAccount },
    { label: "Se déconnecter", icon: <LogOut className="h-4 w-4" />, onClick: onLogout },
  ];

  return (
    <div className={`relative ${className ?? ""}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Plus d'actions"
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex h-11 w-11 items-center justify-center rounded-xl"
        style={{
          border: "1px solid var(--app-border)",
          backgroundColor: "var(--app-surface-soft)",
          color: "var(--app-text-secondary)",
        }}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {open && mounted && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              className="w-60 overflow-hidden rounded-xl py-1 shadow-2xl"
              style={{
                position: "fixed",
                top: menuPos.top,
                right: menuPos.right,
                zIndex: 9999,
                border: "1px solid var(--app-border-strong)",
                backgroundColor: "var(--app-card-bg)",
              }}
            >
            {extraTop}
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
                className="flex min-h-[44px] w-full items-center gap-3 px-4 text-left text-sm transition-colors"
                style={{ color: "var(--app-text-secondary)" }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--app-surface-medium)";
                  e.currentTarget.style.color = "var(--app-text-primary)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "transparent";
                  e.currentTarget.style.color = "var(--app-text-secondary)";
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

// ─── Bouton utilitaire (cog / lock / profile / logout) ──────────────
function UtilityButton({
  children,
  ariaLabel,
  title,
  onClick,
}: {
  children: ReactNode;
  ariaLabel: string;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
      className="rounded-xl p-2 transition"
      style={{
        border: "1px solid var(--app-border)",
        backgroundColor: "var(--app-surface-soft)",
        color: "var(--app-text-secondary)",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = "var(--app-surface-medium)";
        e.currentTarget.style.color = "var(--app-text-primary)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
        e.currentTarget.style.color = "var(--app-text-secondary)";
      }}
    >
      {children}
    </button>
  );
}
