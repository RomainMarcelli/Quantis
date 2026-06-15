// lib/company/reactivationThrottle.ts
// Logique PURE du throttle durable des demandes de réactivation (entreprise →
// cabinet). Extraite de la route POST /api/company/request-reactivation pour
// être testable sans Firebase. La route fournit `lastRequestMs` (depuis
// companies/{id}.lastReactivationRequestAt) et `nowMs`.

/** Délai minimal entre deux demandes de réactivation d'une même entreprise. */
export const REACTIVATION_REQUEST_COOLDOWN_MS = 60 * 60 * 1000; // 1 h

/**
 * Indique si une nouvelle demande tombe dans la fenêtre de cooldown.
 * `lastRequestMs` falsy (0/undefined) = aucune demande antérieure → autorisé.
 */
export function isReactivationOnCooldown(
  lastRequestMs: number | undefined | null,
  nowMs: number,
  cooldownMs: number = REACTIVATION_REQUEST_COOLDOWN_MS
): boolean {
  if (!lastRequestMs) return false;
  return nowMs - lastRequestMs < cooldownMs;
}

/**
 * Minutes restantes avant la prochaine demande autorisée (arrondi au sup.).
 * Toujours ≥ 1 quand on est en cooldown (pour un message « réessayez dans ~N min »).
 */
export function reactivationCooldownRetryMinutes(
  lastRequestMs: number,
  nowMs: number,
  cooldownMs: number = REACTIVATION_REQUEST_COOLDOWN_MS
): number {
  const remainingMs = cooldownMs - (nowMs - lastRequestMs);
  return Math.max(1, Math.ceil(remainingMs / 60_000));
}
