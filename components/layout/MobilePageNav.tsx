// File: components/layout/MobilePageNav.tsx
// Role: burger + drawer de navigation pour les pages utilitaires qui n'ont
// pas d'AppHeader/AppSidebar (Paramètres, Offres, Mon compte). Réutilise
// l'AppSidebar existante en mode off-canvas, MASQUÉE en desktop (lg:hidden)
// car ces pages ont une mise en page pleine largeur sur grand écran.
//
// Le drawer partage le même état (MobileNavProvider, monté au layout racine)
// que les pages principales → un seul comportement d'ouverture/fermeture.
"use client";

import { Menu } from "lucide-react";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { useMobileNav } from "@/lib/stores/mobileNavStore";

/** Bouton burger (mobile only) — ouvre le drawer de navigation. */
export function MobilePageBurger() {
  const { open } = useMobileNav();
  return (
    <button
      type="button"
      onClick={open}
      aria-label="Ouvrir le menu de navigation"
      className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border transition lg:hidden"
      style={{
        border: "1px solid var(--app-border)",
        backgroundColor: "var(--app-surface-soft)",
        color: "var(--app-text-secondary)",
      }}
    >
      <Menu className="h-4 w-4" />
    </button>
  );
}

/** Drawer de navigation (mobile only). À monter une fois par page. */
export function MobilePageNavDrawer() {
  return (
    <div className="lg:hidden">
      <AppSidebar />
    </div>
  );
}
