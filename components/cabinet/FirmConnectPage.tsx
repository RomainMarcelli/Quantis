// File: components/cabinet/FirmConnectPage.tsx
// Role: connexion OAuth Pennylane Firm (cabinet) — design system unifié.
// Bouton → POST /api/cabinet/oauth/start → authorizeUrl → redirection.
// Affiche les erreurs du callback (?error=...). Mock dev conservé.
"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, Loader2, Sparkles } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { ROUTES } from "@/lib/config/routes";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand } from "@/components/auth/authChrome";

const ERROR_MESSAGES: Record<string, string> = {
  user_denied: "Vous avez refusé l'autorisation sur Pennylane.",
  missing_params: "Paramètres OAuth manquants côté Pennylane.",
  state_invalid: "Session OAuth invalide ou expirée. Réessayez.",
  state_expired: "Délai d'autorisation dépassé. Réessayez.",
  provider_mismatch: "Erreur OAuth (provider incohérent).",
  oauth_failed: "Échec de l'échange OAuth. Réessayez ou contactez le support.",
};

export function FirmConnectPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errorParam = searchParams.get("error");
  const errorMessage = errorParam ? (ERROR_MESSAGES[errorParam] ?? `Erreur : ${errorParam}`) : null;

  async function startOAuth() {
    setError(null);
    setBusy(true);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée — reconnectez-vous.");
      const res = await fetch("/api/integrations/pennylane/firm/authorize-url", {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) throw new Error("Failed to get OAuth URL");
      const { authorizeUrl } = (await res.json()) as { authorizeUrl: string };
      window.location.href = authorizeUrl;
    } catch {
      setError("Pennylane Firm OAuth non configuré");
      setBusy(false);
    }
  }

  // Mock dev — simule le retour OAuth Firm et seed 3 dossiers fictifs.
  async function startMockOAuth() {
    setError(null);
    setBusy(true);
    try {
      const user = firebaseAuthGateway.getCurrentUser();
      if (!user) throw new Error("Utilisateur non authentifié.");
      const firmName =
        (typeof window !== "undefined" && window.localStorage.getItem("vyzor_firm_name")) ||
        "Cabinet Test";
      const url = `/api/mock/oauth-firm-simulate?uid=${encodeURIComponent(user.uid)}&firmName=${encodeURIComponent(firmName)}`;
      const res = await fetch(url);
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || "Mock OAuth a échoué.");
      }
      const data = (await res.json()) as { connectionId: string };
      router.push(`/cabinet/onboarding/picker?connectionId=${encodeURIComponent(data.connectionId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mock OAuth a échoué.");
      setBusy(false);
    }
  }

  const mockEnabled = process.env.NEXT_PUBLIC_MOCK_OAUTH_ENABLED === "true";

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={24} />

        <span className="vy-hero-icon"><Building2 size={26} aria-hidden /></span>
        <h1 className="vy-title">Connecter votre cabinet Pennylane</h1>
        <p className="vy-subtitle">
          Vous serez redirigé vers Pennylane pour vous identifier en tant qu&apos;expert-comptable.
          Vous accorderez à Vyzor un accès <strong>lecture seule</strong> à vos dossiers clients
          (écritures, comptes, factures). Aucune écriture côté Pennylane.
        </p>

        <div className="vy-steps">
          <p className="vy-steps-label">Étapes</p>
          <ol>
            <li>1. Authentification sur Pennylane</li>
            <li>2. Autorisation des scopes lecture seule</li>
            <li>3. Sélection des dossiers à activer</li>
            <li>4. Accès à votre portefeuille</li>
          </ol>
        </div>

        {errorMessage ? <div className="vy-error">{errorMessage}</div> : null}
        {error ? <div className="vy-error">{error}</div> : null}

        {mockEnabled ? (
          <div className="vy-mock">
            <p className="vy-mock-label">⚠️ Mode mock — données fictives</p>
            <p className="vy-mock-desc">
              Saute l&apos;OAuth réel et seed 3 dossiers fictifs (Boulangerie / Plomberie /
              Cabinet Médical) pour itérer sur l&apos;UX sans creds Pennylane.
            </p>
            <button type="button" onClick={() => void startMockOAuth()} disabled={busy} className="vy-mock-btn">
              <Sparkles size={14} aria-hidden /> {busy ? "Simulation…" : "Simuler connexion (mock)"}
            </button>
          </div>
        ) : null}

        <div className="vy-actions">
          <button type="button" onClick={() => router.push(ROUTES.CABINET_PORTFOLIO)} disabled={busy} className="vy-ghost">
            Plus tard
          </button>
          <button type="button" onClick={() => void startOAuth()} disabled={busy} className="vy-submit">
            {busy ? <span className="vy-spinner" aria-hidden /> : <>Connecter Pennylane</>}
          </button>
        </div>
      </main>

      <style jsx>{`
        .vy-card { width: 100%; max-width: 560px; padding: 36px 38px; border-radius: 22px; background: rgba(15,15,18,0.75); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.18); box-shadow: 0 0 52px rgba(197,160,89,0.06), 0 28px 64px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .vy-hero-icon { display: inline-flex; width: 50px; height: 50px; align-items: center; justify-content: center; border-radius: 14px; color: #c5a059; background: rgba(197,160,89,0.10); border: 1px solid rgba(197,160,89,0.25); margin-bottom: 16px; }
        .vy-title { color: #fff; font-size: 24px; font-weight: 600; margin: 0 0 8px; letter-spacing: -0.4px; }
        .vy-subtitle { color: #9ca3af; font-size: 14px; line-height: 1.65; margin: 0 0 20px; }
        .vy-subtitle strong { color: #d1d5db; font-weight: 500; }
        .vy-steps { border-radius: 12px; padding: 14px 16px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); margin-bottom: 18px; }
        .vy-steps-label { font-size: 11px; letter-spacing: 1.4px; text-transform: uppercase; color: #6b7280; margin: 0 0 8px; }
        .vy-steps ol { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; color: #9ca3af; font-size: 13.5px; }
        .vy-error { margin-bottom: 14px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-mock { border-radius: 12px; padding: 14px 16px; margin-bottom: 18px; background: rgba(197,160,89,0.08); border: 1px dashed rgba(197,160,89,0.4); }
        .vy-mock-label { font-size: 11px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase; color: #c5a059; margin: 0 0 6px; }
        .vy-mock-desc { font-size: 12.5px; color: #9ca3af; line-height: 1.55; margin: 0 0 12px; }
        .vy-mock-btn { display: inline-flex; align-items: center; gap: 7px; padding: 8px 12px; border-radius: 9px; font-size: 12.5px; font-weight: 500; font-family: inherit; cursor: pointer; color: #c5a059; background: rgba(197,160,89,0.14); border: 1px solid rgba(197,160,89,0.45); }
        .vy-mock-btn:disabled { opacity: 0.5; cursor: default; }
        .vy-actions { display: flex; align-items: center; gap: 12px; margin-top: 8px; }
        .vy-ghost { padding: 0 16px; height: 48px; border-radius: 12px; font-size: 13px; font-family: inherit; cursor: pointer; color: #9ca3af; background: transparent; border: 1px solid rgba(255,255,255,0.08); }
        .vy-ghost:hover:not(:disabled) { color: #fff; border-color: rgba(255,255,255,0.15); }
        .vy-submit { flex: 1; height: 48px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:active:not(:disabled) { transform: scale(0.985); }
        .vy-submit:disabled, .vy-ghost:disabled { opacity: 0.7; cursor: default; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-spin 0.7s linear infinite; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
        @media (max-width: 560px) { .vy-card { padding: 28px 22px; } }
      `}</style>
    </AuthBackground>
  );
}
