// File: components/auth/signupVerifyBanner.test.tsx
// Tests structurels (lecture source) du parcours signup → bannière de
// vérification + blocage doublon d'invitation. Composants non montables en env
// node (Firebase / next-navigation) → on verrouille le câblage clé.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const SIGNUP = read("components/auth/VyzorSignupPage.tsx");
const LOGIN = read("components/auth/VyzorLoginPage.tsx");
const LOGIN_PAGE = read("app/login/page.tsx");
const INVITE_ROUTE = read("app/api/cabinet/invite/route.ts");
const PORTFOLIO = read("components/cabinet/FirmPortfolioView.tsx");

describe("Tâche 1 — bannière 'vérifie ta boîte mail' après signup", () => {
  it("le signup redirige vers /login avec ?verifyEmail=1", () => {
    expect(SIGNUP).toMatch(/\?verifyEmail=1/);
  });

  it("la route /login lit ?verifyEmail et passe justSignedUp au composant", () => {
    expect(LOGIN_PAGE).toMatch(/verifyEmail/);
    expect(LOGIN_PAGE).toMatch(/justSignedUp/);
  });

  it("VyzorLoginPage affiche la bannière sur justSignedUp OU email en attente", () => {
    expect(LOGIN).toMatch(/justSignedUp/);
    expect(LOGIN).toMatch(/showVerifyBanner/);
    expect(LOGIN).toMatch(/Vérifie ta boîte mail/i);
  });

  it("message d'erreur clair quand l'email n'est pas vérifié", () => {
    expect(LOGIN).toMatch(/auth\/email-not-verified/);
    expect(LOGIN).toMatch(/confirmer ton email/i);
  });
});

describe("Tâche 2 — blocage doublon d'email (UI modale)", () => {
  it("la route renvoie 409 + email_already_exists quand l'email existe", () => {
    expect(INVITE_ROUTE).toMatch(/getUserByEmail/);
    expect(INVITE_ROUTE).toMatch(/email_already_exists/);
    expect(INVITE_ROUTE).toMatch(/status:\s*409/);
    expect(INVITE_ROUTE).toMatch(/auth\/user-not-found/);
  });

  it("la modale d'invitation gère le 409 avec un message dédié", () => {
    expect(PORTFOLIO).toMatch(/res\.status === 409/);
    expect(PORTFOLIO).toMatch(/déjà utilisée par un compte existant/);
  });
});
