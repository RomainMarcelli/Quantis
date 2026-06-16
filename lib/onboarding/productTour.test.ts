import { describe, expect, it } from "vitest";
import {
  ANONYMOUS_TOUR_STEPS,
  CABINET_TOUR_STEPS,
  COMPANY_TOUR_STEPS,
  getAuthenticatedTourSteps,
  getProductTourSteps,
  getTourStepIds,
} from "@/lib/onboarding/productTour";
import type { ProductTourStep } from "@/types/onboarding";

function expectUniqueIds(steps: ProductTourStep[]) {
  const ids = steps.map((s) => s.id);
  expect(new Set(ids).size).toBe(ids.length);
}

function expectWelcomeAndFinal(steps: ProductTourStep[]) {
  expect(steps.length).toBeGreaterThan(0);
  expect(steps[0].id).toBe("tour-welcome");
  expect(steps[steps.length - 1].id).toBe("tour-final");
}

describe("productTour — API par audience", () => {
  it("retourne le flux dirigeant par défaut pour l'audience authentifiée", () => {
    const steps = getProductTourSteps("authenticated");
    const ids = getTourStepIds("authenticated");

    expectWelcomeAndFinal(steps);
    expect(new Set(ids).size).toBe(ids.length);
    expect(steps).toBe(COMPANY_TOUR_STEPS);
  });

  it("expose des étapes anonymes valides (route + cible + titre + description)", () => {
    const steps = getProductTourSteps("anonymous");

    expect(steps).toBe(ANONYMOUS_TOUR_STEPS);
    expect(steps.length).toBeGreaterThan(0);
    steps.forEach((step) => {
      expect(step.route.length).toBeGreaterThan(0);
      expect(step.targetId.length).toBeGreaterThan(0);
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.description.length).toBeGreaterThan(0);
    });
  });
});

describe("productTour — flux anonyme (inscription → connexion)", () => {
  it("démarre sur la home et couvre inscription puis connexion", () => {
    expectUniqueIds(ANONYMOUS_TOUR_STEPS);
    expect(ANONYMOUS_TOUR_STEPS[0].route).toBe("/");

    const ids = ANONYMOUS_TOUR_STEPS.map((s) => s.id);
    expect(ids).toContain("tour-signup-firm");
    expect(ids).toContain("tour-signup-submit");
    expect(ids).toContain("tour-login");

    // L'étape de validation pointe sur le bouton d'inscription réel.
    const submit = ANONYMOUS_TOUR_STEPS.find((s) => s.id === "tour-signup-submit");
    expect(submit?.route).toBe("/register");
    expect(submit?.targetId).toBe("signup-submit");

    // L'étape de connexion pointe sur /login.
    const login = ANONYMOUS_TOUR_STEPS.find((s) => s.id === "tour-login");
    expect(login?.route).toBe("/login");
    expect(login?.targetId).toBe("login-submit");
  });

  it("inclut les étapes email, mot de passe et CGU, ancrées sur les bons champs", () => {
    const ids = ANONYMOUS_TOUR_STEPS.map((s) => s.id);
    expect(ids).toContain("tour-signup-email");
    expect(ids).toContain("tour-signup-password");
    expect(ids).toContain("tour-signup-cgu");

    const email = ANONYMOUS_TOUR_STEPS.find((s) => s.id === "tour-signup-email");
    const password = ANONYMOUS_TOUR_STEPS.find((s) => s.id === "tour-signup-password");
    const cgu = ANONYMOUS_TOUR_STEPS.find((s) => s.id === "tour-signup-cgu");
    expect(email?.targetId).toBe("signup-email");
    expect(password?.targetId).toBe("signup-password");
    expect(cgu?.targetId).toBe("signup-cgu");
  });

  it("bloque email/mot de passe invalides via validate() (message non vide)", () => {
    // En env node (sans DOM), le champ lu est vide → la validation doit refuser
    // l'avancement en renvoyant un message (preuve du câblage bloquant).
    const email = ANONYMOUS_TOUR_STEPS.find((s) => s.id === "tour-signup-email");
    const password = ANONYMOUS_TOUR_STEPS.find((s) => s.id === "tour-signup-password");
    expect(typeof email?.validate).toBe("function");
    expect(typeof password?.validate).toBe("function");
    expect(email?.validate?.()).toMatch(/email/i);
    expect(password?.validate?.()).toMatch(/mot de passe/i);
  });
});

describe("productTour — résolution par type de compte", () => {
  it("renvoie le flux cabinet pour firm_member (et l'inconnu)", () => {
    expect(getAuthenticatedTourSteps("cabinet")).toBe(CABINET_TOUR_STEPS);
  });

  it("renvoie le flux dirigeant pour company_owner", () => {
    expect(getAuthenticatedTourSteps("company")).toBe(COMPANY_TOUR_STEPS);
  });

  it("le flux cabinet commence par bienvenue, finit par final, ids uniques", () => {
    expectWelcomeAndFinal(CABINET_TOUR_STEPS);
    expectUniqueIds(CABINET_TOUR_STEPS);
  });

  it("le flux dirigeant commence par bienvenue, finit par final, ids uniques", () => {
    expectWelcomeAndFinal(COMPANY_TOUR_STEPS);
    expectUniqueIds(COMPANY_TOUR_STEPS);
  });

  it("le flux cabinet contient l'étape d'import (ajouter une entreprise)", () => {
    const importStep = CABINET_TOUR_STEPS.find((s) => s.id === "tour-cabinet-add-company");
    expect(importStep?.route).toBe("/cabinet/entreprises/ajouter");
    expect(importStep?.targetId).toBe("add-company-sources");
  });

  it("le flux dirigeant démarre sur le cockpit /synthese", () => {
    expect(COMPANY_TOUR_STEPS[0].route).toBe("/synthese");
  });

  it("le flux cabinet démarre sur le portefeuille", () => {
    expect(CABINET_TOUR_STEPS[0].route).toBe("/cabinet/portefeuille");
  });
});

describe("productTour — robustesse des étapes", () => {
  it("chaque étape a une cible, un titre et une description non vides", () => {
    for (const steps of [ANONYMOUS_TOUR_STEPS, CABINET_TOUR_STEPS, COMPANY_TOUR_STEPS]) {
      steps.forEach((step) => {
        expect(step.targetId.length).toBeGreaterThan(0);
        expect(step.title.length).toBeGreaterThan(0);
        expect(step.description.length).toBeGreaterThan(0);
      });
    }
  });

  it("les flux authentifiés s'ouvrent et se ferment sur un écran centré", () => {
    // Bienvenue + fin sont centrées (aucune cible DOM requise par le moteur).
    for (const steps of [CABINET_TOUR_STEPS, COMPANY_TOUR_STEPS]) {
      expect(steps[0].preferredPlacement).toBe("center");
      expect(steps[steps.length - 1].preferredPlacement).toBe("center");
    }
    // Le flux anonyme s'ouvre centré (bienvenue) mais se termine sur la connexion.
    expect(ANONYMOUS_TOUR_STEPS[0].preferredPlacement).toBe("center");
  });
});
