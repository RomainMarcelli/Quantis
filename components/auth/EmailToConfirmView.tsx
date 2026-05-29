// File: components/auth/EmailToConfirmView.tsx
// Écran « Vérifie ta boîte mail » affiché APRÈS une activation réussie
// (ActivateView). Le compte dirigeant est créé mais l'email reste à confirmer
// avant connexion (la garde « email vérifié » du login l'exige). On a déjà
// envoyé le mail à l'activation ; cet écran l'explique et propose de le
// renvoyer. Design system aligné sur VerifyEmailView (auth, always-dark).
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, MailCheck } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { resendVerificationAuthenticated } from "@/lib/auth/resendVerification";
import { ROUTES } from "@/lib/config/routes";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand, AuthTrustBadges } from "@/components/auth/authChrome";

const RESEND_COOLDOWN_S = 45;

export function EmailToConfirmView({ email = "" }: { email?: string }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  const [cooldown, setCooldown] = useState(0);

  // Décompte du cooldown anti-spam (le serveur rate-limite déjà à 5/15 min).
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  async function handleResend() {
    if (sending || cooldown > 0) return;
    setSending(true);
    setFeedback(null);
    const result = await resendVerificationAuthenticated(firebaseAuthGateway);
    setSending(false);
    if (result.ok) {
      setFeedback({ kind: "ok", message: "Mail renvoyé ! Vérifie ta boîte mail et tes spams." });
      setCooldown(RESEND_COOLDOWN_S);
    } else {
      setFeedback({ kind: "error", message: result.message });
    }
  }

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={28} />

        <div className="vy-icon"><MailCheck size={22} aria-hidden /></div>
        <h1 className="vy-title">Compte activé&nbsp;!</h1>
        <p className="vy-subtitle">
          Un email de confirmation vient de t&apos;être envoyé
          {email ? <> à <strong>{email}</strong></> : null}. Clique sur le lien
          pour confirmer ton adresse, puis connecte-toi. Pense à regarder tes
          spams.
        </p>

        {feedback ? (
          <div className={feedback.kind === "ok" ? "vy-info" : "vy-error"} role="status">
            {feedback.kind === "ok" ? <MailCheck size={16} aria-hidden /> : <AlertCircle size={16} aria-hidden />}
            <span>{feedback.message}</span>
          </div>
        ) : null}

        <button
          type="button"
          className="vy-submit"
          disabled={sending || cooldown > 0}
          onClick={() => void handleResend()}
        >
          {sending ? (
            <span className="vy-spinner" aria-hidden />
          ) : cooldown > 0 ? (
            <>Renvoyer le mail ({cooldown}s)</>
          ) : (
            <>Renvoyer le mail de confirmation</>
          )}
        </button>

        <button type="button" className="vy-link" onClick={() => router.push(ROUTES.LOGIN)}>
          Aller à la connexion
        </button>

        <AuthTrustBadges />
      </main>

      <style jsx>{`
        .vy-card { width: 100%; max-width: 420px; padding: 38px 36px; border-radius: 22px; background: rgba(15,15,18,0.72); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.20); box-shadow: 0 0 48px rgba(197,160,89,0.07), 0 24px 60px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .vy-icon { width: 46px; height: 46px; border-radius: 12px; display: flex; align-items: center; justify-content: center; color: #c5a059; background: rgba(197,160,89,0.08); border: 1px solid rgba(197,160,89,0.25); margin-bottom: 16px; }
        .vy-title { color: #fff; font-size: 26px; font-weight: 600; margin: 0 0 6px; letter-spacing: -0.5px; }
        .vy-subtitle { color: #9ca3af; font-size: 14px; line-height: 1.6; margin: 0 0 22px; }
        .vy-subtitle strong { color: #fff; font-weight: 600; }
        .vy-info { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; padding: 10px 13px; border-radius: 10px; background: rgba(34,197,94,0.08); border: 1px solid rgba(34,197,94,0.28); color: #bbf7d0; font-size: 13px; }
        .vy-info :global(svg) { flex-shrink: 0; color: #4ade80; }
        .vy-error { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-error :global(svg) { flex-shrink: 0; }
        .vy-submit { width: 100%; height: 50px; margin-top: 6px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:disabled { opacity: 0.6; cursor: not-allowed; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-spin 0.7s linear infinite; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
        .vy-link { width: 100%; margin-top: 12px; background: none; border: none; color: #9ca3af; font-size: 13px; font-family: inherit; cursor: pointer; min-height: 44px; }
        .vy-link:hover { color: #c5a059; }
      `}</style>
    </AuthBackground>
  );
}
