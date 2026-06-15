// File: components/auth/VyzorLoginPage.tsx
// Page de connexion (design system unifié), branchée sur l'archi Vyzor :
//  - fond partagé via <AuthBackground>,
//  - auth via firebaseAuthGateway.signIn (garde email vérifié),
//  - destination via le routeur unique resolvePostAuthDestination (O2),
//  - "Créer un compte" → /cabinet/setup, "Oublié ?" → /forgot-password.
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock, Mail, MailCheck, X } from "lucide-react";
import { clearPendingVerification, peekPendingVerification } from "@/lib/auth/signupVerification";
import { endSignupTransition } from "@/lib/auth/signupTransition";
import { consumeAccountDeleted } from "@/lib/account/accountDeletedSignal";
import { resendVerificationWithCredentials } from "@/lib/auth/resendVerification";
import { firebaseAuthGateway } from "@/services/auth";
import { firestoreDb } from "@/lib/firebase";
import { resolvePostAuthDestination } from "@/lib/auth/postAuthRouter";
import { applyAccountSetup } from "@/lib/auth/applyAccountSetup";
import { fetchPendingInviteForCurrentUser } from "@/lib/auth/pendingInvite";
import { ACCOUNT_TYPES, type AccountType } from "@/lib/config/account-types";
import { ROUTES } from "@/lib/config/routes";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand, AuthTrustBadges } from "@/components/auth/authChrome";

const FIREBASE_ERROR_FR: Record<string, string> = {
  "auth/invalid-email": "Adresse email invalide.",
  "auth/user-disabled": "Ce compte a été désactivé.",
  "auth/user-not-found": "Aucun compte associé à cet email.",
  "auth/wrong-password": "Mot de passe incorrect.",
  "auth/invalid-credential": "Email ou mot de passe incorrect.",
  "auth/too-many-requests": "Trop de tentatives. Réessayez dans quelques minutes.",
  "auth/network-request-failed": "Problème de connexion réseau.",
  "auth/email-not-verified":
    "Tu dois d'abord confirmer ton email. Vérifie ta boîte mail (et tes spams) pour le lien de validation.",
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
  // Compte sans accountType : si une invitation entreprise est en attente pour
  // cet email, c'est un dirigeant à activer → /activate (jamais un cabinet).
  // Sinon, cabinet incomplet : on (re)crée la Firm puis on reprend l'onboarding.
  if (!accountType) {
    const pending = await fetchPendingInviteForCurrentUser();
    if (pending) {
      return ROUTES.ACTIVATE(pending.token);
    }
    try {
      await applyAccountSetup();
    } catch {
      /* best-effort */
    }
    return ROUTES.CABINET_PORTFOLIO;
  }
  return resolvePostAuthDestination({ authed: true, accountType, onboardingComplete });
}

// Brouillon de connexion conservé au niveau module : il SURVIT à un
// remontage de <VyzorLoginPage>. Cause racine du bug « le formulaire s'efface » :
// /login est sous <AccountTypeGuard publicOnly> ; une tentative de connexion
// avec un email non vérifié provoque un flicker signIn → signOut (la garde
// `auth/email-not-verified` du gateway déconnecte aussitôt). Pendant ce flicker,
// le guard voit transitoirement un user authentifié et déclenche une
// redirection/remontage → le `useState` local est réinitialisé et email + mdp
// sont perdus. En gardant le brouillon hors du cycle de vie du composant, les
// champs (et l'erreur) survivent au remontage. Effacé sur connexion réussie.
const loginDraft: { email: string; password: string; error: string | null; errorCode: string | null } = {
  email: "",
  password: "",
  error: null,
  errorCode: null,
};

export function VyzorLoginPage({
  postLoginRedirect = "",
  justSignedUp = false,
}: {
  postLoginRedirect?: string;
  /** Vrai quand on arrive depuis le signup (`/login?verifyEmail=1`). Affiche la
   *  bannière « vérifie ta boîte mail » de façon déterministe, même si le
   *  sessionStorage a été perdu. */
  justSignedUp?: boolean;
}) {
  const router = useRouter();
  // États initialisés depuis le brouillon module → résistants au remontage.
  const [email, setEmail] = useState(loginDraft.email);
  const [password, setPassword] = useState(loginDraft.password);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(loginDraft.error);
  const [errorCode, setErrorCode] = useState<string | null>(loginDraft.errorCode);
  // Renvoi du mail de confirmation depuis /login (bug « pas de recours »).
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  // Email à confirmer après un signup (déposé en sessionStorage avant signOut).
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  // Fermeture manuelle de la bannière « vérifie ta boîte mail » (croix).
  const [verifyDismissed, setVerifyDismissed] = useState(false);
  // Confirmation one-shot « compte supprimé » (posée par AccountView avant signOut).
  const [accountDeleted, setAccountDeleted] = useState(false);

  // Setters qui synchronisent le brouillon module (survit au remontage).
  function updateEmail(v: string) {
    loginDraft.email = v;
    setEmail(v);
  }
  function updatePassword(v: string) {
    loginDraft.password = v;
    setPassword(v);
  }
  function setLoginError(message: string | null, code: string | null) {
    loginDraft.error = message;
    loginDraft.errorCode = code;
    setError(message);
    setErrorCode(code);
  }

  // Lecture du sessionStorage au montage (système externe). On PEEK (sans
  // effacer) : la bannière reste affichée même si le composant se remonte à
  // cause de la course de redirection des gardes post-signup. L'effacement est
  // explicite (connexion réussie ou croix). Sinon la bannière clignotait puis
  // disparaissait au remontage.
  useEffect(() => {
    // Arrivée sur /login = destination finale : on lève le verrou de transition
    // signup (le garde publicOnly retrouve son comportement normal).
    endSignupTransition();
    const pending = peekPendingVerification();
    if (pending) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- init depuis un système externe (sessionStorage), pas une cascade de rendus
      setVerificationEmail(pending);
      if (!loginDraft.email) updateEmail(pending); // pré-remplit le champ post-vérif.
    }
  }, []);

  // Décompte du cooldown anti-spam du renvoi (serveur rate-limité à 5/15 min).
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => setResendCooldown((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  // Lecture one-shot du signal « compte supprimé » (système externe : sessionStorage).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- init depuis sessionStorage, pas une cascade de rendus
    if (consumeAccountDeleted()) setAccountDeleted(true);
  }, []);

  // Auto-dismiss de la confirmation après quelques secondes (reste fermable).
  useEffect(() => {
    if (!accountDeleted) return;
    const id = window.setTimeout(() => setAccountDeleted(false), 6000);
    return () => window.clearTimeout(id);
  }, [accountDeleted]);

  // Bannière post-inscription : affichée si on vient du signup (param d'URL
  // déterministe) OU si un email en attente a été récupéré du sessionStorage —
  // tant que l'utilisateur ne l'a pas fermée.
  const showVerifyBanner = !verifyDismissed && (justSignedUp || verificationEmail !== null);

  function dismissVerifyBanner() {
    setVerifyDismissed(true);
    setVerificationEmail(null);
    clearPendingVerification();
  }
  // Bouton « Renvoyer le mail » : uniquement quand l'erreur est « email non
  // vérifié » (sinon hors sujet).
  const showResend = errorCode === "auth/email-not-verified";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoginError(null, null);
    setResendNotice(null);
    setLoading(true);
    try {
      const user = await firebaseAuthGateway.signIn({ email: email.trim(), password });
      // Connexion réussie : on purge le brouillon (ne pas laisser email+mdp en
      // mémoire pour la session suivante du même onglet) + le signal de
      // vérification en attente (email désormais confirmé puisque le signIn a
      // passé la garde « email vérifié »).
      loginDraft.email = "";
      loginDraft.password = "";
      loginDraft.error = null;
      loginDraft.errorCode = null;
      clearPendingVerification();
      const dest = user?.uid
        ? await destinationForUser(user.uid, postLoginRedirect)
        : postLoginRedirect || ROUTES.SYNTHESE;
      router.replace(dest);
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      // setLoginError écrit le brouillon module → l'erreur survit au remontage
      // éventuel déclenché par le flicker signIn → signOut.
      setLoginError(FIREBASE_ERROR_FR[code] ?? "Une erreur est survenue. Réessayez.", code);
      setLoading(false);
    }
  }

  async function handleResend() {
    if (resending || resendCooldown > 0) return;
    setResending(true);
    setResendNotice(null);
    const result = await resendVerificationWithCredentials(email, password, firebaseAuthGateway);
    setResending(false);
    if (result.ok) {
      setResendNotice("Mail renvoyé ! Vérifie ta boîte mail et tes spams.");
      setResendCooldown(45);
    } else {
      setResendNotice(result.message);
    }
  }

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={32} />

        <p className="vy-eyebrow">COCKPIT FINANCIER</p>
        <h1 className="vy-title">Connexion</h1>
        <p className="vy-subtitle">Accédez à votre tableau de bord</p>

        {accountDeleted && (
          <div className="vy-deleted" role="status">
            <CheckCircle2 size={18} aria-hidden />
            <span>Votre compte a bien été supprimé.</span>
            <button
              type="button"
              className="vy-deleted-close"
              onClick={() => setAccountDeleted(false)}
              aria-label="Fermer la confirmation"
            >
              <X size={15} aria-hidden />
            </button>
          </div>
        )}

        {showVerifyBanner && (
          <div className="vy-sent" role="status">
            <MailCheck size={18} aria-hidden />
            <div className="vy-sent-body">
              <p className="vy-sent-title">Votre compte a été créé.</p>
              <p className="vy-sent-text">
                Un email de confirmation vient de vous être envoyé
                {verificationEmail ? <> à <strong>{verificationEmail}</strong></> : null}.
                Cliquez sur le lien qu&apos;il contient pour activer votre compte, puis
                connectez-vous. Pensez à vérifier vos courriers indésirables (spams) si
                vous ne le voyez pas.
              </p>
            </div>
            <button
              type="button"
              className="vy-sent-close"
              onClick={dismissVerifyBanner}
              aria-label="Fermer le message"
            >
              <X size={15} aria-hidden />
            </button>
          </div>
        )}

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
              onChange={(e) => updateEmail(e.target.value)}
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
              onChange={(e) => updatePassword(e.target.value)}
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

          {showResend && (
            <div className="vy-resend">
              <button
                type="button"
                className="vy-resend-btn"
                disabled={resending || resendCooldown > 0}
                onClick={() => void handleResend()}
              >
                {resending
                  ? "Envoi…"
                  : resendCooldown > 0
                    ? `Renvoyer le mail (${resendCooldown}s)`
                    : "Renvoyer le mail de confirmation"}
              </button>
              {resendNotice && (
                <p className="vy-resend-note" role="status">{resendNotice}</p>
              )}
            </div>
          )}

          <button type="submit" className="vy-submit" data-tour-id="login-submit" disabled={loading}>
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
          <button
            type="button"
            className="vy-link"
            data-tour-id="login-create-account"
            onClick={() => router.push(ROUTES.SIGNUP)}
          >
            Créer un compte
          </button>
        </p>

        <AuthTrustBadges />
      </main>

      <style jsx>{`
        .vy-card { width: 100%; max-width: 400px; padding: 40px 36px; border-radius: 22px; background: rgba(15,15,18,0.72); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.20); box-shadow: 0 0 48px rgba(197,160,89,0.07), 0 24px 60px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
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
        .vy-sent { display: flex; align-items: flex-start; gap: 11px; margin: 4px 0 24px; padding: 14px 14px 14px 15px; border-radius: 12px; background: rgba(34,197,94,0.08); border: 1px solid rgba(34,197,94,0.28); color: #bbf7d0; font-size: 13px; line-height: 1.55; }
        .vy-sent > :global(svg) { flex-shrink: 0; color: #4ade80; margin-top: 1px; }
        .vy-sent-body { flex: 1; min-width: 0; }
        .vy-sent-title { margin: 0 0 3px; color: #fff; font-weight: 600; font-size: 13.5px; }
        .vy-sent-text { margin: 0; color: #bbf7d0; font-size: 12.5px; line-height: 1.55; }
        .vy-sent-text strong { color: #fff; font-weight: 600; word-break: break-word; }
        .vy-sent-close { display: flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; margin: -12px -8px -12px 0; padding: 0; background: none; border: none; border-radius: 8px; color: #86efac; cursor: pointer; transition: background 0.2s, color 0.2s; }
        .vy-sent-close:hover { background: rgba(34,197,94,0.15); color: #dcfce7; }
        .vy-sent-close :global(svg) { margin-top: 0; }
        .vy-deleted { display: flex; align-items: center; gap: 11px; margin: 4px 0 24px; padding: 13px 15px; border-radius: 12px; background: rgba(34,197,94,0.10); border: 1px solid rgba(34,197,94,0.30); color: #bbf7d0; font-size: 13.5px; line-height: 1.5; }
        .vy-deleted :global(svg) { flex-shrink: 0; color: #4ade80; }
        .vy-deleted span { flex: 1; }
        .vy-deleted-close { display: flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; margin: -10px -6px -10px 0; padding: 0; background: none; border: none; border-radius: 8px; color: #86efac; cursor: pointer; transition: background 0.2s, color 0.2s; }
        .vy-deleted-close:hover { background: rgba(34,197,94,0.15); color: #dcfce7; }
        .vy-resend { margin-top: 12px; }
        .vy-resend-btn { width: 100%; min-height: 44px; border-radius: 10px; border: 1px solid rgba(197,160,89,0.4); background: rgba(197,160,89,0.08); color: #d4af6a; font-size: 13px; font-weight: 500; font-family: inherit; cursor: pointer; transition: background 0.2s, border-color 0.2s; }
        .vy-resend-btn:hover:not(:disabled) { background: rgba(197,160,89,0.14); border-color: rgba(197,160,89,0.6); }
        .vy-resend-btn:disabled { opacity: 0.6; cursor: not-allowed; }
        .vy-resend-note { margin: 8px 0 0; color: #9ca3af; font-size: 12.5px; line-height: 1.5; text-align: center; }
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
      `}</style>
    </AuthBackground>
  );
}
