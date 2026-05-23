// File: components/auth/VyzorForgotPasswordPage.tsx
// Mot de passe oublié (design system unifié). Saisie email → envoi du lien de
// réinitialisation via firebaseAuthGateway.sendPasswordReset (anti-énumération :
// on affiche la confirmation quelle que soit l'existence du compte).
"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Mail, MailCheck } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { ROUTES } from "@/lib/config/routes";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand, AuthTrustBadges } from "@/components/auth/authChrome";

function emailValid(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

export function VyzorForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!emailValid(email)) {
      setError("Adresse email invalide.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await firebaseAuthGateway.sendPasswordReset(email.trim());
      setSent(true);
    } catch {
      // Anti-énumération : on confirme l'envoi même en cas d'erreur côté Firebase.
      setSent(true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={32} />

        {sent ? (
          <>
            <div className="vy-icon"><MailCheck size={22} aria-hidden /></div>
            <h1 className="vy-title">Vérifiez vos emails</h1>
            <p className="vy-subtitle">
              Si un compte existe pour <strong>{email.trim()}</strong>, un lien de
              réinitialisation vient d&apos;être envoyé. Pensez à vérifier vos spams.
            </p>
            <button type="button" className="vy-submit" onClick={() => router.push(ROUTES.LOGIN)}>
              Retour à la connexion
            </button>
          </>
        ) : (
          <>
            <p className="vy-eyebrow">RÉINITIALISATION</p>
            <h1 className="vy-title">Mot de passe oublié</h1>
            <p className="vy-subtitle">Recevez un lien pour définir un nouveau mot de passe.</p>

            <form onSubmit={handleSubmit} noValidate>
              <label className="vy-label" htmlFor="vy-email">Email</label>
              <div className="vy-field">
                <Mail className="vy-field-icon" size={18} aria-hidden />
                <input id="vy-email" type="email" autoComplete="email" placeholder="vous@cabinet.fr"
                  value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>

              {error && (
                <div className="vy-error" role="alert">
                  <AlertCircle size={16} aria-hidden /> {error}
                </div>
              )}

              <button type="submit" className="vy-submit" disabled={submitting}>
                {submitting ? <span className="vy-spinner" aria-hidden /> : <>Envoyer le lien</>}
              </button>
            </form>

            <button type="button" className="vy-back" onClick={() => router.push(ROUTES.LOGIN)}>
              <ArrowLeft size={14} aria-hidden /> Retour à la connexion
            </button>
          </>
        )}

        <AuthTrustBadges />
      </main>

      <style jsx>{`
        .vy-card { width: 100%; max-width: 420px; padding: 38px 36px; border-radius: 22px; background: rgba(15,15,18,0.72); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.20); box-shadow: 0 0 48px rgba(197,160,89,0.07), 0 24px 60px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .vy-icon { width: 46px; height: 46px; border-radius: 12px; display: flex; align-items: center; justify-content: center; color: #c5a059; background: rgba(197,160,89,0.08); border: 1px solid rgba(197,160,89,0.25); margin-bottom: 16px; }
        .vy-eyebrow { font-size: 11px; letter-spacing: 2px; color: #c5a059; font-weight: 600; margin: 0 0 8px; }
        .vy-title { color: #fff; font-size: 26px; font-weight: 600; margin: 0 0 6px; letter-spacing: -0.5px; }
        .vy-subtitle { color: #9ca3af; font-size: 14px; line-height: 1.6; margin: 0 0 24px; }
        .vy-subtitle strong { color: #d1d5db; font-weight: 500; }
        .vy-label { display: block; color: #9ca3af; font-size: 12px; font-weight: 500; margin-bottom: 8px; }
        .vy-field { display: flex; align-items: center; gap: 10px; padding: 0 14px; height: 48px; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); transition: border-color 0.2s, box-shadow 0.2s, background 0.2s; }
        .vy-field:focus-within { border-color: rgba(197,160,89,0.6); background: rgba(197,160,89,0.04); box-shadow: 0 0 0 3px rgba(197,160,89,0.12); }
        .vy-field-icon { color: #6b7280; flex-shrink: 0; }
        .vy-field input { flex: 1; background: transparent; border: none; outline: none; color: #fff; font-size: 14px; font-family: inherit; min-width: 0; }
        .vy-field input::placeholder { color: #4b5563; }
        .vy-error { display: flex; align-items: center; gap: 8px; margin-top: 16px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-error :global(svg) { flex-shrink: 0; }
        .vy-submit { width: 100%; height: 50px; margin-top: 22px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:active:not(:disabled) { transform: scale(0.985); }
        .vy-submit:disabled { opacity: 0.7; cursor: default; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-spin 0.7s linear infinite; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
        .vy-back { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; margin-top: 16px; background: none; border: none; color: #9ca3af; font-size: 13px; font-family: inherit; cursor: pointer; }
        .vy-back:hover { color: #c5a059; }
      `}</style>
    </AuthBackground>
  );
}
