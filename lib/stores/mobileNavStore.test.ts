// File: lib/stores/mobileNavStore.test.ts
// Role: tests du store de navigation mobile.
//
// Env node (pas de jsdom) : on teste via renderToStaticMarkup le fallback
// no-op hors Provider (isOpen=false + fonctions appelables) et le fait que
// le Provider rend ses enfants. Les transitions d'état (open/close/toggle)
// dépendent d'interactions runtime — couvertes par la checklist manuelle.
//
// Fichier .ts (glob vitest `lib/**/*.test.ts`) → rendu via createElement.

import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MobileNavProvider,
  useMobileNav,
} from "@/lib/stores/mobileNavStore";

function Probe() {
  const { isOpen, open, close, toggle } = useMobileNav();
  const ok = [open, close, toggle].every((f) => typeof f === "function");
  return createElement("span", null, `open=${isOpen} fns=${ok}`);
}

describe("useMobileNav — fallback hors Provider", () => {
  it("retourne isOpen=false + des fonctions no-op appelables", () => {
    const html = renderToStaticMarkup(createElement(Probe));
    expect(html).toContain("open=false");
    expect(html).toContain("fns=true");
  });

  it("les no-op ne throwent pas quand appelées", () => {
    function Caller() {
      const { open, close, toggle } = useMobileNav();
      open();
      close();
      toggle();
      return createElement("span", null, "ok");
    }
    expect(() => renderToStaticMarkup(createElement(Caller))).not.toThrow();
  });
});

describe("MobileNavProvider", () => {
  it("rend ses enfants et fournit isOpen=false à l'init", () => {
    const html = renderToStaticMarkup(
      createElement(MobileNavProvider, null, createElement(Probe))
    );
    expect(html).toContain("open=false");
    expect(html).toContain("fns=true");
  });

  it("ne plante pas si plusieurs consumers sont montés", () => {
    const spy = vi.fn();
    function C() {
      useMobileNav();
      spy();
      return null;
    }
    expect(() =>
      renderToStaticMarkup(
        createElement(MobileNavProvider, null, createElement(C), createElement(C))
      )
    ).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
