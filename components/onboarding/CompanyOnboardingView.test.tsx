// File: components/onboarding/CompanyOnboardingView.test.tsx
// Role: tests de rendu du composant d'onboarding première Company.
//
// Stratégie : renderToStaticMarkup (cohérent avec AuthGate.test.tsx — pas
// de jsdom configuré côté vitest). Les interactions clavier/click ne sont
// pas testables ici ; on couvre :
//   - le rendu SSR : champs, boutons, libellés essentiels
//   - les attributs d'accessibilité des cartes de choix
//
// La logique d'appel HTTP /api/companies/create est couverte par
// app/api/companies/create/route.test.ts. Le flow de redirection
// (router.push après création) est trivial et déclenché par un onClick —
// non couvert ici en l'absence de DOM.

import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CompanyOnboardingView } from "@/components/onboarding/CompanyOnboardingView";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/services/auth", () => ({
  firebaseAuthGateway: {
    getIdToken: vi.fn(async () => "fake-token"),
  },
}));

describe("CompanyOnboardingView", () => {
  it("affiche le titre de bienvenue", () => {
    const html = renderToStaticMarkup(<CompanyOnboardingView />);
    expect(html).toMatch(/Bienvenue sur Vyzor/i);
    expect(html).toMatch(/créons votre espace/i);
  });

  it("affiche le champ nom d'entreprise (obligatoire)", () => {
    const html = renderToStaticMarkup(<CompanyOnboardingView />);
    expect(html).toContain('id="companyName"');
    expect(html).toMatch(/Nom de votre entreprise/i);
  });

  it("affiche le champ SIREN (optionnel)", () => {
    const html = renderToStaticMarkup(<CompanyOnboardingView />);
    expect(html).toContain('id="siren"');
    expect(html).toMatch(/SIREN/i);
    expect(html).toMatch(/optionnel/i);
  });

  it("propose les 2 choix d'apport de données (import / manuel)", () => {
    const html = renderToStaticMarkup(<CompanyOnboardingView />);
    expect(html).toMatch(/Importer un bilan/i);
    expect(html).toMatch(/Saisir manuellement/i);
    // Les boutons sont accessibles via aria-label
    expect(html).toContain('aria-label="Importer un bilan PDF Excel ou FEC"');
    expect(html).toContain('aria-label="Saisir manuellement les postes clés"');
  });

  it("le bouton de soumission est désactivé tant que le nom est vide", () => {
    const html = renderToStaticMarkup(<CompanyOnboardingView />);
    // bouton "Continuer" + disabled lorsque companyName est vide à l'init
    expect(html).toMatch(/Continuer/);
    expect(html).toMatch(/disabled=""/);
  });

  it("'import' est sélectionné par défaut (aria-pressed=true sur la 1re carte)", () => {
    const html = renderToStaticMarkup(<CompanyOnboardingView />);
    // L'option Import est cochée à l'init via aria-pressed
    expect(html).toMatch(/Importer un bilan PDF Excel ou FEC[^<]*"[^<]*aria-pressed="true"|aria-pressed="true"[^<]*Importer un bilan/i);
  });
});
