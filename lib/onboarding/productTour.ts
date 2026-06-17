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
import { isPasswordCompliant } from "@/lib/auth/passwordPolicy";

// ─── Validation BLOQUANTE du guide d'inscription ─────────────────────────────
// Exécutées au clic « Suivant » (côté client). Elles lisent la valeur réelle du
// champ ciblé dans le DOM (par son id) et retournent null si l'étape est valide,
// sinon le message d'erreur affiché dans l'infobulle (le guide reste sur place).
function readInputValue(id: string): string {
  if (typeof document === "undefined") return "";
  const el = document.getElementById(id);
  return el instanceof HTMLInputElement ? el.value : "";
}

function validateSignupFirm(): string | null {
  return readInputValue("vy-firm").trim()
    ? null
    : "Renseignez d'abord le nom de votre cabinet pour continuer.";
}

function validateSignupEmail(): string | null {
  const value = readInputValue("vy-email").trim();
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  return ok ? null : "Cette adresse email n'est pas valide. Corrigez-la pour continuer.";
}

function validateSignupPassword(): string | null {
  return isPasswordCompliant(readInputValue("vy-password"))
    ? null
    : "Mot de passe trop court ou incomplet : 12 caractères minimum, avec majuscule, minuscule, chiffre et caractère spécial.";
}

function validateSignupCgu(): string | null {
  if (typeof document === "undefined") return null;
  const el = document.getElementById("vy-cgu");
  const ok = el instanceof HTMLInputElement && el.checked;
  return ok ? null : "Cochez l'acceptation des conditions générales pour créer votre compte.";
}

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
    title: "1. Le nom de votre cabinet",
    description:
      "Saisissez le nom de votre cabinet : il identifie votre espace de travail et apparaîtra sur vos dossiers clients. Vous pourrez le modifier plus tard dans les réglages. Renseignez-le, puis cliquez sur « Suivant ».",
    route: "/register",
    targetId: "signup-firm",
    preferredPlacement: "bottom",
    validate: validateSignupFirm,
  },
  {
    id: "tour-signup-email",
    title: "2. Votre email professionnel",
    description:
      "Indiquez l'adresse email qui servira à vous connecter et à recevoir le lien de confirmation. Utilisez de préférence une adresse professionnelle valide. Tant que l'email n'est pas correct, le guide ne vous laissera pas continuer.",
    route: "/register",
    targetId: "signup-email",
    preferredPlacement: "bottom",
    validate: validateSignupEmail,
  },
  {
    id: "tour-signup-password",
    title: "3. Votre mot de passe",
    description:
      "Choisissez un mot de passe d'au moins 12 caractères, avec une majuscule, une minuscule, un chiffre et un caractère spécial. La jauge et la liste de critères se mettent à jour en direct ; il faut tous les valider pour passer à l'étape suivante.",
    route: "/register",
    targetId: "signup-password",
    preferredPlacement: "bottom",
    validate: validateSignupPassword,
  },
  {
    id: "tour-signup-cgu",
    title: "4. Accepter les conditions",
    description:
      "Cochez cette case pour accepter les conditions d'utilisation et la politique de confidentialité. C'est obligatoire pour créer le compte : sans elle, le bouton de création reste inactif.",
    route: "/register",
    targetId: "signup-cgu",
    preferredPlacement: "top",
    validate: validateSignupCgu,
  },
  {
    id: "tour-signup-submit",
    title: "5. Créer votre compte",
    description:
      "Tout est prêt : cliquez sur « Créer mon compte ». Un email de confirmation vous est envoyé — ouvrez-le (pensez à vérifier les spams) et cliquez sur le lien pour activer votre accès, puis revenez vous connecter.",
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
      "Ce menu reste visible sur toutes les pages et vous accompagne partout. Il donne accès à votre Portefeuille de dossiers, à la Synthèse, au Tableau de bord, aux Documents, à l'Assistant IA, aux États financiers et à la Trésorerie. Vous basculez d'un espace à l'autre en un clic, toujours dans le contexte du dossier sélectionné.",
    route: "/cabinet/portefeuille",
    targetId: "app-sidebar-nav",
    preferredPlacement: "right",
  },
  {
    id: "tour-cabinet-portfolio",
    title: "Votre portefeuille",
    description:
      "Le portefeuille regroupe tous vos dossiers clients, avec leur statut (actif, invité, à inviter) et la complétude de leur profil. C'est votre point de départ : commencez par « Ajouter une entreprise » pour créer votre premier dossier.",
    route: "/cabinet/portefeuille",
    targetId: "portfolio-add-company",
    advanceOnTargetClick: true,
    preferredPlacement: "bottom",
  },
  {
    id: "tour-cabinet-add-company",
    title: "Importer les données",
    description:
      "Choisissez la source des données comptables de votre client : connexion automatique Pennylane, ou import d'un fichier (FEC, Excel, PDF). C'est cette source qui alimente toutes les analyses — une fois connectée, les indicateurs et états financiers se construisent automatiquement.",
    route: "/cabinet/entreprises/ajouter",
    targetId: "add-company-sources",
    preferredPlacement: "top",
  },
  navPageStep({
    id: "tour-cabinet-synthese",
    title: "La Synthèse",
    description:
      "Une fois un dossier ouvert, la Synthèse offre une vue d'ensemble : les indicateurs clés (chiffre d'affaires, EBE, trésorerie), le Vyzor Score de santé financière et les points d'attention. C'est l'écran idéal pour un point rapide avec votre client.",
    route: "/synthese",
    navId: "nav-synthese",
  }),
  navPageStep({
    id: "tour-cabinet-analysis",
    title: "Le Tableau de bord",
    description:
      "Le Tableau de bord détaille la performance sous tous les angles : création de valeur, investissement et BFR, financement, rentabilité. Chaque onglet regroupe les ratios et graphiques utiles pour conseiller et prendre des décisions.",
    route: "/analysis",
    navId: "nav-analysis",
  }),
  navPageStep({
    id: "tour-cabinet-documents",
    title: "Les Documents",
    description:
      "Tous les fichiers et imports comptables d'un dossier sont centralisés et sécurisés ici. Vous y déposez de nouveaux bilans, consultez l'historique des imports et vérifiez les données qui alimentent les analyses.",
    route: "/documents",
    navId: "nav-documents",
  }),
  navPageStep({
    id: "tour-cabinet-assistant",
    title: "L'Assistant IA",
    description:
      "Posez vos questions financières en langage naturel — « Quelle est l'évolution de la marge ? », « Explique-moi le BFR ». L'assistant s'appuie sur les données réelles du dossier actif pour répondre et vous faire gagner du temps d'analyse.",
    route: "/assistant-ia",
    navId: "nav-assistant-ia",
  }),
  navPageStep({
    id: "tour-cabinet-etats",
    title: "Les États financiers",
    description:
      "Retrouvez le bilan, le compte de résultat et le tableau de flux de trésorerie (TFT), reconstitués à partir des données importées. Ils sont prêts à consulter et à exporter pour vos rendez-vous et vos livrables.",
    route: "/etats-financiers",
    navId: "nav-etats-financiers",
  }),
  navPageStep({
    id: "tour-cabinet-tresorerie",
    title: "La Trésorerie",
    description:
      "Suivez les comptes et flux bancaires de votre client en temps réel grâce à la connexion bancaire sécurisée (Open Banking / Bridge). Idéal pour anticiper les tensions de trésorerie et suivre les encaissements.",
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
      "Ce menu reste visible sur toutes les pages. Il donne accès à la Synthèse, au Tableau de bord, aux Documents, à l'Assistant IA, aux États financiers et à la Trésorerie. Vous passez d'un espace à l'autre en un clic, sans jamais perdre le fil.",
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
      "Vos documents comptables et imports sont centralisés et sécurisés ici. Déposez un nouveau bilan ou un FEC pour actualiser automatiquement vos analyses et vos états financiers.",
    route: "/documents",
    navId: "nav-documents",
  }),
  navPageStep({
    id: "tour-company-assistant",
    title: "L'Assistant IA",
    description:
      "Posez vos questions financières en langage naturel — « Ma trésorerie est-elle saine ? », « Pourquoi ma marge baisse-t-elle ? ». L'assistant s'appuie sur vos données réelles pour vous répondre clairement.",
    route: "/assistant-ia",
    navId: "nav-assistant-ia",
  }),
  navPageStep({
    id: "tour-company-etats",
    title: "Les États financiers",
    description:
      "Retrouvez votre bilan, votre compte de résultat et votre tableau de flux de trésorerie (TFT), reconstitués à partir de vos données. Ils sont prêts à consulter et à exporter pour vos échanges avec la banque ou votre expert-comptable.",
    route: "/etats-financiers",
    navId: "nav-etats-financiers",
  }),
  navPageStep({
    id: "tour-company-tresorerie",
    title: "La Trésorerie",
    description:
      "Suivez vos comptes et flux bancaires en temps réel grâce à la connexion bancaire sécurisée (Open Banking / Bridge). Anticipez les tensions de trésorerie et gardez un œil sur vos encaissements et décaissements.",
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
