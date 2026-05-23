// File: components/auth/ActivateView.tsx
// Activation d'un compte entreprise (company_owner) depuis le lien email
// (/activate?token=) — design system unifié (<AuthBackground> + carte + marque).
// Lookup token → création mot de passe (email FIGÉ par l'invitation → garantit
// la vérif D4) → register + POST /api/invite/accept → routeur unique.
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Building2, Loader2 } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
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

export function ActivateView({ token }: { token: string }) {
  const router = useRouter();
  const [lookup, setLookup] = useState<LookupState>({ status: "loading" });
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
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

  async function handleActivate(e: FormEvent) {
    e.preventDefault();
    if (lookup.status !== "valid") return;
    setError(null);
    if (password.length < 8) {
      setError("Le mot de passe doit faire au moins 8 caractères.");
      return;
    }
    if (password !== confirm) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }
    setSubmitting(true);
    try {
      await firebaseAuthGateway.register({
        email: lookup.email,
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        companyName: lookup.companyName,
        siren: "",
        companySize: "",
        sector: "",
        usageObjectives: [],
      });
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
          <div className="vy-act-loading">
            <Loader2 className="vy-act-spin" size={22} aria-hidden />
          </div>
        ) : lookup.status === "valid" ? (
          <>
            <p className="vy-eyebrow">ACTIVATION</p>
            <h1 className="vy-title">Activez votre accès</h1>
            <p className="vy-subtitle">
              <span className="vy-act-company">
                <Building2 size={14} aria-hidden /> {lookup.companyName}
              </span>
              <br />
              Créez votre mot de passe pour accéder à votre cockpit.
            </p>

            <form onSubmit={handleActivate} noValidate>
              <input type="email" value={lookup.email} readOnly aria-label="Email" className="vy-input vy-input-ro" />
              <div className="vy-row">
                <input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Prénom" className="vy-input" />
                <input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Nom" className="vy-input" />
              </div>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder="Mot de passe (8 caractères min.)" autoComplete="new-password" className="vy-input" />
              <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
                placeholder="Confirmez le mot de passe" autoComplete="new-password" className="vy-input" />

              {error ? <div className="vy-error" role="alert">{error}</div> : null}

              <button type="submit" className="vy-submit" disabled={submitting || !password || !confirm}>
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
        .vy-card { width: 100%; max-width: 420px; padding: 38px 36px; border-radius: 22px; background: rgba(15,15,18,0.72); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.20); box-shadow: 0 0 48px rgba(197,160,89,0.07), 0 24px 60px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .vy-act-loading { display: flex; justify-content: center; padding: 28px 0; color: #9ca3af; }
        .vy-act-spin { animation: vy-act-spin 0.8s linear infinite; }
        @keyframes vy-act-spin { to { transform: rotate(360deg); } }
        .vy-eyebrow { font-size: 11px; letter-spacing: 2px; color: #c5a059; font-weight: 600; margin: 0 0 8px; }
        .vy-title { color: #fff; font-size: 26px; font-weight: 600; margin: 0 0 8px; letter-spacing: -0.5px; }
        .vy-subtitle { color: #9ca3af; font-size: 14px; line-height: 1.6; margin: 0 0 24px; }
        .vy-act-company { display: inline-flex; align-items: center; gap: 6px; color: #c5a059; font-weight: 500; }
        .vy-row { display: flex; gap: 12px; }
        .vy-input { width: 100%; height: 48px; margin-bottom: 12px; padding: 0 14px; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); color: #fff; font-size: 14px; font-family: inherit; outline: none; transition: border-color 0.2s, box-shadow 0.2s, background 0.2s; }
        .vy-input::placeholder { color: #4b5563; }
        .vy-input:focus { border-color: rgba(197,160,89,0.6); background: rgba(197,160,89,0.04); box-shadow: 0 0 0 3px rgba(197,160,89,0.12); }
        .vy-input-ro { color: #9ca3af; cursor: default; }
        .vy-error { margin-bottom: 12px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-submit { width: 100%; height: 50px; margin-top: 6px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:active:not(:disabled) { transform: scale(0.985); }
        .vy-submit:disabled { opacity: 0.7; cursor: default; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-act-spin 0.7s linear infinite; }
      `}</style>
    </AuthBackground>
  );
}
