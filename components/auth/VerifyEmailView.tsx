// File: components/auth/VerifyEmailView.tsx
// Vérification d'email — NIVEAU 2 (token maison Vyzor). Lit le token de l'URL,
// appelle POST /api/auth/confirm-verification au montage, puis affiche succès
// (→ /login) ou erreur (lien expiré / déjà utilisé / invalide) avec un bouton
// "Renvoyer un email de vérification". Design system unifié.
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, MailCheck } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { VyzorLoader } from "@/components/ui/VyzorLoader";
import { ROUTES } from "@/lib/config/routes";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand, AuthTrustBadges } from "@/components/auth/authChrome";

type Phase = "checking" | "success" | "error";

export function VerifyEmailView({ token = "" }: { token?: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("checking");
  const [message, setMessage] = useState<string | null>(null);
  const [resendState, setResendState] = useState<"idle" | "sending" | "sent" | "need-login">("idle");
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;
    // Tous les setState sont dans ce callback async (jamais dans le corps direct
    // de l'effet) — appel one-shot à la confirmation, pas une synchro d'état.
    void (async () => {
      if (!token) {
        setPhase("error");
        setMessage("Lien de vérification invalide.");
        return;
      }
      try {
        const res = await fetch("/api/auth/confirm-verification", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.ok) {
          setPhase("success");
        } else {
          setPhase("error");
          setMessage(payload.error ?? "Lien de vérification invalide ou expiré.");
        }
      } catch {
        setPhase("error");
        setMessage("Erreur réseau. Réessayez.");
      }
    })();
  }, [token]);

  async function resend() {
    // send-verification exige une session : si l'utilisateur n'est pas connecté,
    // on l'envoie vers /login pour relancer la vérification depuis son compte.
    const user = firebaseAuthGateway.getCurrentUser();
    if (!user) {
      setResendState("need-login");
      return;
    }
    setResendState("sending");
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      const res = await fetch("/api/auth/send-verification", {
        method: "POST",
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
      });
      setResendState(res.ok ? "sent" : "need-login");
    } catch {
      setResendState("need-login");
    }
  }

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={28} />

        {phase === "checking" ? (
          /* BATCH_SYNC_LOADER_QUALITY §2 — VyzorLoader inline pour la
             vérification d'email (anciennement loader brut). */
          <VyzorLoader variant="inline" message="Vérification de votre email…" />
        ) : phase === "success" ? (
          <>
            <div className="vy-icon"><MailCheck size={22} aria-hidden /></div>
            <h1 className="vy-title">Email vérifié</h1>
            <p className="vy-subtitle">Votre adresse est confirmée. Vous pouvez vous connecter.</p>
            <button type="button" className="vy-submit" onClick={() => router.push(ROUTES.LOGIN)}>
              Se connecter
            </button>
          </>
        ) : (
          <>
            <p className="vy-eyebrow">VÉRIFICATION</p>
            <h1 className="vy-title">Lien invalide</h1>
            <p className="vy-subtitle">{message ?? "Ce lien est invalide ou a expiré."}</p>

            {resendState === "sent" ? (
              <div className="vy-info" role="status">
                <MailCheck size={16} aria-hidden /> Un nouvel email de vérification a été envoyé.
              </div>
            ) : resendState === "need-login" ? (
              <div className="vy-info" role="status">
                <AlertCircle size={16} aria-hidden /> Connectez-vous pour recevoir un nouveau lien.
              </div>
            ) : null}

            <button
              type="button"
              className="vy-submit"
              disabled={resendState === "sending" || resendState === "sent"}
              onClick={() => void resend()}
            >
              {resendState === "sending" ? (
                <span className="vy-spinner" aria-hidden />
              ) : (
                <>Renvoyer un email de vérification</>
              )}
            </button>
            <button type="button" className="vy-link" onClick={() => router.push(ROUTES.LOGIN)}>
              Retour à la connexion
            </button>
          </>
        )}

        <AuthTrustBadges />
      </main>

      <style jsx>{`
        .vy-card { width: 100%; max-width: 420px; padding: 38px 36px; border-radius: 22px; background: rgba(15,15,18,0.72); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.20); box-shadow: 0 0 48px rgba(197,160,89,0.07), 0 24px 60px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .vy-loading { display: flex; justify-content: center; padding: 28px 0; color: #9ca3af; }
        .vy-spin { animation: vy-spin 0.8s linear infinite; }
        .vy-icon { width: 46px; height: 46px; border-radius: 12px; display: flex; align-items: center; justify-content: center; color: #c5a059; background: rgba(197,160,89,0.08); border: 1px solid rgba(197,160,89,0.25); margin-bottom: 16px; }
        .vy-eyebrow { font-size: 11px; letter-spacing: 2px; color: #c5a059; font-weight: 600; margin: 0 0 8px; }
        .vy-title { color: #fff; font-size: 26px; font-weight: 600; margin: 0 0 6px; letter-spacing: -0.5px; }
        .vy-subtitle { color: #9ca3af; font-size: 14px; line-height: 1.6; margin: 0 0 22px; }
        .vy-info { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; padding: 10px 13px; border-radius: 10px; background: rgba(197,160,89,0.08); border: 1px solid rgba(197,160,89,0.25); color: #d4d4d8; font-size: 13px; }
        .vy-info :global(svg) { flex-shrink: 0; color: #c5a059; }
        .vy-submit { width: 100%; height: 50px; margin-top: 6px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:disabled { opacity: 0.6; cursor: not-allowed; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-spin 0.7s linear infinite; }
        .vy-link { width: 100%; margin-top: 12px; background: none; border: none; color: #9ca3af; font-size: 13px; font-family: inherit; cursor: pointer; }
        .vy-link:hover { color: #c5a059; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
      `}</style>
    </AuthBackground>
  );
}
