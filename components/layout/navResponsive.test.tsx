// File: components/layout/navResponsive.test.tsx
// Role: tests structurels (lecture source) du Lot 1 responsive — verrouille
// les classes/attributs clés de la navigation mobile sur AppHeader &
// AppSidebar. L'env vitest est node sans jsdom : un test SSR complet de ces
// 2 composants exigerait de mocker CompanySelector/NotificationsBell/
// firebase/useAccountType… Le test structurel cible directement ce qui
// pourrait régresser silencieusement (burger retiré, drawer rendu en flux,
// fail-open du collapsed mobile…).
//
// Fichier .test.tsx pour matcher le glob vitest `components/**/*.test.tsx`.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..", "..");
function read(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

const HEADER = read("components/layout/AppHeader.tsx");
const SIDEBAR = read("components/layout/AppSidebar.tsx");
const BELL = read("components/layout/NotificationsBell.tsx");
const SIMU = read("components/simulation/SimulationWidget.tsx");
const SELECTOR = read("components/cabinet/CompanySelector.tsx");

describe("AppHeader — burger + kebab mobile", () => {
  it("consomme le store mobileNav (open)", () => {
    expect(HEADER).toMatch(/useMobileNav\(\)/);
    expect(HEADER).toMatch(/open:\s*openMobileNav/);
  });

  it("rend un burger lg:hidden avec aria-label et touch target 44px (h-11 w-11)", () => {
    expect(HEADER).toMatch(/aria-label="Ouvrir le menu de navigation"/);
    expect(HEADER).toMatch(/onClick=\{openMobileNav\}/);
    expect(HEADER).toMatch(/lg:hidden/);
    expect(HEADER).toMatch(/h-11 w-11/);
  });

  it("replie les 4 boutons utilitaires dans un groupe desktop (hidden md:flex)", () => {
    expect(HEADER).toMatch(/hidden items-center gap-2 md:flex/);
  });

  it("expose un menu kebab md:hidden avec les 4 actions", () => {
    expect(HEADER).toMatch(/HeaderKebabMenu/);
    expect(HEADER).toMatch(/className="md:hidden"/);
    expect(HEADER).toMatch(/onSettings/);
    expect(HEADER).toMatch(/onPricing/);
    expect(HEADER).toMatch(/onAccount/);
    expect(HEADER).toMatch(/onLogout/);
  });

  it("les items du kebab ont un touch target >= 44px (min-h-[44px])", () => {
    expect(HEADER).toMatch(/min-h-\[44px\]/);
  });

  it("bug2 — le dropdown kebab est porté dans body (createPortal) pour échapper à l'overflow-hidden", () => {
    expect(HEADER).toMatch(/import \{ createPortal \} from "react-dom"/);
    expect(HEADER).toMatch(/createPortal\(/);
    expect(HEADER).toMatch(/document\.body/);
  });

  it("bug2 — le dropdown porté est en position fixed avec z au-dessus du header (z 9999 > 50)", () => {
    expect(HEADER).toMatch(/position:\s*"fixed"/);
    expect(HEADER).toMatch(/zIndex:\s*9999/);
  });

  it("bug2 — la position du dropdown est calculée depuis le trigger (getBoundingClientRect)", () => {
    expect(HEADER).toMatch(/triggerRef/);
    expect(HEADER).toMatch(/getBoundingClientRect\(\)/);
  });

  it("bug2 — le sous-titre logo est masqué sous sm pour éviter le chevauchement", () => {
    expect(HEADER).toMatch(/hidden min-w-0 sm:block/);
  });
});

describe("Refonte header mobile (RESPONSIVE_HEADER_MOBILE)", () => {
  it("point1 — le logo Vyzor est masqué < lg (hidden lg:block), visible desktop", () => {
    // Le VyzorLogo de la ligne 1 est enveloppé dans un wrapper hidden lg:block.
    expect(HEADER).toMatch(/hidden lg:block">\s*<VyzorLogo/);
  });

  it("point2 — le CompanySelector du header est masqué < lg (hidden lg:block)", () => {
    expect(HEADER).toMatch(/hidden lg:block">\s*<CompanySelector \/>/);
  });

  it("point2 — le CompanySelector est rendu dans le drawer, mobile only (lg:hidden)", () => {
    expect(SIDEBAR).toMatch(/import \{ CompanySelector \}/);
    expect(SIDEBAR).toMatch(/lg:hidden"[^>]*data-drawer-company-selector>\s*<CompanySelector inline \/>/);
  });

  it("point4 — la ligne 2 empile les actions pleine largeur sur mobile (flex-col + [&>*]:w-full)", () => {
    expect(HEADER).toMatch(/flex w-full flex-col gap-2 sm:w-auto[\s\S]{0,160}\[&>\*\]:w-full[\s\S]{0,80}sm:\[&>\*\]:w-auto/);
  });

  it("point3 — NotificationsBell : dropdown porté via createPortal dans body", () => {
    expect(BELL).toMatch(/import \{ createPortal \} from "react-dom"/);
    expect(BELL).toMatch(/createPortal\(/);
    expect(BELL).toMatch(/document\.body/);
  });

  it("point3 — NotificationsBell : position fixed + z >= 9999 (au-dessus du header)", () => {
    expect(BELL).toMatch(/className="fixed z-\[9999\]/);
  });

  it("point3 — NotificationsBell : position recalculée depuis getBoundingClientRect + scroll/resize", () => {
    expect(BELL).toMatch(/getBoundingClientRect\(\)/);
    expect(BELL).toMatch(/addEventListener\("scroll", update, true\)/);
    expect(BELL).toMatch(/addEventListener\("resize", update\)/);
  });

  it("point5 — Simuler un scénario utilise une icône lucide (Sparkles), plus d'emoji", () => {
    expect(SIMU).toMatch(/Sparkles/);
    expect(SIMU).toMatch(/<Sparkles className="h-3\.5 w-3\.5" aria-hidden \/>/);
    expect(SIMU).not.toMatch(/<span aria-hidden>✨<\/span>/);
  });
});

describe("Header mobile FIX2 (RESPONSIVE_HEADER_MOBILE_FIX2)", () => {
  // ── P1 : sélecteur dossier contraint au viewport ──────────────────────
  it("p1 — CompanySelector accepte un mode inline et est rendu inline dans le drawer", () => {
    expect(SELECTOR).toMatch(/inline = false/);
    expect(SIDEBAR).toMatch(/<CompanySelector inline \/>/);
  });

  it("p1 — en mode inline le dropdown est en flux (absolute pleine largeur left-0 right-0), pas de portal", () => {
    expect(SELECTOR).toMatch(/open && inline \?/);
    expect(SELECTOR).toMatch(/absolute left-0 right-0 top-full/);
  });

  it("p1 — le mode porté (desktop) clampe la position pour ne jamais sortir à gauche", () => {
    expect(SELECTOR).toMatch(/maxRight = window\.innerWidth - MENU_W - MARGIN/);
    expect(SELECTOR).toMatch(/Math\.min\(rawRight, Math\.max\(MARGIN, maxRight\)\)/);
  });

  it("p1 — le dropdown inline a un fond opaque DA (--app-card-bg)", () => {
    expect(SELECTOR).toMatch(/absolute left-0 right-0[\s\S]{0,260}var\(--app-card-bg\)/);
  });

  // ── P2 : ligne 1 non vide sur mobile ──────────────────────────────────
  it("p2 — un titre 'Vyzor' centré et plus gros (sm:hidden) occupe l'espace sur mobile", () => {
    expect(HEADER).toMatch(/flex-1 truncate text-center text-lg font-bold sm:hidden[\s\S]{0,120}Vyzor/);
  });

  // ── P3 : notifications fond opaque + texte contrasté ──────────────────
  it("p3 — NotificationsBell : fond OPAQUE --app-card-bg (et non --app-surface inexistant)", () => {
    expect(BELL).toMatch(/backgroundColor:\s*"var\(--app-card-bg\)"/);
    expect(BELL).not.toMatch(/backgroundColor:\s*"var\(--app-surface\)"/);
  });

  it("p3 — NotificationsBell : message principal en texte primaire (contraste)", () => {
    expect(BELL).toMatch(/color:\s*"var\(--app-text-primary\)"[\s\S]{0,80}Aucune notification/);
  });

  it("p3 — NotificationsBell : toujours porté dans body, fixed z-[9999]", () => {
    expect(BELL).toMatch(/createPortal\(/);
    expect(BELL).toMatch(/document\.body/);
    expect(BELL).toMatch(/className="fixed z-\[9999\]/);
  });

  // ── P4 : boutons ligne 2 centrés + uniformes ──────────────────────────
  it("p4 — les actions ligne 2 centrent leur contenu et ont une hauteur uniforme >= 44px sur mobile", () => {
    expect(HEADER).toMatch(/\[&>\*\]:min-h-\[44px\]/);
    expect(HEADER).toMatch(/\[&>\*\]:justify-center/);
    expect(HEADER).toMatch(/sm:\[&>\*\]:min-h-0/);
  });
});

describe("AppSidebar — drawer off-canvas < lg", () => {
  it("consomme mobileNav (isOpen/close) et useIsBelowLg", () => {
    expect(SIDEBAR).toMatch(/useMobileNav\(\)/);
    expect(SIDEBAR).toMatch(/useIsBelowLg\(\)/);
    expect(SIDEBAR).toMatch(/isOpen:\s*drawerOpen/);
    expect(SIDEBAR).toMatch(/close:\s*closeDrawer/);
  });

  it("drawer fixe hors-flux sur mobile (!fixed), sticky sur desktop (lg:!sticky)", () => {
    expect(SIDEBAR).toMatch(/!fixed/);
    expect(SIDEBAR).toMatch(/lg:!sticky/);
    expect(SIDEBAR).toMatch(/inset-y-0 left-0/);
  });

  it("translate selon drawerOpen + reset desktop", () => {
    // Ouvert = translate-x-0 ; fermé = décalé au-delà de 100% (+2rem) pour
    // sortir l'ombre .precision-card de l'écran (cf. fix drawer responsive).
    expect(SIDEBAR).toMatch(/drawerOpen\s*[\s\S]{0,40}\?\s*"translate-x-0/);
    expect(SIDEBAR).toMatch(/-translate-x-\[calc\(100%_\+_2rem\)\]/);
    expect(SIDEBAR).toMatch(/lg:!translate-x-0/);
  });

  it("transition fluide + respect prefers-reduced-motion", () => {
    expect(SIDEBAR).toMatch(/transition-transform/);
    expect(SIDEBAR).toMatch(/motion-reduce:transition-none/);
  });

  it("z-index drawer (z-[100]) au-dessus du backdrop (z-[90] lg:hidden), tous deux au-dessus du header (z-50)", () => {
    expect(SIDEBAR).toMatch(/z-\[100\]/);
    expect(SIDEBAR).toMatch(/z-\[90\] bg-black\/50 lg:hidden/);
  });

  it("backdrop rendu seulement quand drawerOpen, cliquable pour fermer", () => {
    expect(SIDEBAR).toMatch(/drawerOpen \?\s*\(/);
    expect(SIDEBAR).toMatch(/onClick=\{closeDrawer\}/);
  });

  it("bug1 — le bouton X (Fermer) est câblé sur closeDrawer, touch target 44px", () => {
    // Le X portait un onClick fonctionnel mais était obstrué (stacking) :
    // la ligne du bouton + le bouton sont élevés en z-10, drawer en z-[100].
    expect(SIDEBAR).toMatch(
      /onClick=\{closeDrawer\}[\s\S]{0,200}h-11 w-11[\s\S]{0,200}aria-label="Fermer le menu"/
    );
  });

  it("ferme le drawer au changement de route (effet sur pathname)", () => {
    expect(SIDEBAR).toMatch(/closeDrawer\(\);[\s\S]{0,160}\}, \[pathname\]\)/);
  });

  it("ignore le collapsed desktop en mode drawer (effectiveCollapsed)", () => {
    expect(SIDEBAR).toMatch(/effectiveCollapsed\s*=\s*isBelowLg\s*\?\s*false\s*:\s*collapsed/);
  });

  it("bouton fermer (X) mobile lg:hidden, bouton replier desktop lg:inline-flex", () => {
    expect(SIDEBAR).toMatch(/aria-label="Fermer le menu"/);
    expect(SIDEBAR).toMatch(/lg:inline-flex/);
  });

  it("navigation depuis un item ferme le drawer (navigateAndClose)", () => {
    expect(SIDEBAR).toMatch(/const navigateAndClose/);
    expect(SIDEBAR).toMatch(/navigateAndClose\(item\.href\)/);
  });
});
