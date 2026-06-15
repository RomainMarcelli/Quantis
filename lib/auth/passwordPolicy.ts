// lib/auth/passwordPolicy.ts
// Politique de mot de passe PARTAGÉE (client + serveur) — source unique de
// vérité. Standard solide : 12 caractères minimum + 1 majuscule + 1 minuscule
// + 1 chiffre + 1 caractère spécial.
//
// Helper PUR et testable : aucune dépendance navigateur → importable côté
// serveur (route firm/create) ET côté client (formulaire d'inscription).

export const PASSWORD_MIN_LENGTH = 12;

export type PasswordRuleKey =
  | "minLength"
  | "hasUppercase"
  | "hasLowercase"
  | "hasDigit"
  | "hasSpecialChar";

export type PasswordRuleCheck = {
  key: PasswordRuleKey;
  label: string;
  isValid: boolean;
};

/** Forme compacte utilisée par l'UI (checklist) et la validation serveur. */
export type PasswordRules = {
  minLength: boolean;
  upper: boolean;
  lower: boolean;
  digit: boolean;
  special: boolean;
};

export type PasswordValidation = {
  /** Vrai uniquement si TOUTES les règles sont satisfaites. */
  valid: boolean;
  rules: PasswordRules;
  /** Force 0–4 (barre) : 0 très faible → 4 très fort. */
  score: number;
};

const SPECIAL_CHAR = /[^A-Za-z0-9]/;

/**
 * Validation centrale. Retourne le détail des règles + un score de force 0–4.
 * Réutilisée par le client (checklist + barre + blocage du bouton) et le
 * serveur (firm/create rejette un mot de passe non conforme).
 */
export function validatePassword(password: string): PasswordValidation {
  const pwd = password ?? "";
  const rules: PasswordRules = {
    minLength: pwd.length >= PASSWORD_MIN_LENGTH,
    upper: /[A-Z]/.test(pwd),
    lower: /[a-z]/.test(pwd),
    digit: /\d/.test(pwd),
    special: SPECIAL_CHAR.test(pwd),
  };

  const satisfied = (Object.values(rules) as boolean[]).filter(Boolean).length;
  const valid = satisfied === 5;

  // Score 0–4 : dérivé du nombre de règles satisfaites (0/1 → 0 … 5 → 4).
  const score = Math.min(4, Math.max(0, satisfied - 1));

  return { valid, rules, score };
}

/** Libellé de force associé à un score 0–4 (barre). */
export function passwordStrengthLabel(score: number): string {
  switch (score) {
    case 0:
      return "Très faible";
    case 1:
      return "Faible";
    case 2:
      return "Moyen";
    case 3:
      return "Fort";
    default:
      return "Très fort";
  }
}

/** Détail règle par règle pour la checklist live (ordre d'affichage stable). */
export function getPasswordRuleChecks(password: string): PasswordRuleCheck[] {
  const { rules } = validatePassword(password);
  return [
    { key: "minLength", label: `${PASSWORD_MIN_LENGTH} caractères min.`, isValid: rules.minLength },
    { key: "hasUppercase", label: "1 majuscule", isValid: rules.upper },
    { key: "hasLowercase", label: "1 minuscule", isValid: rules.lower },
    { key: "hasDigit", label: "1 chiffre", isValid: rules.digit },
    { key: "hasSpecialChar", label: "1 caractère spécial", isValid: rules.special },
  ];
}

export function getPasswordValidationError(password: string): string | undefined {
  if (!password) {
    return "Le mot de passe est obligatoire.";
  }

  const firstInvalid = getPasswordRuleChecks(password).find((rule) => !rule.isValid);
  if (!firstInvalid) {
    return undefined;
  }

  switch (firstInvalid.key) {
    case "minLength":
      return `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`;
    case "hasUppercase":
      return "Le mot de passe doit contenir au moins une majuscule.";
    case "hasLowercase":
      return "Le mot de passe doit contenir au moins une minuscule.";
    case "hasDigit":
      return "Le mot de passe doit contenir au moins un chiffre.";
    case "hasSpecialChar":
      return "Le mot de passe doit contenir au moins un caractère spécial.";
    default:
      return "Mot de passe invalide.";
  }
}

export function isPasswordCompliant(password: string): boolean {
  return validatePassword(password).valid;
}
