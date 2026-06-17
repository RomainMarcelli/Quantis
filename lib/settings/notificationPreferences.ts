// File: lib/settings/notificationPreferences.ts
// Role: préférences de NOTIFICATION de l'utilisateur (résumé hebdo, alertes
// financières, mises à jour produit).
//
// Persistance : best-effort sur le profil Firestore `users/{uid}.notificationPreferences`
// (via services/userProfileStore) + miroir localStorage pour un affichage instantané
// hors-ligne / avant chargement du profil. Ce module ne gère QUE la partie pure
// (defaults, sanitize, localStorage) — la partie Firestore vit dans userProfileStore.
//
// TODO(backend) : aucun envoi d'email n'est encore branché côté serveur pour ces
// préférences. Elles sont stockées et prêtes à être consommées par un futur
// service de notifications (cron résumé hebdo, alertes KPI rouge, newsletter).

export type NotificationPreferences = {
  /** Email récapitulatif chaque lundi. Défaut : OFF. */
  weeklySummary: boolean;
  /** Notifier quand un indicateur clé passe en zone rouge. Défaut : ON. */
  financialAlerts: boolean;
  /** Recevoir les nouveautés produit Vyzor. Défaut : OFF. */
  productUpdates: boolean;
};

const NOTIFICATION_PREFERENCES_STORAGE_KEY = "quantis.notificationPreferences";

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  weeklySummary: false,
  financialAlerts: true,
  productUpdates: false
};

export function sanitizeNotificationPreferences(
  candidate: Partial<NotificationPreferences> | null | undefined
): NotificationPreferences {
  const source = candidate ?? {};
  return {
    weeklySummary:
      source.weeklySummary === undefined
        ? DEFAULT_NOTIFICATION_PREFERENCES.weeklySummary
        : Boolean(source.weeklySummary),
    financialAlerts:
      source.financialAlerts === undefined
        ? DEFAULT_NOTIFICATION_PREFERENCES.financialAlerts
        : Boolean(source.financialAlerts),
    productUpdates:
      source.productUpdates === undefined
        ? DEFAULT_NOTIFICATION_PREFERENCES.productUpdates
        : Boolean(source.productUpdates)
  };
}

export function loadNotificationPreferences(): NotificationPreferences {
  if (typeof window === "undefined") {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }

  const raw = window.localStorage.getItem(NOTIFICATION_PREFERENCES_STORAGE_KEY);
  if (!raw) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }

  try {
    return sanitizeNotificationPreferences(JSON.parse(raw) as Partial<NotificationPreferences>);
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
}

export function saveNotificationPreferencesLocal(
  preferences: NotificationPreferences
): NotificationPreferences {
  const sanitized = sanitizeNotificationPreferences(preferences);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(
      NOTIFICATION_PREFERENCES_STORAGE_KEY,
      JSON.stringify(sanitized)
    );
  }
  return sanitized;
}
