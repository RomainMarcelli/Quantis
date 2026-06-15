// File: lib/onboarding/productTour.ts
// Rôle : définition déclarative des étapes du guide interactif (product tour).
//
// Réadaptation 14/06/2026 — l'app a changé d'architecture depuis la 1re version
// du guide :
//   - l'auto-inscription crée TOUJOURS un cabinet (firm_member) ; un dirigeant
//     (company_owner) arrive par invitation et atterrit direct sur /synthese ;
//   - les écrans d'auth sont VyzorSignupPage (/register) + VyzorLoginPage
//     (/login, et rendu sur "/" pour un visiteur non connecté) — l'ancien
//     LoginForm est mort ;
//   - la sidebar expose chaque page via une ancre `nav-<route>`.
//
// Trois flux :
//   - ANONYMOUS_TOUR_STEPS : visiteur non connecté → inscription puis connexion.
//   - CABINET_TOUR_STEPS    : firm_member → portefeuille → ajouter une entreprise
//     (import) → présentation des pages.
//   - COMPANY_TOUR_STEPS    : company_owner → cockpit /synthese → dashboards →
//     présentation des pages.
//
// Convention d'ancrage : le moteur (ProductTourProvider) résout `targetId` via
// `[data-tour-id]`, `[data-search-id]` puis `getElementById`. Les étapes
// `preferredPlacement: "center"` ne nécessitent AUCUNE cible (le moteur les
// affiche directement) — `targetId` y est conservé non vide par convention.

import type {
  ProductTourAccountKind,
  ProductTourAudience,
  ProductTourStep,
} from "@/types/onboarding";

// ─── Flux ANONYME : de la première inscription jusqu'à la connexion ──────────
// Auto-démarre sur "/" (où EntryRedirect rend VyzorLoginPage pour un visiteur).
// Le moteur saute automatiquement à l'étape dont la route correspond au
// pathname courant : après un vrai signup, l'utilisateur arrive sur /login et
// le guide bascule sur l'étape `tour-login`.
export const ANONYMOUS_TOUR_STEPS: ProductTourStep[] = [
  {
    id: "tour-auth-welcome",
    title: "Bienvenue sur Vyzor",
    description:
      "Suivez ce guide : nous allons créer votre compte, puis découvrir l'application ensemble. Vous pourrez l'arrêter à tout moment.",
    route: "/",
    targetId: "body",
    preferredPlacement: "center",
  },
  {
    id: "tour-auth-create",
    title: "Créer votre compte",
    description:
      "Pas encore de compte ? Cliquez sur « Créer un compte » pour démarrer l'inscription de votre cabinet.",
    route: "/",
    targetId: "login-create-account",
    advanceOnTargetClick: true,
    preferredPlacement: "top",
  },
  {
    id: "tour-signup-firm",
    title: "Le nom de votre cabinet",
    description:
      "Donnez un nom à votre cabinet : il identifiera votre espace de travail et vos dossiers clients.",
    route: "/register",
    targetId: "signup-firm",
    preferredPlacement: "bottom",
  },
  {
    id: "tour-signup-credentials",
    title: "Vos identifiants",
    description:
      "Renseignez votre email professionnel et un mot de passe d'au moins 12 caractères.",
    route: "/register",
    targetId: "signup-email",
    preferredPlacement: "bottom",
  },
  {
    id: "tour-signup-submit",
    title: "Valider l'inscription",
    description:
      "Cliquez ici pour créer le compte. Un email de confirmation vous est envoyé : ouvrez-le (pensez aux spams) et cliquez le lien pour activer votre accès.",
    route: "/register",
    targetId: "signup-submit",
    preferredPlacement: "top",
  },
  {
    id: "tour-login",
    title: "Se connecter",
    description:
      "Une fois votre email confirmé, connectez-vous ici pour entrer dans votre cockpit Vyzor.",
    route: "/login",
    targetId: "login-submit",
    preferredPlacement: "top",
  },
];

// ─── Étape de bienvenue / fin, partagée par les deux flux authentifiés ───────
function welcomeStep(route: ProductTourStep["route"], description: string): ProductTourStep {
  return {
    id: "tour-welcome",
    title: "Bienvenue sur Vyzor",
    description,
    route,
    targetId: "body",
    preferredPlacement: "center",
  };
}

function finalStep(route: ProductTourStep["route"]): ProductTourStep {
  return {
    id: "tour-final",
    title: "Vous êtes prêt à piloter",
    description:
      "La visite est terminée. Vous pourrez la relancer à tout moment depuis les Réglages, ou nous contacter en cas de question.",
    route,
    targetId: "body",
    preferredPlacement: "center",
  };
}

// Étape « présentation d'une page » : navigue vers la page et met en surbrillance
// son entrée de menu (`nav-<route>`). Robuste aux états vides (la sidebar est
// toujours présente, contrairement au contenu d'un dossier non encore alimenté).
function navPageStep(args: {
  id: string;
  title: string;
  description: string;
  route: ProductTourStep["route"];
  navId: string;
}): ProductTourStep {
  return {
    id: args.id,
    title: args.title,
    description: args.description,
    route: args.route,
    targetId: args.navId,
    preferredPlacement: "right",
  };
}

// ─── Flux CABINET (firm_member) — le parcours de la première inscription ─────
// Atterrissage post-connexion : /cabinet/portefeuille (portefeuille, souvent
// vide au départ). On guide vers l'ajout d'une 1re entreprise (= import), puis
// on présente les pages que le dossier alimentera.
export const CABINET_TOUR_STEPS: ProductTourStep[] = [
  welcomeStep(
    "/cabinet/portefeuille",
    "Bienvenue dans votre cabinet ! Voici une visite rapide pour ajouter votre premier dossier et découvrir l'espace.",
  ),
  {
    id: "tour-cabinet-sidebar",
    title: "Votre navigation",
    description:
      "Ce menu vous accompagne partout : portefeuille, dashboards, documents, assistant IA et états financiers.",
    route: "/cabinet/portefeuille",
    targetId: "app-sidebar-nav",
    preferredPlacement: "right",
  },
  {
    id: "tour-cabinet-portfolio",
    title: "Votre portefeuille",
    description:
      "Le portefeuille regroupe vos dossiers clients. Commencez par « Ajouter une entreprise ».",
    route: "/cabinet/portefeuille",
    targetId: "portfolio-add-company",
    advanceOnTargetClick: true,
    preferredPlacement: "bottom",
  },
  {
    id: "tour-cabinet-add-company",
    title: "Importer les données",
    description:
      "Choisissez la source des données comptables : Pennylane, FEC, Excel/PDF… C'est ici que les analyses prennent vie.",
    route: "/cabinet/entreprises/ajouter",
    targetId: "add-company-sources",
    preferredPlacement: "top",
  },
  navPageStep({
    id: "tour-cabinet-synthese",
    title: "La Synthèse",
    description:
      "Une fois un dossier ouvert, la Synthèse réunit les indicateurs clés (CA, EBE, trésorerie) et le Vyzor Score.",
    route: "/synthese",
    navId: "nav-synthese",
  }),
  navPageStep({
    id: "tour-cabinet-analysis",
    title: "Le Tableau de bord",
    description:
      "Votre performance sous tous les angles : création de valeur, investissement, financement et rentabilité.",
    route: "/analysis",
    navId: "nav-analysis",
  }),
  navPageStep({
    id: "tour-cabinet-documents",
    title: "Les Documents",
    description:
      "Tous les fichiers et imports comptables d'un dossier sont centralisés et sécurisés ici.",
    route: "/documents",
    navId: "nav-documents",
  }),
  navPageStep({
    id: "tour-cabinet-assistant",
    title: "L'Assistant IA",
    description:
      "Posez vos questions financières en langage naturel : l'assistant s'appuie sur les données du dossier actif.",
    route: "/assistant-ia",
    navId: "nav-assistant-ia",
  }),
  navPageStep({
    id: "tour-cabinet-etats",
    title: "Les États financiers",
    description:
      "Bilan, compte de résultat et flux de trésorerie (TFT), prêts à consulter et à exporter.",
    route: "/etats-financiers",
    navId: "nav-etats-financiers",
  }),
  navPageStep({
    id: "tour-cabinet-tresorerie",
    title: "La Trésorerie",
    description:
      "Suivez les comptes et flux bancaires en temps réel via la connexion Open Banking (Bridge).",
    route: "/tresorerie",
    navId: "nav-tresorerie",
  }),
  finalStep("/cabinet/portefeuille"),
];

// ─── Flux DIRIGEANT (company_owner) — accès direct au cockpit ────────────────
// Atterrissage post-connexion : /synthese (entreprise unique). On met en avant
// le contenu (KPIs, score, onglets du tableau de bord) puis on présente les
// pages additionnelles via le menu.
export const COMPANY_TOUR_STEPS: ProductTourStep[] = [
  welcomeStep(
    "/synthese",
    "Bienvenue sur Vyzor ! Découvrons ensemble votre cockpit financier en quelques étapes.",
  ),
  {
    id: "tour-company-sidebar",
    title: "Votre navigation",
    description:
      "Ce menu permet de passer entre la synthèse, le tableau de bord, les documents, l'assistant IA et les états financiers.",
    route: "/synthese",
    targetId: "app-sidebar-nav",
    preferredPlacement: "right",
  },
  {
    id: "tour-company-kpis",
    title: "Vos indicateurs clés",
    description:
      "L'essentiel de votre performance — chiffre d'affaires, EBE et trésorerie — réuni pour un pilotage réactif.",
    route: "/synthese",
    targetId: "synthese-kpi-container",
    preferredPlacement: "bottom",
  },
  {
    id: "tour-company-score",
    title: "Le Vyzor Score",
    description:
      "Cet indicateur résume la santé financière globale de votre entreprise. Objectif : optimiser vos leviers pour viser 100.",
    route: "/synthese",
    targetId: "synthese-quantis-score",
    preferredPlacement: "right",
  },
  {
    id: "tour-company-analysis-tabs",
    title: "Le Tableau de bord",
    description:
      "Explorez votre performance sous tous les angles : c'est ici que se prennent les décisions stratégiques.",
    route: "/analysis",
    targetId: "analysis-tabs-menu",
    preferredPlacement: "bottom",
  },
  {
    id: "tour-company-analysis-valeur",
    title: "Création de valeur",
    description:
      "Analysez la richesse réelle générée par votre exploitation et identifiez votre point mort opérationnel.",
    route: "/analysis",
    targetId: "tour-tab-valeur",
    section: "creation-valeur",
    preferredPlacement: "top",
  },
  {
    id: "tour-company-analysis-investissement",
    title: "Investissement & BFR",
    description:
      "Optimisez votre Besoin en Fonds de Roulement et vos ratios de rotation pour libérer des liquidités.",
    route: "/analysis",
    targetId: "tour-tab-investissement",
    section: "investissements",
    preferredPlacement: "top",
  },
  {
    id: "tour-company-analysis-financement",
    title: "Financement",
    description:
      "Pilotez votre indépendance financière : liquidité et solvabilité pour garantir la pérennité de la structure.",
    route: "/analysis",
    targetId: "tour-tab-financement",
    section: "financement",
    preferredPlacement: "top",
  },
  {
    id: "tour-company-analysis-rentabilite",
    title: "Rentabilité",
    description:
      "Mesurez le rendement de vos capitaux et comparez performance économique et financière.",
    route: "/analysis",
    targetId: "tour-tab-rentabilite",
    section: "rentabilite",
    preferredPlacement: "top",
  },
  navPageStep({
    id: "tour-company-documents",
    title: "Les Documents",
    description:
      "Vos documents comptables et imports sont centralisés ici. Ajoutez un bilan pour actualiser vos analyses.",
    route: "/documents",
    navId: "nav-documents",
  }),
  navPageStep({
    id: "tour-company-assistant",
    title: "L'Assistant IA",
    description:
      "Posez vos questions financières en langage naturel : l'assistant s'appuie sur vos données.",
    route: "/assistant-ia",
    navId: "nav-assistant-ia",
  }),
  navPageStep({
    id: "tour-company-etats",
    title: "Les États financiers",
    description:
      "Bilan, compte de résultat et flux de trésorerie (TFT), prêts à consulter et à exporter.",
    route: "/etats-financiers",
    navId: "nav-etats-financiers",
  }),
  navPageStep({
    id: "tour-company-tresorerie",
    title: "La Trésorerie",
    description:
      "Suivez vos comptes et flux bancaires en temps réel via la connexion Open Banking (Bridge).",
    route: "/tresorerie",
    navId: "nav-tresorerie",
  }),
  finalStep("/synthese"),
];

/**
 * Étapes du flux authentifié selon le type de compte. Le self-signup crée un
 * cabinet ⇒ tout ce qui n'est pas explicitement `company` (dont l'inconnu)
 * retombe sur le flux cabinet.
 */
export function getAuthenticatedTourSteps(kind: ProductTourAccountKind): ProductTourStep[] {
  return kind === "company" ? COMPANY_TOUR_STEPS : CABINET_TOUR_STEPS;
}

/**
 * Résolution générique par audience. Pour l'audience "authenticated", on
 * retourne par défaut le flux dirigeant (cockpit /synthese) — le provider
 * surclasse ce défaut avec `getAuthenticatedTourSteps(kind)` dès que le
 * `accountType` est résolu.
 */
export function getProductTourSteps(audience: ProductTourAudience): ProductTourStep[] {
  return audience === "authenticated" ? COMPANY_TOUR_STEPS : ANONYMOUS_TOUR_STEPS;
}

export function getTourStepIds(audience: ProductTourAudience): string[] {
  return getProductTourSteps(audience).map((step) => step.id);
}
