// File: components/cabinet/daCabinetLogo.test.tsx
// Role: tests structurels (lecture source) des améliorations DA cabinet/ajout +
// auth (DA_CABINET_AJOUT_LOGO). Ces composants ne sont pas montables en env node
// (Firebase + next/navigation) → on verrouille le câblage clé par lecture du
// fichier source, comme navResponsive.test.tsx.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const ADD = read("components/cabinet/AddCompanyView.tsx");
const MANUAL = read("components/cabinet/AddCompanyManualView.tsx");
const TABLE = read("components/cabinet/PortfolioTable.tsx");
const TOOLTIP = read("components/ui/Tooltip.tsx");
const AUTH = read("components/auth/authChrome.tsx");
const GLOBALS = read("app/globals.css");

describe("Tâche 1 — AddCompanyView : emojis → icônes lucide", () => {
  it("importe des icônes lucide pour les sources", () => {
    expect(ADD).toMatch(/from "lucide-react"/);
    for (const icon of ["Plug", "KeyRound", "FileText", "FileSpreadsheet", "Database", "Clock"]) {
      expect(ADD).toContain(icon);
    }
  });

  it("résout l'icône par provider et ne rend plus l'emoji {source.icon}", () => {
    expect(ADD).toMatch(/function sourceIcon\(provider: string\): LucideIcon/);
    expect(ADD).toMatch(/<Icon className/);
    expect(ADD).not.toMatch(/\{source\.icon\}/);
  });

  it("touch target ≥ 44px sur les cartes source", () => {
    expect(ADD).toMatch(/min-h-\[44px\]/);
  });
});

describe("Tâche 2 — selects lisibles (options DA)", () => {
  it("règle globale option (dark + light) dans globals.css", () => {
    expect(GLOBALS).toMatch(/\noption\s*\{[\s\S]*background-color:\s*#111622[\s\S]*color:\s*#f4f7fb/);
    expect(GLOBALS).toMatch(/:root\[data-theme="light"\] option\s*\{[\s\S]*#ffffff/);
  });

  it("AddCompanyManualView applique OPTION_STYLE (fond DA) à toutes les options", () => {
    expect(MANUAL).toMatch(/const OPTION_STYLE: React\.CSSProperties/);
    expect(MANUAL).toMatch(/backgroundColor:\s*"var\(--app-card-bg\)"/);
    // plus aucune <option> sans style explicite
    expect(MANUAL).not.toMatch(/<option value="">—<\/option>/);
    expect(MANUAL).toMatch(/<option value="" style=\{OPTION_STYLE\}>/);
  });
});

describe("Tâche 3 — DA manuel : touch targets 44px", () => {
  it("inputs/selects à minHeight 44", () => {
    expect(MANUAL).toMatch(/minHeight:\s*44/);
  });
});

describe("Tâche 4 — tooltips portefeuille", () => {
  it("composant Tooltip réutilisable : role=tooltip + portal + fond opaque DA", () => {
    expect(TOOLTIP).toMatch(/role="tooltip"/);
    expect(TOOLTIP).toMatch(/createPortal/);
    expect(TOOLTIP).toMatch(/var\(--app-card-bg\)/);
  });

  it("PortfolioTable utilise Tooltip sur l'alerte + actions (inviter/cockpit)", () => {
    expect(TABLE).toMatch(/import \{ Tooltip \} from "@\/components\/ui\/Tooltip"/);
    expect(TABLE).toMatch(/Inviter le dirigeant par e-mail/);
    expect(TABLE).toMatch(/Ouvrir le cockpit du dossier/);
    expect(TABLE).toMatch(/Profil incomplet — manque/);
  });

  it("boutons d'action ≥ 44px et aria-label conservés", () => {
    expect(TABLE).toMatch(/h-11 w-11/);
    expect(TABLE).toMatch(/aria-label="Inviter le dirigeant"/);
    expect(TABLE).toMatch(/aria-label="Ouvrir le cockpit"/);
  });
});

describe("Tâche 5 — logo auth correct", () => {
  it("AuthBrand rend le logo officiel (vyzor_ribbon_transparent.svg) via next/image", () => {
    expect(AUTH).toMatch(/import Image from "next\/image"/);
    expect(AUTH).toMatch(/\/images\/Logo\/vyzor_ribbon_transparent\.svg/);
  });

  it("l'ancien placeholder SVG (loupe générique) est retiré", () => {
    expect(AUTH).not.toMatch(/<circle cx="12" cy="12" r="9"/);
  });
});
