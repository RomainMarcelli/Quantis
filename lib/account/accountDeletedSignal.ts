// lib/account/accountDeletedSignal.ts
// Signal one-shot de « compte supprimé », posé juste avant la déconnexion qui
// suit une suppression de compte réussie, puis consommé sur la page d'accès "/"
// pour afficher la confirmation.
//
// Pourquoi un flag sessionStorage et pas un query param ?
// La souscription auth de AccountView redirige déjà vers "/" dès que l'user
// passe à null (déconnexion) — un `router.replace("/?account-deleted=1")` serait
// écrasé par cette course. Le flag survit à la redirection ET au refresh, et il
// est consommé une seule fois (pas de message qui réapparaît).

const ACCOUNT_DELETED_KEY = "vyzor.account.deleted";

/** Pose le signal (avant signOut). No-op côté serveur / storage indisponible. */
export function markAccountDeleted(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(ACCOUNT_DELETED_KEY, "1");
  } catch {
    // Non bloquant : la confirmation est un confort, pas un invariant.
  }
}

/**
 * Lit ET efface le signal (one-shot). Retourne true si une suppression vient
 * d'avoir lieu → l'appelant affiche la bannière de confirmation.
 */
export function consumeAccountDeleted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const present = window.sessionStorage.getItem(ACCOUNT_DELETED_KEY) === "1";
    if (present) {
      window.sessionStorage.removeItem(ACCOUNT_DELETED_KEY);
    }
    return present;
  } catch {
    return false;
  }
}
