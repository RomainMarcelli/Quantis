// File: components/auth/ActivateView.tsx
// Role: page d'ACTIVATION d'un compte entreprise (company_owner) depuis le lien
// email d'invitation (refonte onboarding, décision : page /activate dédiée).
// Parcours : lookup du token (GET /api/invite/[token]) → si valide, l'invité
// crée son mot de passe → register(email DU TOKEN + mdp) → POST /api/invite/accept
// → routeur unique (cockpit de SA company). L'email est figé par l'invitation
// (jamais saisi), ce qui garantit la vérif D4 (email signup == invite.email).
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Building2, Loader2 } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { resolvePostAuthDestination } from "@/lib/auth/postAuthRouter";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import { ROUTES } from "@/lib/config/routes";

type LookupState =
  | { status: "loading" }
  | { status: "valid"; companyName: string; email: string }
  | { status: "expired" | "used" | "not_found"; companyName?: string }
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
          setLookup({ status: payload.status, companyName: payload.companyName });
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
      // 1) Création du compte Firebase (email FIGÉ par l'invitation).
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
      // 2) Acceptation de l'invitation (rattachement à la Company, type figé).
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
      // 3) Routeur unique → cockpit de SA company.
      router.replace(
        resolvePostAuthDestination({
          authed: true,
          accountType: ACCOUNT_TYPES.COMPANY_OWNER,
          onboardingComplete: true,
        }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Activation impossible.";
      // Email déjà utilisé = un compte existe déjà pour cet invité.
      setError(
        /email-already-in-use|already exists/i.test(msg)
          ? "Un compte existe déjà pour cet email. Connectez-vous."
          : msg,
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (lookup.status === "loading") {
    return (
      <div className="grid min-h-[40vh] place-items-center">
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: "var(--app-text-tertiary)" }} />
      </div>
    );
  }

  if (lookup.status !== "valid") {
    const message =
      lookup.status === "expired"
        ? "Cette invitation a expiré. Demandez-en une nouvelle à votre cabinet."
        : lookup.status === "used"
          ? "Cette invitation a déjà été utilisée."
          : lookup.status === "not_found"
            ? "Invitation introuvable."
            : lookup.status === "error"
              ? lookup.message
              : "Invitation invalide.";
    return (
      <div className="mx-auto w-full max-w-md text-center">
        <p style={{ color: "#9CA3AF", fontSize: 14 }}>{message}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <div className="mb-6 flex items-center gap-2" style={{ color: "#C5A059" }}>
        <Building2 className="h-5 w-5" />
        <span style={{ fontSize: 13 }}>{lookup.companyName}</span>
      </div>
      <h1 className="text-white" style={{ fontSize: 26, fontWeight: 700, marginBottom: 6 }}>
        Activez votre accès
      </h1>
      <p style={{ color: "#9CA3AF", fontSize: 14, marginBottom: 20 }}>
        Créez votre mot de passe pour accéder au cockpit de {lookup.companyName}.
      </p>

      <form onSubmit={handleActivate} noValidate>
        <input type="email" value={lookup.email} readOnly aria-label="Email"
          className="mb-3 h-11 w-full rounded-lg px-3 text-sm"
          style={{ border: "1px solid var(--app-border)", color: "#9CA3AF", backgroundColor: "rgba(255,255,255,0.03)" }} />
        <div className="mb-3 flex gap-3">
          <input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Prénom"
            className="h-11 w-full rounded-lg px-3 text-sm text-white"
            style={{ border: "1px solid var(--app-border)", backgroundColor: "transparent" }} />
          <input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Nom"
            className="h-11 w-full rounded-lg px-3 text-sm text-white"
            style={{ border: "1px solid var(--app-border)", backgroundColor: "transparent" }} />
        </div>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder="Mot de passe (8 caractères min.)" autoComplete="new-password"
          className="mb-3 h-11 w-full rounded-lg px-3 text-sm text-white"
          style={{ border: "1px solid var(--app-border)", backgroundColor: "transparent" }} />
        <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
          placeholder="Confirmez le mot de passe" autoComplete="new-password"
          className="mb-4 h-11 w-full rounded-lg px-3 text-sm text-white"
          style={{ border: "1px solid var(--app-border)", backgroundColor: "transparent" }} />

        {error ? (
          <p className="mb-3" style={{ color: "#F87171", fontSize: 13 }}>{error}</p>
        ) : null}

        <button type="submit" disabled={submitting || !password || !confirm}
          className="flex h-11 w-full items-center justify-center rounded-lg text-sm font-medium disabled:opacity-50"
          style={{ backgroundColor: "#C5A059", color: "#0b0b0d" }}>
          {submitting ? "Activation…" : "Activer mon compte"}
        </button>
      </form>
    </div>
  );
}
