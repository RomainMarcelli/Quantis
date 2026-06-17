// File: lib/settings/notificationPreferences.test.ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  loadNotificationPreferences,
  sanitizeNotificationPreferences
} from "@/lib/settings/notificationPreferences";

describe("notificationPreferences — defaults / sanitize", () => {
  it("a les bons défauts (hebdo OFF, alertes ON, nouveautés OFF)", () => {
    expect(DEFAULT_NOTIFICATION_PREFERENCES).toEqual({
      weeklySummary: false,
      financialAlerts: true,
      productUpdates: false
    });
    // En env node (sans window), load retombe sur les défauts.
    expect(loadNotificationPreferences()).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
  });

  it("complète les champs manquants par les défauts", () => {
    expect(sanitizeNotificationPreferences({ weeklySummary: true })).toEqual({
      weeklySummary: true,
      financialAlerts: true,
      productUpdates: false
    });
    expect(sanitizeNotificationPreferences(null)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    expect(sanitizeNotificationPreferences(undefined)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
  });

  it("force les valeurs en booléens", () => {
    const out = sanitizeNotificationPreferences({
      weeklySummary: 1 as never,
      financialAlerts: 0 as never,
      productUpdates: "x" as never
    });
    expect(out).toEqual({ weeklySummary: true, financialAlerts: false, productUpdates: true });
  });
});
