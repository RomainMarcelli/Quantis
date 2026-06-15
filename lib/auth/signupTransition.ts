// File: lib/auth/signupTransition.ts
// Role: petit verrou MÉMOIRE (module-level, contexte JS client) qui signale
// qu'un signup cabinet est EN COURS. Pendant cette fenêtre, l'utilisateur est
// TRANSITOIREMENT authentifié (compte Firebase créé, cabinet en cours de
// création) alors qu'il est encore sur /register (page `publicOnly`).
//
// Sans ce verrou, le AccountTypeGuard `publicOnly` voit « user connecté +
// accountType résolu » et ÉJECTE /register vers le dashboard, ce qui entre en
// course avec la redirection /login?verifyEmail=1 du signup → le param est
// perdu et la bannière « vérifie ta boîte mail » disparaît. Le verrou demande
// au garde de NE PAS éjecter tant que le signup n'a pas posé sa destination.
//
// Levé : à l'arrivée sur /login (destination finale) ou en cas d'échec du
// signup (retour à /register). Une sécurité (timeout) évite tout blocage
// durable du garde si une étape échoue silencieusement.

let active = false;
let safetyTimer: ReturnType<typeof setTimeout> | null = null;

/** Démarre la fenêtre de transition (appelé au début du submit de signup). */
export function beginSignupTransition(): void {
  active = true;
  if (safetyTimer) clearTimeout(safetyTimer);
  // Filet de sécurité : si quelque chose se bloque, on rouvre le garde après 15 s
  // pour ne jamais laisser un utilisateur authentifié coincé sur une page publique.
  if (typeof window !== "undefined") {
    safetyTimer = setTimeout(() => {
      active = false;
      safetyTimer = null;
    }, 15_000);
  }
}

/** Termine la fenêtre (arrivée sur /login, ou échec du signup). */
export function endSignupTransition(): void {
  active = false;
  if (safetyTimer) {
    clearTimeout(safetyTimer);
    safetyTimer = null;
  }
}

/** Le garde `publicOnly` consulte ce flag pour suspendre son éjection. */
export function isSignupTransition(): boolean {
  return active;
}
