// File: components/cabinet/CompanySelector.cockpitRoute.test.ts
// FIX_TFT_MAPPING_ET_NAV (Correction 2) — verrouille la liste des routes
// considérées comme "cockpit" : le changement d'entreprise depuis une de ces
// pages doit RESTER sur la page, pas rediriger vers /synthese.
import { describe, expect, it } from "vitest";
import { isCockpitRoute, COCKPIT_ROUTE_PREFIXES } from "./cockpitRoute";

describe("isCockpitRoute — pages où le switch entreprise doit rester sur place", () => {
  for (const route of [
    "/documents",
    "/synthese",
    "/etats-financiers/bilan",
    "/etats-financiers/compte-de-resultat",
    "/etats-financiers/tft",
    "/analysis",
    "/analysis/123",
    "/assistant-ia",
    "/upload",
    "/upload/manual",
    "/budget",
    "/budget/import",
    "/tresorerie",
    "/settings",
    "/account",
  ]) {
    it(`reconnaît "${route}" comme cockpit`, () => {
      expect(isCockpitRoute(route)).toBe(true);
    });
  }
});

describe("isCockpitRoute — pages HORS cockpit (flow d'entrée dossier conservé)", () => {
  for (const route of [
    "/cabinet/portefeuille",
    "/cabinet/dossier/abc",
    "/cabinet/onboarding/picker",
    "/cabinet/setup",
    "/login",
    "/register",
    "/forgot-password",
    "/pricing",
    "/mentions-legales",
    "/",
  ]) {
    it(`reconnaît "${route}" hors cockpit`, () => {
      expect(isCockpitRoute(route)).toBe(false);
    });
  }
});

describe("COCKPIT_ROUTE_PREFIXES — la liste reste explicite", () => {
  it("contient les 10 préfixes attendus (pas de fuite)", () => {
    expect(COCKPIT_ROUTE_PREFIXES).toEqual([
      "/synthese",
      "/analysis",
      "/documents",
      "/etats-financiers",
      "/assistant-ia",
      "/upload",
      "/budget",
      "/tresorerie",
      "/settings",
      "/account",
    ]);
  });
});
