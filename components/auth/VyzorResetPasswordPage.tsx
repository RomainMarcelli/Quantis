// File: components/auth/VyzorResetPasswordPage.tsx
// Réinitialisation du mot de passe — NIVEAU 2 (token maison Vyzor, plus d'oobCode
// Firebase). Le token arrive via l'URL (/reset-password?token=). On affiche
// directement le formulaire ; la validation du token se fait au submit côté
// serveur (POST /api/auth/confirm-reset). UI dark glass + règles de mot de passe.
"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, Circle, Eye, EyeOff, Lock, MailCheck } from "lucide-react";
import { getPasswordRuleChecks } from "@/lib/auth/passwordPolicy";
import { logClientSecurityEvent } from "@/services/securityAuditClient";
import { ROUTES } from "@/lib/config/routes";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand, AuthTrustBadges } from "@/components/auth/authChrome";

export function VyzorResetPasswordPage({ token = "" }: { token?: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // Token consommé/expiré/invalide détecté au submit → on bascule sur un écran
  // "demander un nouveau lien" plutôt qu'une simple erreur de champ.
  const [linkDead, setLinkDead] = useState(false);

  const passwordRules = useMemo(() => getPasswordRuleChecks(password), [password]);
  const allRulesOk = passwordRules.every((r) => r.isValid);
  const confirmMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setHasAttemptedSubmit(true);
    setFormError(null);
    if (!allRulesOk) {
      setFormError("Le mot de passe ne respecte pas les critères de sécurité.");
      return;
    }
    if (password !== confirmPassword) {
      setFormError("Les deux mots de passe ne correspondent pas.");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/confirm-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: password }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string; reason?: string };
      if (!res.ok) {
        // Token mort (expiré / déjà utilisé / invalide) → écran dédié.
        if (payload.reason === "expired" || payload.reason === "used" || res.status === 400) {
          setLinkDead(true);
          setFormError(payload.error ?? "Lien de réinitialisation invalide ou expiré.");
        } else {
          setFormError(payload.error ?? "Opération impossible pour le moment.");
        }
        void logClientSecurityEvent({
          eventType: "password_reset_completion_failed",
          statusCode: res.status,
          userId: null,
          message: payload.error ?? "reset failed",
          includeAuthToken: false,
        });
        setIsSubmitting(false);
        return;
      }
      void logClientSecurityEvent({
        eventType: "password_reset_completed",
        statusCode: 200,
        userId: null,
        message: "Réinitialisation mot de passe terminée.",
        includeAuthToken: false,
      });
      setDone(true);
      setPassword("");
      setConfirmPassword("");
    } catch {
      setFormError("Erreur réseau. Réessayez.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const canSubmit = !isSubmitting && allRulesOk && !confirmMismatch && confirmPassword.length > 0;
  const invalidToken = !token || linkDead;

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={28} />

        {done ? (
          <>
            <div className="vy-icon"><MailCheck size={22} aria-hidden /></div>
            <h1 className="vy-title">Mot de passe mis à jour</h1>
            <p className="vy-subtitle">Vous pouvez maintenant vous connecter avec votre nouveau mot de passe.</p>
            <button type="button" className="vy-submit" onClick={() => router.push(ROUTES.LOGIN)}>
              Se connecter
            </button>
          </>
        ) : invalidToken ? (
          <>
            <p className="vy-eyebrow">RÉINITIALISATION</p>
            <h1 className="vy-title">Lien invalide</h1>
            <p className="vy-subtitle">
              {formError ?? "Ce lien est invalide ou a expiré. Demandez-en un nouveau."}
            </p>
            <button type="button" className="vy-submit" onClick={() => router.push(ROUTES.FORGOT_PASSWORD)}>
              Demander un nouveau lien
            </button>
          </>
        ) : (
          <>
            <p className="vy-eyebrow">RÉINITIALISATION</p>
            <h1 className="vy-title">Nouveau mot de passe</h1>
            <p className="vy-subtitle">Définissez un mot de passe sécurisé pour votre compte.</p>

            <form onSubmit={onSubmit} noValidate>
              <div className="vy-field">
                <Lock className="vy-field-icon" size={18} aria-hidden />
                <input type={showPassword ? "text" : "password"} value={password}
                  onChange={(e) => setPassword(e.target.value)} placeholder="Nouveau mot de passe"
                  autoComplete="new-password" />
                <button type="button" className="vy-eye" onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Masquer" : "Afficher"}>
                  {showPassword ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
                </button>
              </div>

              <div className="vy-field vy-mt">
                <Lock className="vy-field-icon" size={18} aria-hidden />
                <input type={showPassword ? "text" : "password"} value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Confirmez le mot de passe"
                  autoComplete="new-password" />
              </div>
              {hasAttemptedSubmit && confirmMismatch ? (
                <p className="vy-fielderr">Les deux mots de passe ne correspondent pas.</p>
              ) : null}

              <div className="vy-rules">
                {passwordRules.map((rule) => (
                  <span key={rule.key} className={`vy-rule ${rule.isValid ? "ok" : ""}`}>
                    {rule.isValid ? <Check size={11} aria-hidden /> : <Circle size={11} aria-hidden />}
                    {rule.label}
                  </span>
                ))}
              </div>

              {formError ? (
                <div className="vy-error" role="alert"><AlertCircle size={16} aria-hidden /> {formError}</div>
              ) : null}

              <button type="submit" className="vy-submit" disabled={!canSubmit}>
                {isSubmitting ? <span className="vy-spinner" aria-hidden /> : <>Mettre à jour le mot de passe</>}
              </button>
            </form>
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
        .vy-subtitle { color: #9ca3af; font-size: 14px; line-height: 1.6; margin: 0 0 22px; }
        .vy-field { display: flex; align-items: center; gap: 10px; padding: 0 14px; height: 48px; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); transition: border-color 0.2s, box-shadow 0.2s, background 0.2s; }
        .vy-field:focus-within { border-color: rgba(197,160,89,0.6); background: rgba(197,160,89,0.04); box-shadow: 0 0 0 3px rgba(197,160,89,0.12); }
        .vy-mt { margin-top: 12px; }
        .vy-field-icon { color: #6b7280; flex-shrink: 0; }
        .vy-field input { flex: 1; background: transparent; border: none; outline: none; color: #fff; font-size: 14px; font-family: inherit; min-width: 0; }
        .vy-field input::placeholder { color: #4b5563; }
        .vy-eye { background: none; border: none; color: #6b7280; cursor: pointer; padding: 4px; display: flex; }
        .vy-eye:hover { color: #9ca3af; }
        .vy-fielderr { color: #fca5a5; font-size: 12px; margin: 6px 0 0; }
        .vy-rules { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
        .vy-rule { display: inline-flex; align-items: center; gap: 4px; padding: 4px 9px; border-radius: 999px; font-size: 11px; color: #6b7280; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); }
        .vy-rule.ok { color: #c5a059; background: rgba(197,160,89,0.08); border-color: rgba(197,160,89,0.3); }
        .vy-error { display: flex; align-items: center; gap: 8px; margin-top: 16px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-error :global(svg) { flex-shrink: 0; }
        .vy-submit { width: 100%; height: 50px; margin-top: 22px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:active:not(:disabled) { transform: scale(0.985); }
        .vy-submit:disabled { opacity: 0.6; cursor: not-allowed; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-spin 0.7s linear infinite; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
      `}</style>
    </AuthBackground>
  );
}
