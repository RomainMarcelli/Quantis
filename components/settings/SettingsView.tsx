// File: components/settings/SettingsView.tsx
// Role: page de paramètres applicatifs — redesign 16/06/2026.
//
// Sections (chacune = une precision-card avec en-tête icône + titre + sous-titre) :
//   1. Préférences métier  : exercice fiscal (select), ouvrir le tableau de bord
//      après import (toggle), format d'export PDF/Word (select), + section debug
//      (toggle, UNIQUEMENT en dev).
//   2. Notifications        : résumé hebdo / alertes financières / mises à jour
//      produit (toggles, auto-save best-effort profil Firestore + miroir local).
//   3. Affichage            : thème sombre/clair (auto-save) + relancer le guide.
//   4. Mon compte           : raccourcis vers /account (infos, suppression) +
//      changement de mot de passe (envoi d'un email de réinitialisation).
//
// DA : 100 % tokens --app-* (rendu correct dark ET light), lucide-react,
// touch ≥ 44px, prefers-reduced-motion respecté via les composants réutilisés.
"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  KeyRound,
  Loader2,
  Moon,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sun,
  UserCog
} from "lucide-react";
import { useRouter } from "next/navigation";
import { MobilePageBurger, MobilePageNavDrawer } from "@/components/layout/MobilePageNav";
import { Toggle } from "@/components/ui/Toggle";
import { FeedbackToast } from "@/components/ui/FeedbackToast";
import { useProductTour } from "@/hooks/useProductTour";
import { useTheme } from "@/hooks/useTheme";
import { firebaseAuthGateway } from "@/services/auth";
import { requestPasswordReset } from "@/lib/auth/passwordReset";
import { getUserProfile, saveUserNotificationPreferences } from "@/services/userProfileStore";
import { ROUTES } from "@/lib/config/routes";
import {
  type ExportFormat,
  type AppPreferences,
  loadAppPreferences,
  resetAppPreferences,
  saveAppPreferences
} from "@/lib/settings/appPreferences";
import {
  type NotificationPreferences,
  loadNotificationPreferences,
  saveNotificationPreferencesLocal
} from "@/lib/settings/notificationPreferences";

type ToastState = { type: "success" | "error" | "info"; message: string } | null;

// Section debug réservée au développement (jamais exposée aux utilisateurs en
// production). `process.env.NODE_ENV` est inliné au build par Next.js.
const IS_DEV = process.env.NODE_ENV === "development";

// Années proposées pour l'exercice fiscal par défaut (au lieu d'un input libre).
const FISCAL_YEAR_OPTIONS = [2023, 2024, 2025, 2026, 2027];

export function SettingsView() {
  const router = useRouter();
  const { isDark, setTheme } = useTheme();
  const { restartTour } = useProductTour();

  const [preferences, setPreferences] = useState<AppPreferences>(() => loadAppPreferences());
  const [notifications, setNotifications] = useState<NotificationPreferences>(() =>
    loadNotificationPreferences()
  );
  const [saving, setSaving] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timeout = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  // Hydrate les préférences de notification depuis le profil Firestore si elles
  // y existent (sinon on garde le miroir localStorage chargé en initial state).
  useEffect(() => {
    const user = firebaseAuthGateway.getCurrentUser();
    if (!user) {
      return;
    }
    let cancelled = false;
    void getUserProfile(user.uid)
      .then((profile) => {
        if (cancelled || !profile?.notificationPreferences) {
          return;
        }
        setNotifications(profile.notificationPreferences);
        saveNotificationPreferencesLocal(profile.notificationPreferences);
      })
      .catch(() => {
        /* best-effort : le miroir localStorage reste la source de repli */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function updatePreference<Key extends keyof AppPreferences>(key: Key, value: AppPreferences[Key]) {
    setPreferences((current) => ({ ...current, [key]: value }));
  }

  function handleSavePreferences() {
    setSaving(true);
    try {
      const saved = saveAppPreferences(preferences);
      setPreferences(saved);
      setToast({ type: "success", message: "Paramètres enregistrés avec succès." });
    } catch {
      setToast({ type: "error", message: "Impossible d'enregistrer les paramètres." });
    } finally {
      setSaving(false);
    }
  }

  function handleResetPreferences() {
    setPreferences(resetAppPreferences());
    setToast({ type: "info", message: "Préférences métier réinitialisées." });
  }

  // Notifications : auto-save (miroir local immédiat + profil Firestore best-effort).
  function updateNotification(key: keyof NotificationPreferences, value: boolean) {
    const next = { ...notifications, [key]: value };
    setNotifications(next);
    saveNotificationPreferencesLocal(next);
    const user = firebaseAuthGateway.getCurrentUser();
    if (user) {
      void saveUserNotificationPreferences(user.uid, next).catch(() => {
        /* best-effort : le miroir localStorage garantit la persistance locale */
      });
    }
    setToast({ type: "info", message: "Préférence de notification enregistrée." });
  }

  // Changer le mot de passe = envoyer un email de réinitialisation à l'adresse
  // du compte (même flux éprouvé que « mot de passe oublié »).
  async function handleChangePassword() {
    if (sendingReset) {
      return;
    }
    const user = firebaseAuthGateway.getCurrentUser();
    const email = user?.email;
    if (!email) {
      setToast({ type: "error", message: "Adresse email du compte introuvable." });
      return;
    }
    setSendingReset(true);
    try {
      const result = await requestPasswordReset(firebaseAuthGateway, { email });
      if (result.success) {
        setToast({
          type: "success",
          message: `Email de réinitialisation envoyé à ${email}. Pensez à vérifier vos spams.`
        });
      } else {
        setToast({
          type: "error",
          message:
            result.errors.general || result.errors.email || "Envoi de l'email impossible. Réessayez."
        });
      }
    } catch {
      setToast({ type: "error", message: "Envoi de l'email impossible. Réessayez." });
    } finally {
      setSendingReset(false);
    }
  }

  function goBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push(ROUTES.ANALYSIS ?? "/analysis");
    }
  }

  return (
    <section
      className="premium-analysis-root relative space-y-4 overflow-hidden rounded-2xl p-3 sm:space-y-5 md:p-8"
    >
      <div className="noise-overlay" aria-hidden="true" />
      <div className="spotlight" aria-hidden="true" />
      {toast ? <FeedbackToast type={toast.type} message={toast.message} /> : null}

      <MobilePageNavDrawer />

      {/* Mobile : burger + retour. Desktop : retour dans le header ci-dessous. */}
      <div className="relative z-10 flex items-center gap-2 lg:hidden">
        <MobilePageBurger />
        <BackButton onClick={goBack} compact />
      </div>

      {/* ─── En-tête ──────────────────────────────────────────────────────── */}
      <header
        className="precision-card relative z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5"
        style={{ border: "1px solid var(--app-border)" }}
      >
        <div className="flex items-center gap-3">
          <SectionIcon icon={SlidersHorizontal} />
          <div>
            <h1 className="text-2xl font-semibold" style={{ color: "var(--app-text-primary)" }}>
              Paramètres
            </h1>
            <p className="text-sm" style={{ color: "var(--app-text-secondary)" }}>
              Configuration de votre espace Vyzor.
            </p>
          </div>
        </div>
        <div className="hidden lg:block">
          <BackButton onClick={goBack} />
        </div>
      </header>

      {/* ─── 1. Préférences métier ────────────────────────────────────────── */}
      <SectionCard
        icon={SlidersHorizontal}
        title="Préférences métier"
        subtitle="Comportements par défaut de l'analyse et des exports."
      >
        <SettingRow
          label="Exercice fiscal par défaut"
          description="Présélectionne l'année dans les écrans de filtre."
        >
          <select
            value={preferences.defaultFiscalYear ?? ""}
            onChange={(event) =>
              updatePreference(
                "defaultFiscalYear",
                event.target.value ? Number(event.target.value) : null
              )
            }
            className="rounded-lg px-3 text-sm outline-none"
            style={fieldStyle}
            aria-label="Exercice fiscal par défaut"
          >
            <option value="">Aucun</option>
            {FISCAL_YEAR_OPTIONS.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </SettingRow>

        <SettingRow
          label="Ouvrir le tableau de bord après import"
          description="Redirige automatiquement vers le tableau de bord après l'import d'un fichier."
        >
          <Toggle
            checked={preferences.autoOpenAnalysisAfterUpload}
            onChange={(next) => updatePreference("autoOpenAnalysisAfterUpload", next)}
            ariaLabel="Ouvrir le tableau de bord après import"
          />
        </SettingRow>

        <SettingRow
          label="Format d'export préféré"
          description="Format proposé par défaut pour vos rapports."
          isLast={!IS_DEV}
        >
          <select
            value={preferences.preferredExportFormat}
            onChange={(event) =>
              updatePreference("preferredExportFormat", event.target.value as ExportFormat)
            }
            className="rounded-lg px-3 text-sm outline-none"
            style={fieldStyle}
            aria-label="Format d'export préféré"
          >
            <option value="pdf">PDF (.pdf)</option>
            <option value="docx">Word (.docx)</option>
          </select>
        </SettingRow>

        {IS_DEV ? (
          <SettingRow
            label="Afficher la section debug"
            description="Dev uniquement : expose rawData / mappedData / kpis dans les vues d'analyse."
            isLast
          >
            <Toggle
              checked={preferences.showDebugSection}
              onChange={(next) => updatePreference("showDebugSection", next)}
              ariaLabel="Afficher la section debug"
            />
          </SettingRow>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={handleResetPreferences} style={secondaryButtonStyle} className={secondaryButtonClass}>
            <RotateCcw className="h-4 w-4" />
            Réinitialiser
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSavePreferences}
            style={primaryButtonStyle}
            className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </SectionCard>

      {/* ─── 2. Notifications ─────────────────────────────────────────────── */}
      <SectionCard
        icon={Bell}
        title="Notifications"
        subtitle="Choisissez ce que Vyzor vous envoie. Enregistré automatiquement."
      >
        <SettingRow
          label="Résumé hebdomadaire"
          description="Recevoir un email récapitulatif chaque lundi."
        >
          <Toggle
            checked={notifications.weeklySummary}
            onChange={(next) => updateNotification("weeklySummary", next)}
            ariaLabel="Résumé hebdomadaire"
          />
        </SettingRow>
        <SettingRow
          label="Alertes financières"
          description="Être notifié quand un indicateur clé passe en zone rouge."
        >
          <Toggle
            checked={notifications.financialAlerts}
            onChange={(next) => updateNotification("financialAlerts", next)}
            ariaLabel="Alertes financières"
          />
        </SettingRow>
        <SettingRow
          label="Mises à jour produit"
          description="Recevoir les nouveautés et améliorations de Vyzor."
          isLast
        >
          <Toggle
            checked={notifications.productUpdates}
            onChange={(next) => updateNotification("productUpdates", next)}
            ariaLabel="Mises à jour produit"
          />
        </SettingRow>
      </SectionCard>

      {/* ─── 3. Affichage ─────────────────────────────────────────────────── */}
      <SectionCard
        icon={Palette}
        title="Affichage"
        subtitle="Apparence de l'interface et aide à la prise en main."
      >
        <SettingRow
          label="Thème d'affichage"
          description="Basculer entre mode sombre et clair. Le choix est sauvegardé automatiquement."
        >
          <button
            type="button"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors"
            style={{ ...secondaryButtonStyle, minHeight: 44 }}
            aria-label={isDark ? "Passer en mode clair" : "Passer en mode sombre"}
            title={isDark ? "Passer en mode clair" : "Passer en mode sombre"}
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {isDark ? "Mode sombre" : "Mode clair"}
          </button>
        </SettingRow>
        <SettingRow
          label="Guide interactif"
          description="Relancer le tour produit pour revoir la navigation et les blocs clés."
          isLast
        >
          <button
            type="button"
            onClick={restartTour}
            style={{ ...primaryButtonStyle, minHeight: 44 }}
            className={primaryButtonClass}
          >
            <ArrowRight className="h-4 w-4" />
            Revoir le guide
          </button>
        </SettingRow>
      </SectionCard>

      {/* ─── 4. Mon compte ────────────────────────────────────────────────── */}
      <SectionCard
        icon={UserCog}
        title="Mon compte"
        subtitle="Vos informations personnelles se gèrent dans l'espace Compte."
      >
        <SettingRow
          label="Modifier mes informations"
          description="Nom, secteur, entreprise… dans l'espace Compte."
        >
          <button
            type="button"
            onClick={() => router.push(ROUTES.ACCOUNT ?? "/account")}
            style={{ ...secondaryButtonStyle, minHeight: 44 }}
            className={secondaryButtonClass}
          >
            Ouvrir
            <ArrowRight className="h-4 w-4" />
          </button>
        </SettingRow>
        <SettingRow
          label="Changer mon mot de passe"
          description="Reçoit un email pour définir un nouveau mot de passe en toute sécurité."
        >
          <button
            type="button"
            disabled={sendingReset}
            onClick={() => void handleChangePassword()}
            style={{ ...secondaryButtonStyle, minHeight: 44 }}
            className={`${secondaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
          >
            {sendingReset ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {sendingReset ? "Envoi…" : "Envoyer l'email"}
          </button>
        </SettingRow>
        <SettingRow
          label={
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5" style={{ color: "var(--app-danger)" }} aria-hidden />
              Supprimer mon compte
            </span>
          }
          description="Action irréversible. La suppression se confirme dans l'espace Compte."
          isLast
        >
          <button
            type="button"
            onClick={() => router.push(ROUTES.ACCOUNT ?? "/account")}
            className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors"
            style={{
              minHeight: 44,
              border: "1px solid color-mix(in srgb, var(--app-danger) 45%, transparent)",
              backgroundColor: "color-mix(in srgb, var(--app-danger) 12%, transparent)",
              color: "var(--app-danger)"
            }}
            aria-label="Supprimer mon compte (ouvre l'espace Compte)"
          >
            Supprimer
            <ArrowRight className="h-4 w-4" />
          </button>
        </SettingRow>
      </SectionCard>
    </section>
  );
}

// ─── Styles partagés (tokens --app-*) ───────────────────────────────────────
const fieldStyle: React.CSSProperties = {
  minHeight: 44,
  border: "1px solid var(--app-border-strong)",
  backgroundColor: "var(--app-surface-soft)",
  color: "var(--app-text-primary)"
};

const primaryButtonStyle: React.CSSProperties = {
  minHeight: 40,
  border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
  backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
  color: "var(--app-brand-gold-deep)"
};
const primaryButtonClass =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-medium transition-colors";

const secondaryButtonStyle: React.CSSProperties = {
  minHeight: 40,
  border: "1px solid var(--app-border-strong)",
  backgroundColor: "var(--app-surface-soft)",
  color: "var(--app-text-primary)"
};
const secondaryButtonClass =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors";

// ─── Sous-composants ─────────────────────────────────────────────────────────
function SectionIcon({ icon: Icon }: { icon: typeof SlidersHorizontal }) {
  return (
    <span
      aria-hidden
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
      style={{
        backgroundColor: "var(--app-surface-soft)",
        border: "1px solid var(--app-border)",
        color: "var(--app-brand-gold-deep)"
      }}
    >
      <Icon className="h-5 w-5" />
    </span>
  );
}

function SectionCard({
  icon: Icon,
  title,
  subtitle,
  children
}: {
  icon: typeof SlidersHorizontal;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="precision-card relative z-10 rounded-2xl p-5"
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
        border: "1px solid var(--app-border)"
      }}
    >
      <div className="flex items-center gap-3">
        <SectionIcon icon={Icon} />
        <div className="min-w-0">
          <h2
            className="text-sm font-semibold uppercase tracking-wide"
            style={{ color: "var(--app-text-primary)" }}
          >
            {title}
          </h2>
          <p className="text-xs" style={{ color: "var(--app-text-secondary)" }}>
            {subtitle}
          </p>
        </div>
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function SettingRow({
  label,
  description,
  children,
  isLast
}: {
  label: React.ReactNode;
  description?: string;
  children: React.ReactNode;
  isLast?: boolean;
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 py-3.5"
      style={{ borderBottom: isLast ? undefined : "1px solid var(--app-border)" }}
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium" style={{ color: "var(--app-text-primary)" }}>
          {label}
        </div>
        {description ? (
          <p className="mt-0.5 text-xs leading-relaxed" style={{ color: "var(--app-text-secondary)" }}>
            {description}
          </p>
        ) : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function BackButton({ onClick, compact }: { onClick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg font-medium transition-colors ${
        compact ? "h-9 px-2.5 text-xs" : "px-3 text-sm"
      }`}
      style={{
        minHeight: compact ? 36 : 44,
        border: "1px solid var(--app-border-strong)",
        backgroundColor: "var(--app-surface-soft)",
        color: "var(--app-text-secondary)"
      }}
    >
      <ArrowLeft className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
      Retour
    </button>
  );
}
