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
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Clock,
  Database,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  Plug,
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

// Erreurs OAuth Pennylane Firm renvoyées par le callback (?error=...).
const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  user_denied: "Vous avez refusé l'autorisation sur Pennylane.",
  missing_params: "Paramètres OAuth manquants côté Pennylane.",
  state_invalid: "Session OAuth invalide ou expirée. Réessayez.",
  state_expired: "Délai d'autorisation dépassé. Réessayez.",
  provider_mismatch: "Erreur OAuth (provider incohérent).",
  oauth_failed: "Échec de l'échange OAuth. Réessayez ou contactez le support.",
};

export function AddCompanyView() {
  const router = useRouter();
  const { accountType, loading: accountLoading } = useAccountType();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    } catch (err) {
      popup.close();
      setError(err instanceof Error ? err.message : "Erreur OAuth.");
      setBusy(false);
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

  return (
    <div className="mx-auto w-full max-w-3xl">
      <button
        type="button"
        onClick={() => router.push(ROUTES.CABINET_PORTFOLIO)}
        className="mb-4 inline-flex items-center gap-1.5 text-xs"
        style={{ color: "var(--app-text-tertiary)" }}
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Retour au portefeuille
      </button>

      <div className="mb-6">
        <h1
          className="text-2xl font-semibold md:text-3xl"
          style={{ color: "var(--app-text-primary)" }}
        >
          Ajouter une entreprise
        </h1>
        <p className="mt-2 text-sm" style={{ color: "var(--app-text-secondary)" }}>
          Choisissez comment importer les données comptables de votre client.
        </p>
      </div>

      {error ? (
        <p
          className="mb-4 rounded-lg p-3 text-xs"
          style={{
            backgroundColor: "rgb(var(--app-danger-rgb, 239 68 68) / 10%)",
            color: "var(--app-danger, #EF4444)",
            border: "1px solid rgb(var(--app-danger-rgb, 239 68 68) / 30%)",
          }}
        >
          {error}
        </p>
      ) : null}

      {/* ─── Connexion automatique ─────────────────────────────────────── */}
      <SectionTitle>Connexion automatique</SectionTitle>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {automated.map((s) => (
          <SourceCard key={s.id} source={s} busy={busy} onClick={() => clickSource(s)} />
        ))}
      </div>

      {/* ─── Import manuel ─────────────────────────────────────────────── */}
      <SectionTitle className="mt-8">Import manuel</SectionTitle>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {manual.map((s) => (
          <SourceCard key={s.id} source={s} busy={busy} onClick={() => clickSource(s)} />
        ))}
      </div>

      {/* ─── Bientôt disponible ────────────────────────────────────────── */}
      {disabled.length > 0 ? (
        <>
          <SectionTitle className="mt-8">Bientôt disponible</SectionTitle>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {disabled.map((s) => (
              <SourceCard key={s.id} source={s} busy={false} onClick={() => undefined} />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

// Icône lucide par source (remplace les emojis de data-sources.ts) — choisie
// selon le sens : connexion automatique (Plug), clé API (KeyRound), fichiers
// (FileText / FileSpreadsheet), ERP (Database), etc.
function sourceIcon(provider: string): LucideIcon {
  switch (provider) {
    case "pennylane_firm":
      return Plug;
    case "myunisoft":
      return KeyRound;
    case "fec":
      return FileText;
    case "static_file":
      return FileSpreadsheet;
    case "odoo":
      return Database;
    case "tiime":
      return Clock;
    default:
      return Building2;
  }
}

function SectionTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <h2
      className={`mb-3 text-[10px] font-semibold uppercase tracking-[0.12em] ${className ?? ""}`}
      style={{ color: "var(--app-text-tertiary)" }}
    >
      {children}
    </h2>
  );
}

function SourceCard({
  source,
  busy,
  onClick,
}: {
  source: DataSource;
  busy: boolean;
  onClick: () => void;
}) {
  const disabled = !source.enabled || busy;
  const badgeLabel =
    source.type === "oauth"
      ? "OAuth"
      : source.type === "api_key"
        ? "Clé API"
        : "Upload fichier";
  const Icon = sourceIcon(source.provider);

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="precision-card flex min-h-[44px] flex-col gap-2 rounded-2xl p-5 text-left transition disabled:opacity-50"
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
        border: "1px solid var(--app-border)",
        backdropFilter: "blur(24px)",
        cursor: disabled ? "not-allowed" : "pointer",
      }}
      onMouseEnter={(e) => {
        if (!disabled) {
          e.currentTarget.style.borderColor = "rgb(var(--app-brand-gold-deep-rgb) / 40%)";
        }
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = "var(--app-border)";
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl"
          style={{
            border: "1px solid var(--app-border)",
            backgroundColor: "var(--app-surface-soft)",
            color: "var(--app-brand-gold-deep)",
          }}
        >
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <span
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wider"
          style={{
            color: "var(--app-text-tertiary)",
            border: "1px solid var(--app-border)",
            backgroundColor: "var(--app-surface-soft)",
          }}
        >
          {source.enabled ? badgeLabel : <><Lock className="h-3 w-3" /> Bientôt</>}
        </span>
      </div>
      <h3
        className="text-base font-semibold"
        style={{ color: "var(--app-text-primary)" }}
      >
        {source.name}
      </h3>
      <p
        className="text-sm leading-relaxed"
        style={{ color: "var(--app-text-secondary)" }}
      >
        {source.description}
      </p>
      {source.enabled ? (
        <span
          className="mt-auto inline-flex items-center gap-1 pt-2 text-xs font-medium"
          style={{ color: "var(--app-text-secondary)" }}
        >
          Choisir
          <ArrowRight className="h-3 w-3" aria-hidden />
        </span>
      ) : null}
    </button>
  );
}
