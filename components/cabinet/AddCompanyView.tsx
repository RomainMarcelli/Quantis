// File: components/cabinet/AddCompanyView.tsx
// Role: picker multi-source pour ajouter une entreprise au cabinet.
// La liste des sources vient de `lib/config/data-sources.ts` — activable
// via `enabled` sans toucher au composant.
//
// Types de source :
//   - oauth      → redirect vers l'endpoint /authorize-url du provider
//   - api_key    → redirect vers /cabinet/entreprises/ajouter/{provider}
//                  (page form clé API, à créer par provider)
//   - file_upload→ redirect vers /cabinet/entreprises/ajouter/manuel?source=…
//
// DA — "Marketplace de connecteurs" : grille de tuiles HOMOGÈNES (toutes la
// même taille) où le LOGO de marque est l'élément héros de chaque carte (grand
// plateau centré). Pennylane reste une tuile comme les autres mais reçoit un
// liseré or + badge "Recommandé" (pas une carte géante — l'utilisateur veut
// tout visible rapidement et tout de même taille). Sections à médaillon +
// compteur, stagger d'entrée global, hover premium (élévation + bordure or).
//
// Notes DA : 100% tokens --app-* ; or unifié sur --app-brand-gold-deep.
// Bandeau d'erreur en color-mix(var(--app-danger)) (flippe en clair). Tuiles
// interactives = recette glass à la main (PAS .precision-card) pour maîtriser
// le hover sans collision avec .precision-card:hover.
//
"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Database,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  Plug,
  Sparkles,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { useAccountType } from "@/hooks/useAccountType";
import { ROUTES } from "@/lib/config/routes";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import {
  getEnabledDataSources,
  DATA_SOURCES,
  type DataSource,
} from "@/lib/config/data-sources";

// Provider mis en avant (liseré or + badge "Recommandé"), même taille de tuile.
const RECOMMENDED_PROVIDER = "pennylane_firm";

// Erreurs OAuth Pennylane Firm renvoyées par le callback (?error=...).
const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  user_denied: "Vous avez refusé l'autorisation sur Pennylane.",
  missing_params: "Paramètres OAuth manquants côté Pennylane.",
  state_invalid: "Session OAuth invalide ou expirée. Réessayez.",
  state_expired: "Délai d'autorisation dépassé. Réessayez.",
  provider_mismatch: "Erreur OAuth (provider incohérent).",
  oauth_failed: "Échec de l'échange OAuth. Réessayez ou contactez le support.",
};

// ─── Métadonnées visuelles par provider ───────────────────────────────────
// On NE modifie PAS data-sources.ts : tout le mapping logo/icône vit ici.
//   - `logo`  : logo de marque officiel (variante light + dark optionnelle).
//               dark = null → le logo light reste lisible sur fond sombre
//               (cas Pennylane, monochrome haut contraste).
//   - `icon`  : icône lucide de secours pour les sources sans logo de marque
//               (Import FEC, Excel/PDF) — rendue sur le même plateau héros.
type ProviderVisual = {
  logo: { light: string; dark: string | null } | null;
  icon: LucideIcon;
};

const PROVIDER_VISUALS: Record<string, ProviderVisual> = {
  pennylane_firm: {
    logo: { light: "/images/integrations/pennylane.png", dark: null },
    icon: Plug,
  },
  myunisoft: {
    logo: {
      light: "/images/integrations/myunisoft.png",
      dark: "/images/integrations/myunisoft-dark.webp",
    },
    icon: KeyRound,
  },
  odoo: {
    logo: {
      light: "/images/integrations/odoo.svg",
      dark: "/images/integrations/odoo-dark.svg",
    },
    icon: Database,
  },
  tiime: {
    logo: {
      light: "/images/integrations/tiime.svg",
      dark: "/images/integrations/tiime-dark.svg",
    },
    icon: Clock,
  },
  fec: { logo: null, icon: FileText },
  static_file: { logo: null, icon: FileSpreadsheet },
};

function providerVisual(provider: string): ProviderVisual {
  return PROVIDER_VISUALS[provider] ?? { logo: null, icon: Database };
}

// Libellé + icône du mode de connexion (badge de type discret en coin).
function typeBadge(source: DataSource): { label: string; icon: LucideIcon } {
  if (!source.enabled) return { label: "Bientôt", icon: Lock };
  switch (source.type) {
    case "oauth":
      return { label: "Connexion auto", icon: Plug };
    case "api_key":
      return { label: "Clé API", icon: KeyRound };
    case "file_upload":
      return { label: "Upload fichier", icon: Upload };
    default:
      return { label: "Connexion", icon: Plug };
  }
}

export function AddCompanyView() {
  const router = useRouter();
  const { accountType, loading: accountLoading } = useAccountType();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Provider en cours de traitement → spinner ciblé sur la bonne carte.
  const [pendingProvider, setPendingProvider] = useState<string | null>(null);

  // Erreur OAuth Firm renvoyée par le callback. On lit window.location.search
  // (et non useSearchParams) pour ne pas forcer de Suspense boundary parent.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const code = new URLSearchParams(window.location.search).get("error");
    if (code) setError(OAUTH_ERROR_MESSAGES[code] ?? `Erreur OAuth : ${code}`);
  }, []);

  // Garde firm_member-only.
  if (!accountLoading && accountType !== ACCOUNT_TYPES.FIRM_MEMBER) {
    router.replace(ROUTES.SYNTHESE);
    return null;
  }

  const enabled = getEnabledDataSources();
  const disabled = DATA_SOURCES.filter((s) => !s.enabled);
  const automated = enabled.filter((s) => s.type === "oauth" || s.type === "api_key");
  const manual = enabled.filter((s) => s.type === "file_upload");

  async function handleOAuth(source: DataSource): Promise<void> {
    setBusy(true);
    setPendingProvider(source.provider);
    setError(null);
    // Ouvre l'onglet AVANT tout await (popup blocker) — Vyzor reste sur
    // cet écran, Pennylane s'affiche dans un nouvel onglet qui se fermera
    // tout seul après le callback.
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setError(
        "Le navigateur a bloqué l'ouverture de l'onglet Pennylane. Autorisez les popups et réessayez.",
      );
      setBusy(false);
      setPendingProvider(null);
      return;
    }
    try {
      if (source.provider !== "pennylane_firm") {
        throw new Error(`OAuth ${source.name} non encore câblé. Contactez le support.`);
      }
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée — reconnectez-vous.");
      const res = await fetch(ROUTES.API_OAUTH_AUTHORIZE, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) throw new Error("Échec de l'init OAuth.");
      const { authorizeUrl } = (await res.json()) as { authorizeUrl: string };
      if (!popup.closed) {
        try { popup.opener = null; } catch { /* cross-origin once redirected */ }
        popup.location.href = authorizeUrl;
      }
      // Vyzor reste sur la page courante — pas de redirection ici.
      setBusy(false);
      setPendingProvider(null);
    } catch (err) {
      popup.close();
      setError(err instanceof Error ? err.message : "Erreur OAuth.");
      setBusy(false);
      setPendingProvider(null);
    }
  }

  function handleApiKey(source: DataSource): void {
    // Pour l'instant, les API-key providers (MyU…) renvoient sur la page
    // d'ajout manuel — la création de la Company + collecte du token sera
    // déléguée à une page dédiée par provider quand le pipeline sera prêt.
    router.push(`${ROUTES.CABINET_ADD_COMPANY_MANUAL}?source=${encodeURIComponent(source.provider)}`);
  }

  function handleFileUpload(source: DataSource): void {
    router.push(`${ROUTES.CABINET_ADD_COMPANY_MANUAL}?source=${encodeURIComponent(source.provider)}`);
  }

  function clickSource(source: DataSource): void {
    if (!source.enabled) return;
    switch (source.type) {
      case "oauth":
        void handleOAuth(source);
        break;
      case "api_key":
        handleApiKey(source);
        break;
      case "file_upload":
        handleFileUpload(source);
        break;
    }
  }

  // Stagger global : un compteur unique traverse toutes les grilles → cascade
  // continue à l'arrivée (la 1re carte d'« Import manuel » prolonge le compteur).
  let staggerIndex = 0;
  const nextDelay = () => staggerIndex++ * 45;

  function renderCard(s: DataSource, opts: { interactive: boolean }): ReactNode {
    return (
      <SourceCard
        key={s.id}
        source={s}
        busy={opts.interactive ? busy : false}
        pending={pendingProvider === s.provider}
        recommended={s.provider === RECOMMENDED_PROVIDER && s.enabled}
        delayMs={nextDelay()}
        onClick={opts.interactive ? () => clickSource(s) : () => undefined}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl pb-12">
      {/* ─── Retour ─────────────────────────────────────────────────────── */}
      <button
        type="button"
        onClick={() => router.push(ROUTES.CABINET_PORTFOLIO)}
        className="vyzor-section-reveal group mb-4 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors"
        style={{ color: "var(--app-text-tertiary)" }}
        onMouseEnter={(e) => { e.currentTarget.style.color = "var(--app-text-secondary)"; }}
        onMouseLeave={(e) => { e.currentTarget.style.color = "var(--app-text-tertiary)"; }}
      >
        <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
        Retour au portefeuille
      </button>

      {/* ─── En-tête ────────────────────────────────────────────────────── */}
      <header className="vyzor-fade-up mb-6">
        <div
          className="mb-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em]"
          style={{
            color: "var(--app-brand-gold-deep)",
            backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
            border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 28%)",
          }}
        >
          <Sparkles className="h-3 w-3" aria-hidden />
          Connecteurs comptables
        </div>
        <h1
          className="text-2xl font-semibold tracking-tight md:text-3xl"
          style={{ color: "var(--app-text-primary)" }}
        >
          Ajouter une entreprise
        </h1>
        <p className="mt-1.5 max-w-xl text-sm leading-relaxed" style={{ color: "var(--app-text-secondary)" }}>
          Choisissez comment importer les données comptables de votre client.
        </p>
      </header>

      {/* ─── Bandeau d'erreur OAuth ─────────────────────────────────────── */}
      {error ? (
        <div
          role="alert"
          className="vyzor-block-enter-12 mb-6 flex items-start gap-2.5 rounded-xl p-3.5 text-xs"
          style={{
            backgroundColor: "color-mix(in srgb, var(--app-danger) 10%, transparent)",
            color: "var(--app-danger)",
            border: "1px solid color-mix(in srgb, var(--app-danger) 32%, transparent)",
          }}
        >
          <Lock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="leading-relaxed">{error}</span>
        </div>
      ) : null}

      <div className="flex flex-col gap-7" data-tour-id="add-company-sources">
        {/* ─── Connexion automatique ───────────────────────────────────── */}
        {automated.length > 0 ? (
          <Section
            title="Connexion automatique"
            subtitle="Synchronisation continue depuis le logiciel comptable"
            count={automated.length}
            icon={Plug}
          >
            {automated.map((s) => renderCard(s, { interactive: true }))}
          </Section>
        ) : null}

        {/* ─── Import manuel ───────────────────────────────────────────── */}
        {manual.length > 0 ? (
          <Section
            title="Import manuel"
            subtitle="Déposez un fichier comptable à analyser (FEC, Excel ou PDF)"
            count={manual.length}
            icon={Upload}
          >
            {manual.map((s) => renderCard(s, { interactive: true }))}
          </Section>
        ) : null}

        {/* ─── Bientôt disponible ──────────────────────────────────────── */}
        {disabled.length > 0 ? (
          <Section
            title="Bientôt disponible"
            subtitle="Connecteurs en cours d'intégration"
            count={disabled.length}
            icon={Clock}
          >
            {disabled.map((s) => renderCard(s, { interactive: false }))}
          </Section>
        ) : null}
      </div>
    </div>
  );
}

// ─── Section : médaillon + titre + compteur + sous-titre, puis grille ───────
function Section({
  title,
  subtitle,
  count,
  icon: Icon,
  children,
}: {
  title: string;
  subtitle: string;
  count: number;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="vyzor-section-reveal mb-3 flex items-center gap-2.5">
        <span
          aria-hidden
          className="inline-flex h-6 w-6 items-center justify-center rounded-lg"
          style={{
            color: "var(--app-brand-gold-deep)",
            backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 10%)",
            border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 24%)",
          }}
        >
          <Icon className="h-3 w-3" />
        </span>
        <div className="flex items-baseline gap-2">
          <h2
            className="text-[11px] font-semibold uppercase tracking-[0.14em]"
            style={{ color: "var(--app-text-secondary)" }}
          >
            {title}
          </h2>
          <span
            className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums"
            style={{
              color: "var(--app-text-tertiary)",
              backgroundColor: "var(--app-surface-medium)",
            }}
          >
            {count}
          </span>
        </div>
        <span
          className="hidden flex-1 truncate text-xs sm:block"
          style={{ color: "var(--app-text-tertiary)" }}
        >
          {subtitle}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {children}
      </div>
    </section>
  );
}

// ─── Plateau logo héros ──────────────────────────────────────────────────────
// Plateau blanc en jour / translucide en nuit, logo de marque officiel centré
// (next/image fill) avec variantes dark/light via Tailwind `dark:`. Sources
// sans logo (FEC, Excel/PDF) → icône lucide or sur le même plateau. Hauteur
// FIXE (h-14) → toutes les tuiles ont la même taille.
function ProviderHero({ source }: { source: DataSource }) {
  const { logo, icon: Icon } = providerVisual(source.provider);
  const plate =
    "relative flex h-14 w-full items-center justify-center overflow-hidden rounded-xl border border-quantis-border bg-white transition-colors duration-300 dark:border-white/10 dark:bg-white/[0.06]";

  if (!logo) {
    return (
      <div className={plate}>
        <Icon className="h-7 w-7" style={{ color: "var(--app-brand-gold-deep)" }} aria-hidden />
      </div>
    );
  }

  const hasDark = logo.dark !== null;
  return (
    <div className={plate}>
      <Image
        src={logo.light}
        alt={`Logo ${source.name}`}
        fill
        sizes="(min-width: 1024px) 240px, (min-width: 640px) 50vw, 90vw"
        className={`object-contain p-3 ${hasDark ? "dark:hidden" : ""}`}
      />
      {hasDark && logo.dark ? (
        <Image
          src={logo.dark}
          alt={`Logo ${source.name}`}
          fill
          sizes="(min-width: 1024px) 240px, (min-width: 640px) 50vw, 90vw"
          className="hidden object-contain p-3 dark:block"
        />
      ) : null}
    </div>
  );
}

// ─── Carte source (tuile homogène) ──────────────────────────────────────────
// Toutes les tuiles ont la MÊME taille : plateau logo h-14, description tronquée
// à 2 lignes, CTA poussé en bas (mt-auto), min-height commune. La tuile
// "recommandée" (Pennylane) ne change PAS de taille — juste un liseré or + badge.
// Entrée stagger (.vyzor-fade-up + animationDelay), hover premium (élévation +
// bordure or). Recette glass à la main (PAS .precision-card) pour éviter la
// collision avec .precision-card:hover (transition all .5s + ::after gradient).
function SourceCard({
  source,
  busy,
  pending,
  recommended,
  delayMs,
  onClick,
}: {
  source: DataSource;
  busy: boolean;
  pending: boolean;
  recommended: boolean;
  delayMs: number;
  onClick: () => void;
}) {
  const isDisabled = !source.enabled;
  const inactive = isDisabled || busy;
  const badge = typeBadge(source);
  const BadgeIcon = badge.icon;
  // Bordure au repos : or dilué pour la tuile recommandée, neutre sinon.
  const restBorder = recommended
    ? "rgb(var(--app-brand-gold-deep-rgb) / 45%)"
    : "var(--app-border)";

  function applyHover(el: HTMLButtonElement, on: boolean) {
    if (inactive) return;
    el.style.borderColor = on ? "rgb(var(--app-brand-gold-deep-rgb) / 60%)" : restBorder;
    // Pas de scale (flou perçu sur logo/texte). Élévation translateY seule.
    el.style.transform = on ? "translateY(-3px)" : "translateY(0)";
    el.style.boxShadow = on
      ? "0 16px 34px -22px rgb(var(--app-brand-gold-deep-rgb) / 45%)"
      : "";
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={inactive}
      aria-label={`${source.name} — ${recommended ? "Recommandé, " : ""}${badge.label}`}
      aria-disabled={isDisabled}
      className="vyzor-fade-up group relative flex h-full min-h-[168px] flex-col gap-3 rounded-2xl p-4 text-left"
      style={{
        animationDelay: `${delayMs}ms`,
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
        border: `1px solid ${restBorder}`,
        backdropFilter: "blur(24px)",
        transition:
          "transform 260ms cubic-bezier(0.16,1,0.3,1), border-color 260ms ease, box-shadow 260ms ease, opacity 260ms ease",
        cursor: isDisabled ? "not-allowed" : busy ? "wait" : "pointer",
        opacity: isDisabled ? 0.6 : busy && !pending ? 0.65 : 1,
      }}
      onMouseEnter={(e) => applyHover(e.currentTarget, true)}
      onMouseLeave={(e) => applyHover(e.currentTarget, false)}
      onFocus={(e) => applyHover(e.currentTarget, true)}
      onBlur={(e) => applyHover(e.currentTarget, false)}
    >
      {/* Badge en coin : "Recommandé" (or plein) pour la tuile mise en avant,
          sinon le type de connexion (discret). */}
      <span
        className="absolute right-3 top-3 z-10 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide"
        style={
          recommended
            ? {
                color: "var(--app-brand-gold-deep)",
                border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 45%)",
                backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 16%)",
              }
            : {
                color: isDisabled ? "var(--app-text-tertiary)" : "var(--app-brand-gold-deep)",
                border: isDisabled
                  ? "1px solid var(--app-border)"
                  : "1px solid rgb(var(--app-brand-gold-deep-rgb) / 28%)",
                backgroundColor: isDisabled
                  ? "var(--app-surface-soft)"
                  : "rgb(var(--app-brand-gold-deep-rgb) / 10%)",
              }
        }
      >
        {recommended ? <Sparkles className="h-2.5 w-2.5" aria-hidden /> : <BadgeIcon className="h-2.5 w-2.5" aria-hidden />}
        {recommended ? "Recommandé" : badge.label}
      </span>

      {/* Logo de marque — élément héros de la carte (hauteur fixe). */}
      <ProviderHero source={source} />

      {/* Nom + description (tronquée à 2 lignes pour garder les tuiles égales). */}
      <div className="flex-1">
        <h3
          className="text-sm font-semibold leading-tight"
          style={{ color: "var(--app-text-primary)" }}
        >
          {source.name}
        </h3>
        <p
          className="mt-1 line-clamp-2 text-xs leading-relaxed"
          style={{ color: "var(--app-text-secondary)" }}
        >
          {source.description}
        </p>
      </div>

      {/* CTA — glisse au hover (carte active). */}
      {isDisabled ? (
        <span
          className="mt-auto inline-flex items-center gap-1.5 text-xs font-medium"
          style={{ color: "var(--app-text-tertiary)" }}
        >
          <Lock className="h-3 w-3" aria-hidden />
          Indisponible
        </span>
      ) : (
        <span
          className="mt-auto inline-flex items-center gap-1.5 text-xs font-semibold transition-all duration-300 group-hover:gap-2.5"
          style={{ color: pending ? "var(--app-text-secondary)" : "var(--app-brand-gold-deep)" }}
        >
          {pending ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              Connexion…
            </>
          ) : (
            <>
              Choisir
              <ArrowRight
                className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-0.5"
                aria-hidden
              />
            </>
          )}
        </span>
      )}
    </button>
  );
}
