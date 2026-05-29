// File: components/auth/activationEmail.test.tsx
// Tests structurels (lecture source) du parcours d'activation par invitation :
//  - Bug 1 : envoi du mail de vérif à l'activation + écran dédié, plus de
//    connexion directe au cockpit.
//  - Bug 2 : le formulaire de login conserve email + mdp après erreur.
//  - Bug 3 : bouton « Renvoyer le mail » (login + écran post-activation).
// Composants non montables en env node (Firebase / next-navigation) → on
// verrouille le câblage clé. La logique pure du renvoi a son test unitaire
// dédié (lib/auth/resendVerification.test.ts).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const ACTIVATE = read("components/auth/ActivateView.tsx");
const LOGIN = read("components/auth/VyzorLoginPage.tsx");
const EMAIL_TO_CONFIRM = read("components/auth/EmailToConfirmView.tsx");
const EMAIL_TO_CONFIRM_PAGE = read("app/email-a-confirmer/page.tsx");
const ROUTES = read("lib/config/routes.ts");

describe("Bug 1 — mail de vérif à l'activation + écran dédié", () => {
  it("ActivateView envoie le mail via /api/auth/send-verification après acceptation", () => {
    expect(ACTIVATE).toMatch(/\/api\/auth\/send-verification/);
  });

  it("ActivateView redirige vers l'écran dédié, PAS vers le cockpit", () => {
    expect(ACTIVATE).toMatch(/EMAIL_TO_CONFIRM/);
    // Plus de routage direct vers le dashboard via resolvePostAuthDestination.
    expect(ACTIVATE).not.toMatch(/resolvePostAuthDestination/);
  });

  it("la route EMAIL_TO_CONFIRM est déclarée et distincte de /verify-email", () => {
    expect(ROUTES).toMatch(/EMAIL_TO_CONFIRM:\s*"\/email-a-confirmer"/);
  });

  it("l'écran dédié explique l'activation et l'email à confirmer", () => {
    expect(EMAIL_TO_CONFIRM).toMatch(/Compte activé/i);
    expect(EMAIL_TO_CONFIRM).toMatch(/email de confirmation/i);
  });

  it("la page /email-a-confirmer lit ?email pour personnaliser le message", () => {
    expect(EMAIL_TO_CONFIRM_PAGE).toMatch(/searchParams/);
    expect(EMAIL_TO_CONFIRM_PAGE).toMatch(/email/);
  });
});

describe("Bug 2 — le formulaire de login ne s'efface plus", () => {
  it("un brouillon module survit au remontage (loginDraft)", () => {
    expect(LOGIN).toMatch(/loginDraft/);
  });

  it("les champs écrivent le brouillon via updateEmail/updatePassword", () => {
    expect(LOGIN).toMatch(/updateEmail/);
    expect(LOGIN).toMatch(/updatePassword/);
    expect(LOGIN).toMatch(/onChange=\{\(e\) => updateEmail/);
    expect(LOGIN).toMatch(/onChange=\{\(e\) => updatePassword/);
  });

  it("l'erreur est aussi persistée dans le brouillon (survit au remontage)", () => {
    expect(LOGIN).toMatch(/setLoginError/);
    expect(LOGIN).toMatch(/loginDraft\.error/);
  });

  it("le brouillon est purgé sur connexion réussie", () => {
    expect(LOGIN).toMatch(/loginDraft\.password = ""/);
  });
});

describe("Bug 3 — bouton « Renvoyer le mail »", () => {
  it("login affiche le renvoi uniquement sur email non vérifié", () => {
    expect(LOGIN).toMatch(/showResend\s*=\s*errorCode === "auth\/email-not-verified"/);
  });

  it("login renvoie via resendVerificationWithCredentials (ré-auth, pas d'énumération)", () => {
    expect(LOGIN).toMatch(/resendVerificationWithCredentials/);
  });

  it("login applique un cooldown anti-spam", () => {
    expect(LOGIN).toMatch(/resendCooldown/);
  });

  it("l'écran post-activation renvoie via resendVerificationAuthenticated + cooldown", () => {
    expect(EMAIL_TO_CONFIRM).toMatch(/resendVerificationAuthenticated/);
    expect(EMAIL_TO_CONFIRM).toMatch(/cooldown/i);
  });
});
