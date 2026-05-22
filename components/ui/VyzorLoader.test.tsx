// File: components/ui/VyzorLoader.test.tsx
// Role: tests SSR du composant VyzorLoader (loader "marque" Vyzor).
//
// Cohérent avec AuthGate.test.tsx — renderToStaticMarkup, pas de jsdom.
// On vérifie : présence du logo, du rôle a11y, du message optionnel,
// et de la keyframe d'animation.

import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { VyzorLoader } from "@/components/ui/VyzorLoader";

describe("VyzorLoader", () => {
  it("rend le logo Vyzor (LogoV3.png) avec alt accessible", () => {
    const html = renderToStaticMarkup(<VyzorLoader />);
    expect(html).toMatch(/LogoV3\.png/);
    expect(html).toMatch(/alt="Logo Vyzor"/);
  });

  it("expose role=status + aria-live=polite + aria-label par défaut 'Chargement'", () => {
    const html = renderToStaticMarkup(<VyzorLoader />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="Chargement"');
  });

  it("affiche un message optionnel sous le logo", () => {
    const html = renderToStaticMarkup(<VyzorLoader message="Préparation…" />);
    expect(html).toContain("Préparation…");
    // Le message est aussi repris comme aria-label.
    expect(html).toContain('aria-label="Préparation…"');
  });

  it("n'affiche PAS de texte si message est absent", () => {
    const html = renderToStaticMarkup(<VyzorLoader />);
    // Pas de balise <p> de texte (la balise pour le message).
    expect(html).not.toMatch(/<p[^>]*>Chargement<\/p>/);
  });

  it("plein écran par défaut (min-h-screen)", () => {
    const html = renderToStaticMarkup(<VyzorLoader />);
    expect(html).toMatch(/min-h-screen/);
  });

  it("fullScreen={false} → min-h-[40vh] (mode inline conteneur)", () => {
    const html = renderToStaticMarkup(<VyzorLoader fullScreen={false} />);
    expect(html).toMatch(/min-h-\[40vh\]/);
    expect(html).not.toMatch(/min-h-screen/);
  });

  it("contient la keyframe d'animation + le respect de prefers-reduced-motion", () => {
    const html = renderToStaticMarkup(<VyzorLoader />);
    expect(html).toContain("@keyframes vyzor-loader-pulse");
    expect(html).toContain("ease-in-out");
    expect(html).toContain("infinite");
    expect(html).toMatch(/prefers-reduced-motion:\s*reduce/);
    // En reduced-motion → animation: none (logo stable, opacité 1)
    expect(html).toMatch(/animation:\s*none/);
  });

  it("fond cohérent avec la DA (var(--app-bg))", () => {
    const html = renderToStaticMarkup(<VyzorLoader />);
    expect(html).toMatch(/background-color:\s*var\(--app-bg\)/);
  });
});
