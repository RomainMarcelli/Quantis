// File: components/ui/VyzorLoader.structural.test.tsx
// Tests structurels (env node, sans jsdom — convention repo) qui valident
// le contenu source de VyzorLoader et son câblage sur AuthGate /
// ActivateView / VerifyEmailView / FinancialStatementsView
// (cf. BATCH_SYNC_LOADER_QUALITY §2).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

const LOADER = read("components/ui/VyzorLoader.tsx");

describe("VyzorLoader — direction artistique et accessibilité", () => {
  it("n'utilise QUE des tokens DA (--app-*) — aucune couleur en dur (hex, rgb)", () => {
    // Les seuls hex acceptables seraient dans des commentaires — on tolère
    // les pourcentages d'opacité dans rgb(var(--app-*-rgb) / X%) et les
    // styles de keyframes.
    const hexColors = LOADER.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(hexColors).toEqual([]);
    // rgb(...) bruts (sans var()) interdits
    const rawRgb = LOADER.match(/rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+/g) ?? [];
    expect(rawRgb).toEqual([]);
  });

  it("utilise le token gold pour l'anneau (--app-brand-gold-deep)", () => {
    expect(LOADER).toContain("--app-brand-gold-deep");
  });

  it("expose role=status + aria-live=polite (accessibilité screen reader)", () => {
    expect(LOADER).toContain('role="status"');
    expect(LOADER).toContain('aria-live="polite"');
  });

  it("expose un aria-label dérivé du message", () => {
    expect(LOADER).toContain('aria-label={message');
  });

  it("respecte prefers-reduced-motion (couper l'animation)", () => {
    // CSS media query qui désactive l'animation
    expect(LOADER).toContain("prefers-reduced-motion");
    expect(LOADER).toMatch(/animation:\s*none/);
    // Et fallback pulse via motion-reduce:animate-pulse Tailwind
    expect(LOADER).toContain("motion-reduce:animate-pulse");
  });

  it("expose les deux variantes fullscreen + inline", () => {
    expect(LOADER).toContain('"fullscreen"');
    expect(LOADER).toContain('"inline"');
    // Variant fullscreen → min-h-screen + grid place-items-center
    expect(LOADER).toContain("min-h-screen");
    expect(LOADER).toContain("place-items-center");
  });

  it("pas d'emoji dans le composant (convention DA)", () => {
    // Émojis communs interdits par convention (cf. SKILL.md frontend).
    const emoji = LOADER.match(/[\u{1F300}-\u{1FAFF}]/u);
    expect(emoji).toBeNull();
  });
});

describe("Câblage VyzorLoader dans les écrans de chargement", () => {
  it("AuthGate utilise VyzorLoader variant fullscreen (plus de paragraphe brut)", () => {
    const src = read("components/auth/AuthGate.tsx");
    expect(src).toContain('from "@/components/ui/VyzorLoader"');
    expect(src).toContain('<VyzorLoader variant="fullscreen"');
    // L'ancien paragraphe brut a disparu
    expect(src).not.toContain('text-sm text-white/70">Chargement de la session');
  });

  it("ActivateView utilise VyzorLoader inline (loader d'activation plus figé)", () => {
    const src = read("components/auth/ActivateView.tsx");
    expect(src).toContain('from "@/components/ui/VyzorLoader"');
    expect(src).toMatch(/<VyzorLoader variant="inline" message="Activation en cours…"/);
  });

  it("VerifyEmailView utilise VyzorLoader inline", () => {
    const src = read("components/auth/VerifyEmailView.tsx");
    expect(src).toContain('from "@/components/ui/VyzorLoader"');
    expect(src).toMatch(/<VyzorLoader variant="inline" message="Vérification de votre email…"/);
  });

  it("FinancialStatementsView remplace le texte brut par VyzorLoader", () => {
    const src = read("components/financials/FinancialStatementsView.tsx");
    expect(src).toContain('from "@/components/ui/VyzorLoader"');
    expect(src).toMatch(/<VyzorLoader variant="inline" message="Chargement de votre analyse…"/);
  });
});
