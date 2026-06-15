// lib/company/accessGate.ts
// Logique PURE du blocage d'accès entreprise (consommée par SuspendedAccountGate).
// Extraite du composant pour être testable sans monter de React/Firebase.
//
// Une Company `suspended` (cabinet a suspendu) ou `closed` (cabinet supprimé)
// déclenche un popup bloquant. Les autres statuts (`active`, `archived`) ne
// bloquent PAS l'entreprise (`archived` = legacy soft-delete côté cabinet, sans
// impact sur l'accès du dirigeant).

export type BlockingAccessStatus = "suspended" | "closed";

/**
 * Mappe un statut Company brut vers le variant de blocage à afficher, ou `null`
 * si l'accès ne doit pas être bloqué. Tolère null/undefined/inconnu (fail-open).
 */
export function resolveBlockingStatus(
  status: string | null | undefined
): BlockingAccessStatus | null {
  if (status === "suspended") return "suspended";
  if (status === "closed") return "closed";
  return null;
}
