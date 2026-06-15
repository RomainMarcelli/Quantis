// lib/company/reactivationThrottle.test.ts
// Tests de la logique pure du throttle des demandes de réactivation.
import { describe, expect, it } from "vitest";
import {
  REACTIVATION_REQUEST_COOLDOWN_MS,
  isReactivationOnCooldown,
  reactivationCooldownRetryMinutes,
} from "@/lib/company/reactivationThrottle";

const NOW = 1_700_000_000_000;

describe("isReactivationOnCooldown", () => {
  it("autorise la première demande (aucune antérieure)", () => {
    expect(isReactivationOnCooldown(0, NOW)).toBe(false);
    expect(isReactivationOnCooldown(undefined, NOW)).toBe(false);
    expect(isReactivationOnCooldown(null, NOW)).toBe(false);
  });

  it("bloque une demande à l'intérieur de la fenêtre de cooldown", () => {
    const lastMs = NOW - 10 * 60 * 1000; // il y a 10 min (< 1 h)
    expect(isReactivationOnCooldown(lastMs, NOW)).toBe(true);
  });

  it("autorise une fois la fenêtre écoulée", () => {
    const lastMs = NOW - REACTIVATION_REQUEST_COOLDOWN_MS; // pile 1 h
    expect(isReactivationOnCooldown(lastMs, NOW)).toBe(false);
    const older = NOW - REACTIVATION_REQUEST_COOLDOWN_MS - 1;
    expect(isReactivationOnCooldown(older, NOW)).toBe(false);
  });

  it("respecte un cooldown personnalisé", () => {
    const lastMs = NOW - 5_000;
    expect(isReactivationOnCooldown(lastMs, NOW, 10_000)).toBe(true);
    expect(isReactivationOnCooldown(lastMs, NOW, 1_000)).toBe(false);
  });
});

describe("reactivationCooldownRetryMinutes", () => {
  it("arrondit au supérieur les minutes restantes", () => {
    const lastMs = NOW - 10 * 60 * 1000; // 10 min écoulées → 50 min restantes
    expect(reactivationCooldownRetryMinutes(lastMs, NOW)).toBe(50);
  });

  it("retourne au minimum 1 quand il reste moins d'une minute", () => {
    const lastMs = NOW - (REACTIVATION_REQUEST_COOLDOWN_MS - 30_000); // 30 s restantes
    expect(reactivationCooldownRetryMinutes(lastMs, NOW)).toBe(1);
  });
});
