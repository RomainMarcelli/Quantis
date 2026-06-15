import { describe, expect, it } from "vitest";
import {
  PASSWORD_MIN_LENGTH,
  getPasswordRuleChecks,
  getPasswordValidationError,
  isPasswordCompliant,
  passwordStrengthLabel,
  validatePassword,
} from "@/lib/auth/passwordPolicy";

describe("password policy (standard fort 12+)", () => {
  it("impose 12 caractères minimum", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
  });

  it("marque chaque règle invalide pour un mot de passe vide", () => {
    const checks = getPasswordRuleChecks("");
    expect(checks.every((rule) => !rule.isValid)).toBe(true);

    const { valid, score, rules } = validatePassword("");
    expect(valid).toBe(false);
    expect(score).toBe(0);
    expect(rules).toEqual({
      minLength: false,
      upper: false,
      lower: false,
      digit: false,
      special: false,
    });
  });

  it("REJETTE un mot de passe faible (« Romain31 » : trop court + pas de spécial)", () => {
    const { valid, rules, score } = validatePassword("Romain31");
    expect(valid).toBe(false);
    expect(rules.minLength).toBe(false); // 8 < 12
    expect(rules.special).toBe(false);
    expect(rules.upper).toBe(true);
    expect(rules.lower).toBe(true);
    expect(rules.digit).toBe(true);
    expect(score).toBe(2); // 3 règles sur 5 → « Moyen »
    expect(passwordStrengthLabel(score)).toBe("Moyen");
    expect(isPasswordCompliant("Romain31")).toBe(false);
    expect(getPasswordValidationError("Romain31")).toBeDefined();
  });

  it("ACCEPTE un mot de passe conforme (12+, toutes les classes)", () => {
    const strong = "Vyzor#2026!!"; // 12 car. : maj, min, chiffre, spécial
    const { valid, score } = validatePassword(strong);
    expect(valid).toBe(true);
    expect(score).toBe(4);
    expect(passwordStrengthLabel(score)).toBe("Très fort");
    expect(isPasswordCompliant(strong)).toBe(true);
    expect(getPasswordValidationError(strong)).toBeUndefined();
    expect(getPasswordRuleChecks(strong).every((r) => r.isValid)).toBe(true);
  });

  it("retourne d'abord l'erreur de longueur pour un mot de passe trop court", () => {
    expect(getPasswordValidationError("Court1!")).toBe(
      `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`,
    );
  });

  it("score graduel : longueur seule (sans classes) reste faible", () => {
    // 12 minuscules : minLength + lower satisfaits (2/5) → score 1 « Faible ».
    const onlyLower = "abcdefghijkl";
    const { valid, score } = validatePassword(onlyLower);
    expect(valid).toBe(false);
    expect(score).toBe(1);
    expect(passwordStrengthLabel(score)).toBe("Faible");
  });
});
