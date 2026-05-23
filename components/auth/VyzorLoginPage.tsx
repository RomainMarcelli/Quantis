// File: components/auth/VyzorLoginPage.tsx
// Page de connexion (refonte visuelle Romain), ADAPTÉE à l'architecture Vyzor :
//  - auth via firebaseAuthGateway.signIn (gère la session + lève
//    auth/email-not-verified → garde email),
//  - destination via le routeur unique resolvePostAuthDestination (O2),
//  - "Créer un compte" → /cabinet/setup (signup cabinet, O1),
//  - "Oublié ?" → /forgot-password.
// Icônes : lucide-react (Tabler n'est pas chargé dans le repo).
"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { AlertCircle, Eye, EyeOff, Lock, Mail, MapPin, ShieldCheck } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { firestoreDb } from "@/lib/firebase";
import { resolvePostAuthDestination } from "@/lib/auth/postAuthRouter";
import { ACCOUNT_TYPES, type AccountType } from "@/lib/config/account-types";
import { ROUTES } from "@/lib/config/routes";

const FIREBASE_ERROR_FR: Record<string, string> = {
  "auth/invalid-email": "Adresse email invalide.",
  "auth/user-disabled": "Ce compte a été désactivé.",
  "auth/user-not-found": "Aucun compte associé à cet email.",
  "auth/wrong-password": "Mot de passe incorrect.",
  "auth/invalid-credential": "Email ou mot de passe incorrect.",
  "auth/too-many-requests": "Trop de tentatives. Réessayez dans quelques minutes.",
  "auth/network-request-failed": "Problème de connexion réseau.",
  "auth/email-not-verified":
    "Email non vérifié. Consultez votre boîte mail pour le lien de validation.",
};

async function destinationForUser(uid: string, postLoginRedirect?: string): Promise<string> {
  if (postLoginRedirect && postLoginRedirect.startsWith("/")) return postLoginRedirect;
  let accountType: AccountType | null = null;
  let onboardingComplete = false;
  try {
    const snap = await getDoc(doc(firestoreDb, "users", uid));
    const data = snap.data() ?? {};
    accountType =
      data.accountType === ACCOUNT_TYPES.FIRM_MEMBER
        ? ACCOUNT_TYPES.FIRM_MEMBER
        : data.accountType === ACCOUNT_TYPES.COMPANY_OWNER
          ? ACCOUNT_TYPES.COMPANY_OWNER
          : null;
    onboardingComplete =
      accountType === ACCOUNT_TYPES.FIRM_MEMBER
        ? Boolean(data.firmId)
        : accountType === ACCOUNT_TYPES.COMPANY_OWNER
          ? Boolean(data.companyId)
          : false;
  } catch {
    /* defaults — destination déterministe par le routeur. */
  }
  return resolvePostAuthDestination({ authed: true, accountType, onboardingComplete });
}

export function VyzorLoginPage({ postLoginRedirect = "" }: { postLoginRedirect?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const user = await firebaseAuthGateway.signIn({ email: email.trim(), password });
      const dest = user?.uid
        ? await destinationForUser(user.uid, postLoginRedirect)
        : postLoginRedirect || ROUTES.SYNTHESE;
      router.replace(dest);
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setError(FIREBASE_ERROR_FR[code] ?? "Une erreur est survenue. Réessayez.");
      setLoading(false);
    }
  }

  return (
    <div className="vyzor-login">
      <div className="vy-grid" aria-hidden />
      <div className="vy-glow vy-glow-1" aria-hidden />
      <div className="vy-glow vy-glow-2" aria-hidden />
      <div className="vy-vignette" aria-hidden />

      <main className="vy-card" role="main">
        <div className="vy-brand">
          <div className="vy-brand-mark">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
              <circle cx="12" cy="12" r="9" stroke="#C5A059" strokeWidth="1.6" />
              <circle cx="12" cy="12" r="3" fill="#C5A059" />
              <path d="M18 18l3.5 3.5" stroke="#C5A059" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>
          <span className="vy-brand-name">VYZOR</span>
        </div>

        <p className="vy-eyebrow">COCKPIT FINANCIER</p>
        <h1 className="vy-title">Connexion</h1>
        <p className="vy-subtitle">Accédez à votre tableau de bord</p>

        <form onSubmit={handleSubmit} noValidate>
          <label className="vy-label" htmlFor="vy-email">Email</label>
          <div className="vy-field">
            <Mail className="vy-field-icon" size={18} aria-hidden />
            <input
              id="vy-email"
              type="email"
              autoComplete="email"
              placeholder="vous@cabinet.fr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="vy-label-row">
            <label className="vy-label" htmlFor="vy-password">Mot de passe</label>
            <button
              type="button"
              className="vy-link vy-link-sm"
              onClick={() => router.push(ROUTES.FORGOT_PASSWORD)}
            >
              Oublié ?
            </button>
          </div>
          <div className="vy-field">
            <Lock className="vy-field-icon" size={18} aria-hidden />
            <input
              id="vy-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="vy-eye"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
            >
              {showPassword ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
            </button>
          </div>

          {error && (
            <div className="vy-error" role="alert">
              <AlertCircle size={16} aria-hidden /> {error}
            </div>
          )}

          <button type="submit" className="vy-submit" disabled={loading}>
            {loading ? <span className="vy-spinner" aria-hidden /> : <>Se connecter</>}
          </button>
        </form>

        <div className="vy-divider"><span>OU</span></div>

        {/* O5 — Google : emplacement réservé (chantier ultérieur, désactivé). */}
        <button type="button" className="vy-google" disabled>
          Continuer avec Google
          <span className="vy-soon">bientôt</span>
        </button>

        <p className="vy-foot-link">
          Pas encore de compte ?{" "}
          <button type="button" className="vy-link" onClick={() => router.push(ROUTES.CABINET_SETUP)}>
            Créer un compte
          </button>
        </p>

        <div className="vy-badges">
          <span><Lock size={13} aria-hidden /> AES-256</span>
          <span><ShieldCheck size={13} aria-hidden /> RGPD</span>
          <span><MapPin size={13} aria-hidden /> Hébergé en France</span>
        </div>
      </main>

      <style jsx>{`
        .vyzor-login { position: relative; min-height: 100vh; width: 100%; display: flex; align-items: center; justify-content: center; padding: 24px; background: #09090b; overflow: hidden; font-family: "Inter", system-ui, -apple-system, sans-serif; }
        .vy-grid { position: absolute; inset: -2px; background-image: linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px); background-size: 48px 48px; mask-image: radial-gradient(circle at 50% 45%, #000 0%, #000 35%, transparent 78%); -webkit-mask-image: radial-gradient(circle at 50% 45%, #000 0%, #000 35%, transparent 78%); animation: vy-grid-drift 32s linear infinite; }
        @keyframes vy-grid-drift { 0% { background-position: 0 0, 0 0; } 100% { background-position: 48px 48px, 48px 48px; } }
        .vy-glow { position: absolute; border-radius: 50%; filter: blur(40px); pointer-events: none; }
        .vy-glow-1 { top: -140px; right: -80px; width: 460px; height: 460px; background: radial-gradient(circle, rgba(197,160,89,0.22), rgba(197,160,89,0) 70%); animation: vy-pulse 7s ease-in-out infinite; }
        .vy-glow-2 { bottom: -160px; left: -90px; width: 420px; height: 420px; background: radial-gradient(circle, rgba(197,160,89,0.12), rgba(197,160,89,0) 70%); animation: vy-pulse 9s ease-in-out infinite 1.5s; }
        @keyframes vy-pulse { 0%, 100% { opacity: 0.55; transform: scale(1); } 50% { opacity: 1; transform: scale(1.08); } }
        .vy-vignette { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at center, transparent 50%, rgba(0,0,0,0.55) 100%); }
        .vy-card { position: relative; z-index: 1; width: 100%; max-width: 400px; padding: 40px 36px; border-radius: 22px; background: rgba(15,15,18,0.72); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.22); box-shadow: 0 0 48px rgba(197,160,89,0.08), 0 24px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .vy-brand { display: flex; align-items: center; gap: 10px; margin-bottom: 32px; }
        .vy-brand-mark { width: 34px; height: 34px; border-radius: 9px; border: 1px solid rgba(197,160,89,0.45); display: flex; align-items: center; justify-content: center; background: rgba(197,160,89,0.06); }
        .vy-brand-name { color: #fff; font-weight: 600; letter-spacing: 2.5px; font-size: 16px; }
        .vy-eyebrow { font-size: 11px; letter-spacing: 2px; color: #c5a059; font-weight: 600; margin: 0 0 8px; }
        .vy-title { color: #fff; font-size: 28px; font-weight: 600; margin: 0 0 6px; letter-spacing: -0.5px; }
        .vy-subtitle { color: #9ca3af; font-size: 14px; margin: 0 0 28px; }
        .vy-label { display: block; color: #9ca3af; font-size: 12px; font-weight: 500; margin-bottom: 8px; }
        .vy-label-row { display: flex; align-items: center; justify-content: space-between; margin-top: 18px; }
        .vy-field { display: flex; align-items: center; gap: 10px; padding: 0 14px; height: 48px; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); transition: border-color 0.2s, box-shadow 0.2s, background 0.2s; }
        .vy-field:focus-within { border-color: rgba(197,160,89,0.6); background: rgba(197,160,89,0.04); box-shadow: 0 0 0 3px rgba(197,160,89,0.12); }
        .vy-field-icon { color: #6b7280; flex-shrink: 0; }
        .vy-field input { flex: 1; background: transparent; border: none; outline: none; color: #fff; font-size: 14px; font-family: inherit; min-width: 0; }
        .vy-field input::placeholder { color: #4b5563; }
        .vy-eye { background: none; border: none; color: #6b7280; cursor: pointer; padding: 4px; display: flex; transition: color 0.2s; }
        .vy-eye:hover { color: #9ca3af; }
        .vy-error { display: flex; align-items: center; gap: 8px; margin-top: 16px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-error :global(svg) { flex-shrink: 0; }
        .vy-submit { width: 100%; height: 50px; margin-top: 26px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:active:not(:disabled) { transform: scale(0.985); }
        .vy-submit:disabled { opacity: 0.7; cursor: default; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-spin 0.7s linear infinite; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
        .vy-divider { display: flex; align-items: center; gap: 12px; margin: 22px 0; }
        .vy-divider::before, .vy-divider::after { content: ""; flex: 1; height: 1px; background: rgba(255,255,255,0.08); }
        .vy-divider span { color: #6b7280; font-size: 11px; letter-spacing: 1px; }
        .vy-google { width: 100%; height: 48px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.02); color: #9ca3af; font-size: 14px; font-family: inherit; display: flex; align-items: center; justify-content: center; gap: 9px; cursor: not-allowed; }
        .vy-soon { font-size: 10px; color: #6b7280; border: 1px solid rgba(255,255,255,0.1); border-radius: 6px; padding: 2px 7px; }
        .vy-foot-link { text-align: center; color: #6b7280; font-size: 13px; margin: 22px 0 0; }
        .vy-link { background: none; border: none; color: #c5a059; font-size: inherit; font-family: inherit; cursor: pointer; padding: 0; transition: color 0.2s; }
        .vy-link:hover { color: #d4af6a; text-decoration: underline; }
        .vy-link-sm { font-size: 12px; }
        .vy-badges { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; margin-top: 26px; padding-top: 20px; border-top: 1px solid rgba(255,255,255,0.06); }
        .vy-badges span { display: inline-flex; align-items: center; gap: 5px; color: #6b7280; font-size: 11px; }
        @media (prefers-reduced-motion: reduce) { .vy-grid, .vy-glow-1, .vy-glow-2, .vy-card { animation: none; } }
      `}</style>
    </div>
  );
}
