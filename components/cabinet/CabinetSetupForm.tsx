// File: components/cabinet/CabinetSetupForm.tsx
// Role: étape PRÉ-signup du parcours cabinet — nom du cabinet (+ nombre estimé
// de dossiers). Stocke en localStorage puis → /register?next=/cabinet/onboarding/connect.
// La création réelle de la Firm est faite après signup par applyAccountSetup
// (lib/auth/applyAccountSetup) via VyzorSignupPage. Design system unifié.
"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Building2, Users } from "lucide-react";
import { ROUTES } from "@/lib/config/routes";
import { ACCOUNT_TYPES, PRE_AUTH_STORAGE_KEYS } from "@/lib/config/account-types";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand, AuthTrustBadges } from "@/components/auth/authChrome";

export function CabinetSetupForm() {
  const router = useRouter();
  const [firmName, setFirmName] = useState("");
  const [expectedDossiers, setExpectedDossiers] = useState<number>(10);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = firmName.trim();
    if (!trimmed) {
      setError("Le nom du cabinet est obligatoire.");
      return;
    }
    if (trimmed.length > 120) {
      setError("Nom du cabinet trop long (max 120 caractères).");
      return;
    }
    if (typeof window !== "undefined") {
      window.localStorage.setItem(PRE_AUTH_STORAGE_KEYS.accountType, ACCOUNT_TYPES.FIRM_MEMBER);
      window.localStorage.setItem(PRE_AUTH_STORAGE_KEYS.firmName, trimmed);
      window.localStorage.setItem(
        PRE_AUTH_STORAGE_KEYS.firmExpected,
        String(Math.max(1, Math.min(10_000, Math.round(expectedDossiers || 10)))),
      );
    }
    router.push(`${ROUTES.SIGNUP}?next=${encodeURIComponent(ROUTES.CABINET_CONNECT)}`);
  }

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={32} />

        <p className="vy-eyebrow">VOTRE CABINET</p>
        <h1 className="vy-title">Créons votre cabinet</h1>
        <p className="vy-subtitle">Le nom de votre cabinet d&apos;expertise comptable.</p>

        <form onSubmit={handleSubmit} noValidate>
          <label className="vy-label" htmlFor="vy-firm">Nom du cabinet</label>
          <div className="vy-field">
            <Building2 className="vy-field-icon" size={18} aria-hidden />
            <input id="vy-firm" value={firmName} onChange={(e) => setFirmName(e.target.value)}
              placeholder="Cabinet Durand & Associés" autoComplete="organization" required />
          </div>

          <label className="vy-label vy-mt" htmlFor="vy-dossiers">Nombre estimé de dossiers</label>
          <div className="vy-field">
            <Users className="vy-field-icon" size={18} aria-hidden />
            <input id="vy-dossiers" type="number" min={1} max={10000} value={expectedDossiers}
              onChange={(e) => setExpectedDossiers(Number(e.target.value))} placeholder="10" />
          </div>

          {error && (
            <div className="vy-error" role="alert">
              <AlertCircle size={16} aria-hidden /> {error}
            </div>
          )}

          <button type="submit" className="vy-submit">Continuer</button>
        </form>

        <button type="button" className="vy-back" onClick={() => router.push(ROUTES.HOME)}>
          <ArrowLeft size={14} aria-hidden /> Retour
        </button>

        <AuthTrustBadges />
      </main>

      <style jsx>{`
        .vy-card { width: 100%; max-width: 420px; padding: 38px 36px; border-radius: 22px; background: rgba(15,15,18,0.72); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.20); box-shadow: 0 0 48px rgba(197,160,89,0.07), 0 24px 60px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .vy-eyebrow { font-size: 11px; letter-spacing: 2px; color: #c5a059; font-weight: 600; margin: 0 0 8px; }
        .vy-title { color: #fff; font-size: 26px; font-weight: 600; margin: 0 0 6px; letter-spacing: -0.5px; }
        .vy-subtitle { color: #9ca3af; font-size: 14px; margin: 0 0 24px; }
        .vy-label { display: block; color: #9ca3af; font-size: 12px; font-weight: 500; margin-bottom: 8px; }
        .vy-mt { margin-top: 16px; }
        .vy-field { display: flex; align-items: center; gap: 10px; padding: 0 14px; height: 48px; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); transition: border-color 0.2s, box-shadow 0.2s, background 0.2s; }
        .vy-field:focus-within { border-color: rgba(197,160,89,0.6); background: rgba(197,160,89,0.04); box-shadow: 0 0 0 3px rgba(197,160,89,0.12); }
        .vy-field-icon { color: #6b7280; flex-shrink: 0; }
        .vy-field input { flex: 1; background: transparent; border: none; outline: none; color: #fff; font-size: 14px; font-family: inherit; min-width: 0; }
        .vy-field input::placeholder { color: #4b5563; }
        .vy-error { display: flex; align-items: center; gap: 8px; margin-top: 16px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-error :global(svg) { flex-shrink: 0; }
        .vy-submit { width: 100%; height: 50px; margin-top: 24px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:active { transform: scale(0.985); }
        .vy-back { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; margin-top: 16px; background: none; border: none; color: #9ca3af; font-size: 13px; font-family: inherit; cursor: pointer; }
        .vy-back:hover { color: #c5a059; }
      `}</style>
    </AuthBackground>
  );
}
