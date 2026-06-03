// File: lib/config/routes.ts
// Role: source unique des routes de l'app. Modifier ici, pas dans les composants.
// Convention : les routes publiques (visiteur non authentifié) en haut, puis
// les routes par rôle (company_owner / firm_member), puis les routes API.

export const ROUTES = {
  // ─── Public ────────────────────────────────────────────────────────────
  HOME: "/",
  ONBOARDING: "/onboarding",
  LOGIN: "/login",
  /** Le repo utilise /register comme route de signup. /signup est un alias
   *  documenté ici pour cohérence sémantique mais n'est PAS une route active. */
  SIGNUP: "/register",
  FORGOT_PASSWORD: "/forgot-password",
  RESET_PASSWORD: "/reset-password",

  // ─── Entreprise (company_owner) ────────────────────────────────────────
  SYNTHESE: "/synthese",
  ANALYSIS: "/analysis",
  DASHBOARD: "/synthese", // alias historique — on redirige sur synthèse
  DOCUMENTS: "/documents",
  ETATS_FINANCIERS: "/etats-financiers",
  ASSISTANT_IA: "/assistant-ia",
  SETTINGS: "/settings",
  ACCOUNT: "/account",

  // ─── Cabinet (firm_member) ─────────────────────────────────────────────
  CABINET_SETUP: "/cabinet/setup",
  // La connexion Pennylane Firm passe par « Ajouter une entreprise »
  // (CABINET_ADD_COMPANY) — l'ancienne étape /cabinet/onboarding/connect a été
  // supprimée (redondante, plus jamais un gate post-login).
  CABINET_PICKER: "/cabinet/onboarding/picker",
  CABINET_PORTFOLIO: "/cabinet/portefeuille",
  CABINET_DOSSIER: (companyId: string) => `/cabinet/dossier/${companyId}`,
  CABINET_ADD_COMPANY: "/cabinet/entreprises/ajouter",
  CABINET_ADD_COMPANY_MANUAL: "/cabinet/entreprises/ajouter/manuel",

  // ─── Invitation dirigeant ──────────────────────────────────────────────
  INVITE_ACCEPT: (token: string) => `/invite/${token}`,
  // Page d'activation entreprise (création mot de passe + rattachement).
  ACTIVATE: (token: string) => `/activate?token=${encodeURIComponent(token)}`,
  // Écran « Vérifie ta boîte mail » affiché APRÈS une activation réussie
  // (le compte est créé mais l'email reste à confirmer avant connexion).
  // Distinct de /verify-email (qui CONSOMME le token de confirmation).
  EMAIL_TO_CONFIRM: "/email-a-confirmer",

  // ─── API ───────────────────────────────────────────────────────────────
  API_MOCK_OAUTH: "/api/mock/oauth-firm-simulate",
  API_OAUTH_AUTHORIZE: "/api/integrations/pennylane/firm/authorize-url",
  API_OAUTH_CALLBACK: "/api/integrations/pennylane/callback",
  API_CABINET_FIRM_CREATE: "/api/cabinet/firm/create",
  API_CABINET_PORTEFEUILLE: "/api/cabinet/portefeuille",
  API_CABINET_COMPANY: (companyId: string) => `/api/cabinet/companies/${companyId}`,
  // Suppression définitive des DONNÉES (analyses + dossiers) d'une Company —
  // étape 2 (optionnelle) du retrait du portefeuille. Irréversible.
  API_CABINET_COMPANY_DATA: (companyId: string) => `/api/cabinet/companies/${companyId}/data`,
  API_CABINET_INVITE: "/api/cabinet/invite",
  API_INVITE_ACCEPT: "/api/invite/accept",
} as const;
