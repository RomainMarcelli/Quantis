// File: components/auth/VyzorSignupPage.tsx
// Création de compte CABINET — page UNIQUE (fusion ex-/cabinet/setup + /register).
// Champs minimaux : nom du cabinet + email + mot de passe. Self-signup ⇒
// firm_member (O1). Design system unifié.
// Fix D : si la création du cabinet échoue, erreur visible + blocage, retry sans
// recréer le compte Firebase (pas de compte incohérent).
"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Building2, Check, Circle, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { firebaseAuth } from "@/lib/firebase";
import { applyAccountSetup, AccountSetupError } from "@/lib/auth/applyAccountSetup";
import { markPendingVerification } from "@/lib/auth/signupVerification";
import { beginSignupTransition } from "@/lib/auth/signupTransition";
import { resendVerificationAuthenticated } from "@/lib/auth/resendVerification";
import {
  getPasswordRuleChecks,
  isPasswordCompliant,
  passwordStrengthLabel,
  validatePassword,
} from "@/lib/auth/passwordPolicy";
import { ROUTES } from "@/lib/config/routes";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand, AuthTrustBadges } from "@/components/auth/authChrome";

const FIREBASE_ERROR_FR: Record<string, string> = {
  "auth/email-already-in-use": "Un compte existe déjà pour cet email. Connectez-vous.",
  "auth/invalid-email": "Adresse email invalide.",
  "auth/weak-password":
    "Mot de passe trop faible (12 caractères minimum, avec majuscule, minuscule, chiffre et caractère spécial).",
  "auth/network-request-failed": "Problème de connexion réseau.",
};

// Niveau de force → classe de couleur (palette de la page auth, île dark).
function strengthLevel(score: number): "weak" | "medium" | "good" | "strong" {
  if (score <= 1) return "weak";
  if (score === 2) return "medium";
  if (score === 3) return "good";
  return "strong";
}

function emailValid(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

export function VyzorSignupPage({ next = "" }: { next?: string }) {
  const router = useRouter();
  const authCreatedRef = useRef(false);

  const [firmName, setFirmName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedCgu, setAcceptedCgu] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Politique de mot de passe (source partagée client/serveur). La checklist et
  // la barre de force se mettent à jour en direct ; le bouton reste bloqué tant
  // que toutes les règles ne sont pas satisfaites.
  const pwd = useMemo(() => validatePassword(password), [password]);
  const ruleChecks = useMemo(() => getPasswordRuleChecks(password), [password]);
  const level = strengthLevel(pwd.score);

  function validate(): string | null {
    if (!firmName.trim()) return "Le nom du cabinet est requis.";
    if (firmName.trim().length > 120) return "Nom du cabinet trop long (max 120).";
    if (!emailValid(email)) return "Adresse email invalide.";
    if (!isPasswordCompliant(password))
      return "Mot de passe trop faible : 12 caractères minimum, avec majuscule, minuscule, chiffre et caractère spécial.";
    if (!acceptedCgu) return "Vous devez accepter les conditions d'utilisation.";
    return null;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const v = validate();
    if (v) {
      setError(v);
      return;
    }
    setError(null);
    setSubmitting(true);
    // Verrou de transition : empêche le AccountTypeGuard `publicOnly` d'éjecter
    // /register pendant que l'utilisateur est transitoirement authentifié (sinon
    // course de redirection → bannière /login perdue).
    beginSignupTransition();
    try {
      // 1) Compte Firebase (une seule fois — un retry après échec de config ne
      //    rejoue PAS register()).
      if (!authCreatedRef.current) {
        await firebaseAuthGateway.register({
          email: email.trim(),
          password,
          firstName: "",
          lastName: "",
          companyName: firmName.trim(),
          siren: "",
          companySize: "",
          sector: "",
          usageObjectives: [],
        });
        authCreatedRef.current = true;
      }
      // 2) Création du cabinet (atomique côté serveur ; lève si échec — fix D).
      //    On transmet le mot de passe pour une validation serveur de la
      //    politique forte (defense-in-depth, jamais stocké côté serveur).
      await applyAccountSetup(firmName.trim(), password);
      // 3) Envoi de l'email de vérification via l'endpoint DÉDIÉ (send-verification)
      //    — le MÊME que le bouton « Renvoyer le mail » de /login, donc éprouvé.
      //    Awaité ici (session encore active) → fiable, contrairement à l'ancien
      //    envoi best-effort de firm/create qui pouvait échouer silencieusement.
      //    Un échec d'envoi ne bloque pas l'arrivée sur /login (bouton renvoyer).
      try {
        await resendVerificationAuthenticated(firebaseAuthGateway);
      } catch {
        /* l'utilisateur pourra renvoyer depuis /login */
      }
      // 4) On mémorise l'email à confirmer AVANT le signOut : /login affichera la
      //    bannière « email de vérification envoyé » (lecture peek persistante).
      markPendingVerification(email.trim());
      // 5) On se déconnecte : la connexion exige un email vérifié
      //    (services/auth.signIn → auth/email-not-verified). On bascule sur
      //    /login avec `?verifyEmail=1` (param déterministe). Le verrou de
      //    transition garantit que /register n'éjecte pas avant ce replace.
      await firebaseAuthGateway.signOut();
      const nextParam =
        next && next.startsWith("/") ? `&next=${encodeURIComponent(next)}` : "";
      router.replace(`${ROUTES.LOGIN}?verifyEmail=1${nextParam}`);
    } catch (err) {
      // Échec APRÈS création du compte Firebase → compte ORPHELIN (sans cabinet).
      // On le supprime pour : (1) libérer l'email (retry propre), (2) éviter de
      // rester authentifié avec un compte incohérent que le garde éjecterait
      // vers un écran cassé. On NE lève PAS le verrou de transition ici : il
      // maintient /register visible (pas d'éjection) le temps d'afficher
      // l'erreur, et se relâche seul (sécurité 15 s) ou au prochain submit.
      if (authCreatedRef.current) {
        try {
          await firebaseAuth.currentUser?.delete();
        } catch {
          // delete impossible (ré-auth requise) → au moins se déconnecter.
          try {
            await firebaseAuthGateway.signOut();
          } catch {
            /* best-effort */
          }
        }
        authCreatedRef.current = false; // un retry recréera proprement le compte.
      }
      if (err instanceof AccountSetupError) {
        setError(err.message); // message serveur explicite (ex. 409 invitation).
        setSubmitting(false);
        return;
      }
      const code = (err as { code?: string }).code ?? "";
      setError(FIREBASE_ERROR_FR[code] ?? "Une erreur est survenue. Réessayez.");
      setSubmitting(false);
    }
  }

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={32} />

        <p className="vy-eyebrow">CRÉATION DE COMPTE</p>
        <h1 className="vy-title">Créer votre cabinet</h1>
        <p className="vy-subtitle">Quelques secondes pour démarrer sur Vyzor.</p>

        <form onSubmit={handleSubmit} noValidate>
          <label className="vy-label" htmlFor="vy-firm">Nom du cabinet</label>
          <div className="vy-field" data-tour-id="signup-firm">
            <Building2 className="vy-field-icon" size={18} aria-hidden />
            <input id="vy-firm" value={firmName} onChange={(e) => setFirmName(e.target.value)}
              placeholder="Cabinet Durand & Associés" autoComplete="organization" required />
          </div>

          <label className="vy-label vy-mt" htmlFor="vy-email">Email</label>
          <div className="vy-field" data-tour-id="signup-email">
            <Mail className="vy-field-icon" size={18} aria-hidden />
            <input id="vy-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="vous@cabinet.fr" autoComplete="email" required />
          </div>

          <label className="vy-label vy-mt" htmlFor="vy-password">Mot de passe</label>
          <div className="vy-field" data-tour-id="signup-password">
            <Lock className="vy-field-icon" size={18} aria-hidden />
            <input id="vy-password" type={showPassword ? "text" : "password"} value={password}
              onChange={(e) => setPassword(e.target.value)} placeholder="12 caractères minimum"
              autoComplete="new-password" required aria-describedby="vy-pw-rules" />
            <button type="button" className="vy-eye" onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}>
              {showPassword ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
            </button>
          </div>

          {password.length > 0 && (
            <div className="vy-pw">
              {/* Barre de force (4 segments, couleur graduée danger → succès). */}
              <div className="vy-pw-bar" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`vy-pw-seg${pwd.score > i ? ` vy-pw-seg--${level}` : ""}`}
                  />
                ))}
              </div>
              <p className="vy-pw-strength">
                Force : <strong className={`vy-pw-label--${level}`}>{passwordStrengthLabel(pwd.score)}</strong>
              </p>
              {/* Checklist live — annoncée aux lecteurs d'écran (aria-live). */}
              <ul id="vy-pw-rules" className="vy-pw-list" aria-live="polite">
                {ruleChecks.map((rule) => (
                  <li key={rule.key} className={rule.isValid ? "vy-pw-ok" : ""}>
                    {rule.isValid ? <Check size={13} aria-hidden /> : <Circle size={13} aria-hidden />}
                    <span>{rule.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <label className="vy-cgu" data-tour-id="signup-cgu">
            <input id="vy-cgu" type="checkbox" checked={acceptedCgu} onChange={(e) => setAcceptedCgu(e.target.checked)} />
            <span>
              J&apos;accepte les{" "}
              <a href="/cgu" target="_blank" rel="noreferrer">conditions d&apos;utilisation</a> et la{" "}
              <a href="/privacy" target="_blank" rel="noreferrer">politique de confidentialité</a>.
            </span>
          </label>

          {error && (
            <div className="vy-error" role="alert">
              <AlertCircle size={16} aria-hidden /> {error}
            </div>
          )}

          <button
            type="submit"
            className="vy-submit"
            data-tour-id="signup-submit"
            disabled={submitting || !pwd.valid}
          >
            {submitting ? <span className="vy-spinner" aria-hidden /> : <>Créer mon compte</>}
          </button>
        </form>

        <p className="vy-foot-link">
          Déjà un compte ?{" "}
          <button type="button" className="vy-link" onClick={() => router.push(ROUTES.LOGIN)}>Se connecter</button>
        </p>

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
        .vy-eye { background: none; border: none; color: #6b7280; cursor: pointer; padding: 4px; display: flex; transition: color 0.2s; }
        .vy-eye:hover { color: #9ca3af; }
        .vy-pw { margin-top: 12px; }
        .vy-pw-bar { display: flex; gap: 5px; }
        .vy-pw-seg { flex: 1; height: 4px; border-radius: 3px; background: rgba(255,255,255,0.08); transition: background 0.25s ease; }
        .vy-pw-seg--weak { background: #ef4444; }
        .vy-pw-seg--medium { background: #f59e0b; }
        .vy-pw-seg--good { background: #eab308; }
        .vy-pw-seg--strong { background: #22c55e; }
        .vy-pw-strength { margin: 8px 0 0; font-size: 12px; color: #9ca3af; }
        .vy-pw-strength strong { font-weight: 600; }
        .vy-pw-label--weak { color: #fca5a5; }
        .vy-pw-label--medium { color: #fcd34d; }
        .vy-pw-label--good { color: #fde047; }
        .vy-pw-label--strong { color: #86efac; }
        .vy-pw-list { list-style: none; margin: 12px 0 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 7px 14px; }
        .vy-pw-list li { display: flex; align-items: center; gap: 7px; font-size: 12px; color: #6b7280; transition: color 0.2s ease; }
        .vy-pw-list li :global(svg) { flex-shrink: 0; color: #4b5563; transition: color 0.2s ease; }
        .vy-pw-list li.vy-pw-ok { color: #bbf7d0; }
        .vy-pw-list li.vy-pw-ok :global(svg) { color: #22c55e; }
        @media (prefers-reduced-motion: reduce) {
          .vy-pw-seg, .vy-pw-list li, .vy-pw-list li :global(svg) { transition: none; }
        }
        .vy-cgu { display: flex; align-items: flex-start; gap: 9px; margin-top: 18px; color: #9ca3af; font-size: 12.5px; line-height: 1.55; cursor: pointer; }
        .vy-cgu input { margin-top: 2px; accent-color: #c5a059; width: 15px; height: 15px; flex-shrink: 0; }
        .vy-cgu a { color: #c5a059; }
        .vy-cgu a:hover { text-decoration: underline; }
        .vy-error { display: flex; align-items: center; gap: 8px; margin-top: 16px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-error :global(svg) { flex-shrink: 0; }
        .vy-submit { width: 100%; height: 50px; margin-top: 24px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:active:not(:disabled) { transform: scale(0.985); }
        .vy-submit:disabled { opacity: 0.7; cursor: default; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-spin 0.7s linear infinite; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
        .vy-foot-link { text-align: center; color: #6b7280; font-size: 13px; margin: 22px 0 0; }
        .vy-link { background: none; border: none; color: #c5a059; font-size: inherit; font-family: inherit; cursor: pointer; padding: 0; }
        .vy-link:hover { color: #d4af6a; text-decoration: underline; }
      `}</style>
    </AuthBackground>
  );
}
