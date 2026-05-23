// File: components/auth/ActivateView.tsx
// Activation d'un compte entreprise (company_owner) depuis le lien email
// (/activate?token=) — design system unifié. Aligné sur le signup cabinet :
// nom de l'entreprise + email (figé par l'invitation) + mot de passe, PLUS
// secteur + taille + niveau de connaissances finance (profil cockpit).
// Email FIGÉ → garantit la vérif D4 (email signup == invite.email).
// Persistance : register (auth) + saveUserProfile (companyName/secteur/taille)
// + setUserLevel (niveau finance) + invite/accept (rattachement Company).
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Building2, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { saveUserProfile } from "@/services/userProfileStore";
import { setUserLevel, USER_LEVEL_META } from "@/lib/ai/userLevel";
import type { UserLevel } from "@/lib/ai/types";
import {
  COMPANY_SIZE_OPTIONS,
  SECTOR_OPTIONS,
  OTHER_SECTOR_OPTION_VALUE,
  type CompanySizeValue,
} from "@/lib/onboarding/options";
import { resolvePostAuthDestination } from "@/lib/auth/postAuthRouter";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import { ROUTES } from "@/lib/config/routes";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand, AuthTrustBadges } from "@/components/auth/authChrome";

type LookupState =
  | { status: "loading" }
  | { status: "valid"; companyName: string; email: string }
  | { status: "expired" | "used" | "not_found" }
  | { status: "error"; message: string };

type ApiResponse =
  | { status: "valid"; companyName: string; email: string }
  | { status: "expired" | "used" | "not_found"; companyName?: string }
  | { error?: string };

const LEVELS: UserLevel[] = ["beginner", "intermediate", "expert"];

export function ActivateView({ token }: { token: string }) {
  const router = useRouter();
  const [lookup, setLookup] = useState<LookupState>({ status: "loading" });

  const [companyName, setCompanyName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [sector, setSector] = useState("");
  const [customSector, setCustomSector] = useState("");
  const [companySize, setCompanySize] = useState<CompanySizeValue | "">("");
  const [level, setLevel] = useState<UserLevel | "">("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/invite/${encodeURIComponent(token)}`);
        const payload = (await res.json().catch(() => ({}))) as ApiResponse;
        if (cancelled) return;
        if ("status" in payload && payload.status === "valid") {
          setLookup({ status: "valid", companyName: payload.companyName, email: payload.email });
          setCompanyName(payload.companyName);
        } else if (
          "status" in payload &&
          (payload.status === "expired" || payload.status === "used" || payload.status === "not_found")
        ) {
          setLookup({ status: payload.status });
        } else {
          setLookup({ status: "error", message: ("error" in payload && payload.error) || "Réponse inattendue." });
        }
      } catch (err) {
        if (!cancelled) {
          setLookup({ status: "error", message: err instanceof Error ? err.message : "Erreur inconnue." });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  function validate(): string | null {
    if (companyName.trim().length < 2) return "Le nom de l'entreprise est requis.";
    if (password.length < 8) return "Mot de passe : 8 caractères minimum.";
    const finalSector = sector === OTHER_SECTOR_OPTION_VALUE ? customSector.trim() : sector;
    if (!finalSector) return "Veuillez choisir un secteur.";
    if (!companySize) return "Veuillez choisir une taille d'entreprise.";
    if (!level) return "Veuillez indiquer votre niveau en finance.";
    return null;
  }

  async function handleActivate(e: FormEvent) {
    e.preventDefault();
    if (lookup.status !== "valid" || submitting) return;
    const v = validate();
    if (v) {
      setError(v);
      return;
    }
    setError(null);
    setSubmitting(true);
    const finalSector = sector === OTHER_SECTOR_OPTION_VALUE ? customSector.trim() : sector;
    try {
      // 1) Compte Firebase (email FIGÉ par l'invitation).
      const user = await firebaseAuthGateway.register({
        email: lookup.email,
        password,
        firstName: "",
        lastName: "",
        companyName: companyName.trim(),
        siren: "",
        companySize: companySize as CompanySizeValue,
        sector: finalSector,
        usageObjectives: [],
      });
      // 2) Profil cockpit (secteur / taille / nom entreprise).
      if (user?.uid) {
        await saveUserProfile(user.uid, {
          firstName: "",
          lastName: "",
          companyName: companyName.trim(),
          siren: "",
          companySize,
          sector: finalSector,
          email: lookup.email,
          usageObjectives: [],
        });
      }
      // 3) Niveau de connaissances finance (personnalisation IA / rendus).
      setUserLevel(level as UserLevel);
      // 4) Acceptation de l'invitation (rattachement Company, type figé).
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session indisponible. Réessayez.");
      const res = await fetch(ROUTES.API_INVITE_ACCEPT, {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        const detail = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(detail.error || "Activation impossible. Réessayez.");
      }
      // 5) Cockpit de SA company.
      router.replace(
        resolvePostAuthDestination({
          authed: true,
          accountType: ACCOUNT_TYPES.COMPANY_OWNER,
          onboardingComplete: true,
        }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Activation impossible.";
      setError(
        /email-already-in-use|already exists/i.test(msg)
          ? "Un compte existe déjà pour cet email. Connectez-vous."
          : msg,
      );
      setSubmitting(false);
    }
  }

  const invalidMessage =
    lookup.status === "expired"
      ? "Cette invitation a expiré. Demandez à votre cabinet d'en envoyer une nouvelle."
      : lookup.status === "used"
        ? "Cette invitation a déjà été utilisée. Connectez-vous directement."
        : lookup.status === "not_found"
          ? "Invitation introuvable. Vérifiez le lien reçu par email."
          : lookup.status === "error"
            ? `Erreur : ${lookup.message}`
            : "";

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={28} />

        {lookup.status === "loading" ? (
          <div className="vy-loading"><Loader2 className="vy-spin" size={22} aria-hidden /></div>
        ) : lookup.status === "valid" ? (
          <>
            <p className="vy-eyebrow">ACTIVATION</p>
            <h1 className="vy-title">Activez votre accès</h1>
            <p className="vy-subtitle">Créez votre mot de passe et complétez votre profil.</p>

            <form onSubmit={handleActivate} noValidate>
              <label className="vy-label" htmlFor="vy-company">Nom de l&apos;entreprise</label>
              <div className="vy-field">
                <Building2 className="vy-field-icon" size={18} aria-hidden />
                <input id="vy-company" value={companyName} onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Mon entreprise" autoComplete="organization" />
              </div>

              <label className="vy-label vy-mt" htmlFor="vy-email">Email</label>
              <input id="vy-email" type="email" value={lookup.email} readOnly aria-label="Email" className="vy-input vy-ro" />

              <label className="vy-label vy-mt" htmlFor="vy-pwd">Mot de passe</label>
              <div className="vy-field">
                <Lock className="vy-field-icon" size={18} aria-hidden />
                <input id="vy-pwd" type={showPassword ? "text" : "password"} value={password}
                  onChange={(e) => setPassword(e.target.value)} placeholder="8 caractères minimum" autoComplete="new-password" />
                <button type="button" className="vy-eye" onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Masquer" : "Afficher"}>
                  {showPassword ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
                </button>
              </div>

              <label className="vy-label vy-mt" htmlFor="vy-sector">Secteur d&apos;activité</label>
              <select id="vy-sector" className="vy-input" value={sector} onChange={(e) => setSector(e.target.value)}>
                <option value="">Sélectionnez…</option>
                {SECTOR_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                <option value={OTHER_SECTOR_OPTION_VALUE}>{OTHER_SECTOR_OPTION_VALUE}</option>
              </select>
              {sector === OTHER_SECTOR_OPTION_VALUE ? (
                <input className="vy-input vy-mt-sm" value={customSector} onChange={(e) => setCustomSector(e.target.value)}
                  placeholder="Précisez votre secteur" />
              ) : null}

              <label className="vy-label vy-mt" htmlFor="vy-size">Taille de l&apos;entreprise</label>
              <select id="vy-size" className="vy-input" value={companySize}
                onChange={(e) => setCompanySize(e.target.value as CompanySizeValue | "")}>
                <option value="">Sélectionnez…</option>
                {COMPANY_SIZE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label} · {o.range}</option>
                ))}
              </select>

              <label className="vy-label vy-mt">Votre niveau en finance</label>
              <div className="vy-levels">
                {LEVELS.map((lv) => (
                  <button key={lv} type="button" title={USER_LEVEL_META[lv].description}
                    className={`vy-level ${level === lv ? "active" : ""}`} onClick={() => setLevel(lv)}>
                    {USER_LEVEL_META[lv].label}
                  </button>
                ))}
              </div>

              {error ? <div className="vy-error" role="alert">{error}</div> : null}

              <button type="submit" className="vy-submit" disabled={submitting}>
                {submitting ? <span className="vy-spinner" aria-hidden /> : <>Activer mon compte</>}
              </button>
            </form>
          </>
        ) : (
          <>
            <p className="vy-eyebrow">ACTIVATION</p>
            <h1 className="vy-title">Invitation indisponible</h1>
            <p className="vy-subtitle">{invalidMessage}</p>
            <button type="button" className="vy-submit" onClick={() => router.push(ROUTES.LOGIN)}>
              Aller à la connexion
            </button>
          </>
        )}

        <AuthTrustBadges />
      </main>

      <style jsx>{`
        .vy-card { width: 100%; max-width: 440px; padding: 38px 36px; border-radius: 22px; background: rgba(15,15,18,0.72); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.20); box-shadow: 0 0 48px rgba(197,160,89,0.07), 0 24px 60px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .vy-loading { display: flex; justify-content: center; padding: 28px 0; color: #9ca3af; }
        .vy-spin { animation: vy-spin 0.8s linear infinite; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
        .vy-eyebrow { font-size: 11px; letter-spacing: 2px; color: #c5a059; font-weight: 600; margin: 0 0 8px; }
        .vy-title { color: #fff; font-size: 26px; font-weight: 600; margin: 0 0 6px; letter-spacing: -0.5px; }
        .vy-subtitle { color: #9ca3af; font-size: 14px; line-height: 1.6; margin: 0 0 22px; }
        .vy-label { display: block; color: #9ca3af; font-size: 12px; font-weight: 500; margin-bottom: 8px; }
        .vy-mt { margin-top: 16px; }
        .vy-mt-sm { margin-top: 8px; }
        .vy-field { display: flex; align-items: center; gap: 10px; padding: 0 14px; height: 48px; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); transition: border-color 0.2s, box-shadow 0.2s, background 0.2s; }
        .vy-field:focus-within { border-color: rgba(197,160,89,0.6); background: rgba(197,160,89,0.04); box-shadow: 0 0 0 3px rgba(197,160,89,0.12); }
        .vy-field-icon { color: #6b7280; flex-shrink: 0; }
        .vy-field input { flex: 1; background: transparent; border: none; outline: none; color: #fff; font-size: 14px; font-family: inherit; min-width: 0; }
        .vy-field input::placeholder { color: #4b5563; }
        .vy-eye { background: none; border: none; color: #6b7280; cursor: pointer; padding: 4px; display: flex; }
        .vy-eye:hover { color: #9ca3af; }
        .vy-input { width: 100%; height: 48px; padding: 0 14px; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); color: #fff; font-size: 14px; font-family: inherit; outline: none; transition: border-color 0.2s, box-shadow 0.2s, background 0.2s; }
        .vy-input:focus { border-color: rgba(197,160,89,0.6); background: rgba(197,160,89,0.04); box-shadow: 0 0 0 3px rgba(197,160,89,0.12); }
        .vy-input::placeholder { color: #4b5563; }
        .vy-ro { color: #9ca3af; cursor: default; }
        select.vy-input { appearance: none; -webkit-appearance: none; cursor: pointer; background-image: url("data:image/svg+xml,%3Csvg width='12' height='8' viewBox='0 0 12 8' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%239ca3af' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 14px center; padding-right: 36px; }
        select.vy-input option { background: #15151c; color: #fff; }
        .vy-levels { display: flex; gap: 8px; }
        .vy-level { flex: 1; height: 42px; border-radius: 10px; font-size: 13px; font-weight: 500; font-family: inherit; cursor: pointer; color: #9ca3af; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); transition: all 0.18s; }
        .vy-level:hover { border-color: rgba(197,160,89,0.3); }
        .vy-level.active { color: #c5a059; background: rgba(197,160,89,0.08); border-color: rgba(197,160,89,0.5); }
        .vy-error { margin-top: 16px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-submit { width: 100%; height: 50px; margin-top: 22px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:active:not(:disabled) { transform: scale(0.985); }
        .vy-submit:disabled { opacity: 0.7; cursor: default; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-spin 0.7s linear infinite; }
      `}</style>
    </AuthBackground>
  );
}
