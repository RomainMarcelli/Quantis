// File: lib/auth/postAuthRouter.test.ts
// Phase 1 (refonte onboarding) — TDD du routeur unique (O2).
// Couvre TOUTES les combinaisons { authed, accountType, onboardingComplete }
// → destination déterministe, et l'invariant : JAMAIS /onboarding (O1).

import { describe, expect, it } from "vitest";
import { resolvePostAuthDestination } from "@/lib/auth/postAuthRouter";
import { ROUTES } from "@/lib/config/routes";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

const FM = ACCOUNT_TYPES.FIRM_MEMBER;
const CO = ACCOUNT_TYPES.COMPANY_OWNER;

describe("resolvePostAuthDestination — routeur unique post-auth", () => {
  // ── Non authentifié → page d'accès (jamais le carrefour) ──────────────
  it("non authentifié → page d'accès / (peu importe le reste)", () => {
    for (const accountType of [FM, CO, null] as const) {
      for (const onboardingComplete of [true, false]) {
        expect(
          resolvePostAuthDestination({ authed: false, accountType, onboardingComplete }),
        ).toBe(ROUTES.HOME);
      }
    }
  });

  // ── Cabinet (firm_member) ─────────────────────────────────────────────
  it("firm_member + onboarding complet + AUCUNE analyse → portefeuille", () => {
    expect(
      resolvePostAuthDestination({ authed: true, accountType: FM, onboardingComplete: true }),
    ).toBe(ROUTES.CABINET_PORTFOLIO);
  });

  it("firm_member + onboarding incomplet → portefeuille (connexion Pennylane = in-app)", () => {
    expect(
      resolvePostAuthDestination({ authed: true, accountType: FM, onboardingComplete: false }),
    ).toBe(ROUTES.CABINET_PORTFOLIO);
  });

  it("firm_member + firmRecentCompanyId fourni → /synthese (skip portefeuille)", () => {
    expect(
      resolvePostAuthDestination({
        authed: true,
        accountType: FM,
        onboardingComplete: true,
        firmRecentCompanyId: "co-abc",
      }),
    ).toBe(ROUTES.SYNTHESE);
  });

  it("firm_member + firmRecentCompanyId null/undefined → portefeuille", () => {
    expect(
      resolvePostAuthDestination({
        authed: true,
        accountType: FM,
        onboardingComplete: true,
        firmRecentCompanyId: null,
      }),
    ).toBe(ROUTES.CABINET_PORTFOLIO);
    expect(
      resolvePostAuthDestination({
        authed: true,
        accountType: FM,
        onboardingComplete: true,
        firmRecentCompanyId: undefined,
      }),
    ).toBe(ROUTES.CABINET_PORTFOLIO);
  });

  it("firm_member + firmRecentCompanyId chaîne vide → portefeuille (sécurité)", () => {
    expect(
      resolvePostAuthDestination({
        authed: true,
        accountType: FM,
        onboardingComplete: true,
        firmRecentCompanyId: "",
      }),
    ).toBe(ROUTES.CABINET_PORTFOLIO);
  });

  it("company_owner : firmRecentCompanyId est ignoré (sécurité multi-tenant)", () => {
    // Un company_owner ne doit jamais être routé via firmRecentCompanyId,
    // ce champ ne le concerne pas. /synthese reste la destination par défaut.
    expect(
      resolvePostAuthDestination({
        authed: true,
        accountType: CO,
        onboardingComplete: true,
        firmRecentCompanyId: "co-other",
      }),
    ).toBe(ROUTES.SYNTHESE);
  });

  // ── Entreprise (company_owner) ────────────────────────────────────────
  it("company_owner → cockpit de sa company (synthèse), quel que soit onboardingComplete", () => {
    for (const onboardingComplete of [true, false]) {
      expect(
        resolvePostAuthDestination({ authed: true, accountType: CO, onboardingComplete }),
      ).toBe(ROUTES.SYNTHESE);
    }
  });

  // ── Authentifié sans accountType résolu (état dégradé) ────────────────
  it("authentifié + accountType null → reprise onboarding cabinet (self-signup = cabinet), jamais /onboarding", () => {
    for (const onboardingComplete of [true, false]) {
      const dest = resolvePostAuthDestination({
        authed: true,
        accountType: null,
        onboardingComplete,
      });
      expect(dest).toBe(ROUTES.CABINET_SETUP);
    }
  });

  // ── Invariant central : aucune combinaison ne mène au carrefour ───────
  it("INVARIANT — aucune combinaison ne renvoie vers /onboarding", () => {
    for (const authed of [true, false]) {
      for (const accountType of [FM, CO, null] as const) {
        for (const onboardingComplete of [true, false]) {
          const dest = resolvePostAuthDestination({ authed, accountType, onboardingComplete });
          expect(dest).not.toBe(ROUTES.ONBOARDING);
          expect(dest).not.toBe("/onboarding");
        }
      }
    }
  });
});
