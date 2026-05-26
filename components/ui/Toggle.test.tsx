// File: components/ui/Toggle.test.tsx
// Role: verrouille le composant switch réutilisable (Lot 2 responsive).
// Rendu réel via renderToStaticMarkup (env node, pas de jsdom) pour vérifier
// que le rond reste contraint dans le rail + tests structurels des classes
// clés (translate borné, flex-shrink-0, touch target 44px).

import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Toggle } from "@/components/ui/Toggle";

const SRC = readFileSync(
  path.resolve(__dirname, "Toggle.tsx"),
  "utf8"
);

describe("Toggle — switch réutilisable", () => {
  it("rend un role=switch avec aria-checked reflétant l'état", () => {
    const off = renderToStaticMarkup(
      createElement(Toggle, { checked: false, onChange: () => {}, ariaLabel: "x" })
    );
    const on = renderToStaticMarkup(
      createElement(Toggle, { checked: true, onChange: () => {}, ariaLabel: "x" })
    );
    expect(off).toContain('role="switch"');
    expect(off).toContain('aria-checked="false"');
    expect(on).toContain('aria-checked="true"');
  });

  it("le rond se déplace via translate borné (DANS le rail) : translate-x-1 ↔ translate-x-5", () => {
    const off = renderToStaticMarkup(
      createElement(Toggle, { checked: false, onChange: () => {}, ariaLabel: "x" })
    );
    const on = renderToStaticMarkup(
      createElement(Toggle, { checked: true, onChange: () => {}, ariaLabel: "x" })
    );
    expect(off).toContain("translate-x-1");
    expect(on).toContain("translate-x-5");
  });

  it("rail compact (h-6 w-11) + rond h-4 w-4 qui tient dedans", () => {
    expect(SRC).toMatch(/h-6 w-11 items-center rounded-full/);
    expect(SRC).toMatch(/h-4 w-4 transform rounded-full/);
  });

  it("ne se déforme pas quand le label est long (flex-shrink-0)", () => {
    expect(SRC).toMatch(/flex-shrink-0/);
  });

  it("zone tactile >= 44px (h-11) autour du rail", () => {
    expect(SRC).toMatch(/inline-flex h-11 flex-shrink-0 items-center/);
  });

  it("respecte prefers-reduced-motion", () => {
    expect(SRC).toMatch(/motion-reduce:transition-none/);
  });
});

describe("SettingsView — utilise le Toggle centralisé", () => {
  const SETTINGS = readFileSync(
    path.resolve(__dirname, "..", "settings", "SettingsView.tsx"),
    "utf8"
  );
  it("importe et rend <Toggle> (plus de switch inline)", () => {
    expect(SETTINGS).toMatch(/import \{ Toggle \} from "@\/components\/ui\/Toggle"/);
    expect(SETTINGS).toMatch(/<Toggle checked=\{checked\} onChange=\{onChange\}/);
    expect(SETTINGS).not.toMatch(/absolute top-1 h-4 w-4 rounded-full bg-white transition-all/);
  });
});
