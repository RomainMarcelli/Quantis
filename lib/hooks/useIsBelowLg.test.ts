// File: lib/hooks/useIsBelowLg.test.ts
// Role: tests du hook useIsBelowLg.
//
// Env vitest = node (pas de jsdom) : useEffect ne s'exécute pas sous
// renderToStaticMarkup, on teste donc la valeur initiale SSR-safe (qui DOIT
// être déterministe = false) + la constante de media query. Le comportement
// matchMedia (mise à jour au resize) n'est pas testable sans DOM — couvert
// par la checklist de test manuel du rapport.
//
// Pas de JSX ici (fichier .ts pour matcher le glob vitest `lib/**/*.test.ts`)
// → on rend via React.createElement.

import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useIsBelowLg, BELOW_LG_QUERY } from "@/lib/hooks/useIsBelowLg";

function Probe() {
  const isBelowLg = useIsBelowLg();
  return createElement("span", null, isBelowLg ? "below" : "desktop");
}

describe("useIsBelowLg", () => {
  it("la media query cible bien < lg (max-width: 1023px)", () => {
    expect(BELOW_LG_QUERY).toBe("(max-width: 1023px)");
  });

  it("valeur initiale SSR-safe = false (desktop) — pas de mismatch d'hydratation", () => {
    const html = renderToStaticMarkup(createElement(Probe));
    expect(html).toContain("desktop");
    expect(html).not.toContain("below");
  });
});
