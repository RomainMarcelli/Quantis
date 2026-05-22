// File: components/onboarding/CompanyOnboardingView.tsx
// Role: première étape d'onboarding pour un dirigeant (company_owner) sans
// Company en base. L'user saisit le nom (obligatoire) et le SIREN
// (optionnel), choisit comment apporter ses données (import fichier ou
// saisie manuelle), puis on crée la Company via POST /api/companies/create.
//
// Routage post-création :
//   - "import"  → /upload         (pipeline FEC/Excel/PDF)
//   - "manual"  → /upload/manual  (saisie tabulaire)
//
// Le composant assume que l'AuthGate parent garantit déjà un user
// authentifié — il appelle `firebaseAuthGateway.getIdToken()` directement.
"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, FileUp, Loader2, PencilLine } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";

type ImportChoice = "import" | "manual";

type CreateResponse = {
  companyId?: string;
  alreadyExisted?: boolean;
  error?: string;
};

export function CompanyOnboardingView() {
  const router = useRouter();
  const [companyName, setCompanyName] = useState("");
  const [siren, setSiren] = useState("");
  const [choice, setChoice] = useState<ImportChoice>("import");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = companyName.trim();
    if (!trimmedName) {
      setError("Le nom de votre entreprise est obligatoire.");
      return;
    }
    if (siren && siren.length !== 9) {
      setError("Le SIREN doit comporter 9 chiffres.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée. Reconnectez-vous.");

      const res = await fetch("/api/companies/create", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: trimmedName,
          siren: siren || undefined,
          source: "manual",
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as CreateResponse;
      if (!res.ok || !payload.companyId) {
        throw new Error(payload.error || "Création de l'entreprise échouée.");
      }

      const target = choice === "import" ? "/upload" : "/upload/manual";
      router.push(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl">
      <header className="mb-6 text-center">
        <h1
          className="text-2xl font-semibold md:text-3xl"
          style={{ color: "var(--app-text-primary)" }}
        >
          Bienvenue sur Vyzor — créons votre espace
        </h1>
        <p
          className="mt-2 text-sm"
          style={{ color: "var(--app-text-secondary)" }}
        >
          Renseignez votre entreprise pour démarrer. Vous pourrez importer vos
          données comptables juste après.
        </p>
      </header>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl p-7"
        style={{
          backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
          border: "1px solid var(--app-border)",
          backdropFilter: "blur(24px)",
        }}
      >
        <div className="space-y-5">
          <Field id="companyName" label="Nom de votre entreprise *">
            <input
              id="companyName"
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="SARL Martin & Fils"
              maxLength={120}
              className="w-full rounded-lg px-3 py-2 text-sm outline-none"
              style={{
                border: "1px solid var(--app-border-strong)",
                backgroundColor: "var(--app-surface-soft)",
                color: "var(--app-text-primary)",
              }}
            />
          </Field>

          <Field
            id="siren"
            label="SIREN (optionnel)"
            hint="9 chiffres. Vous pourrez l'ajouter plus tard."
          >
            <input
              id="siren"
              type="text"
              value={siren}
              onChange={(e) => setSiren(e.target.value.replace(/\D/g, "").slice(0, 9))}
              placeholder="123 456 789"
              inputMode="numeric"
              maxLength={9}
              className="w-full rounded-lg px-3 py-2 font-mono text-sm outline-none"
              style={{
                border: "1px solid var(--app-border-strong)",
                backgroundColor: "var(--app-surface-soft)",
                color: "var(--app-text-primary)",
              }}
            />
          </Field>

          <fieldset>
            <legend
              className="mb-2 block text-xs font-medium"
              style={{ color: "var(--app-text-secondary)" }}
            >
              Comment souhaitez-vous démarrer ?
            </legend>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <ChoiceCard
                active={choice === "import"}
                onClick={() => setChoice("import")}
                icon={<FileUp className="h-4 w-4" />}
                title="Importer un bilan"
                description="PDF, Excel ou FEC. Vyzor extrait vos KPIs."
                ariaLabel="Importer un bilan PDF Excel ou FEC"
              />
              <ChoiceCard
                active={choice === "manual"}
                onClick={() => setChoice("manual")}
                icon={<PencilLine className="h-4 w-4" />}
                title="Saisir manuellement"
                description="Renseignez les postes clés à la main."
                ariaLabel="Saisir manuellement les postes clés"
              />
            </div>
          </fieldset>

          {error ? (
            <p
              role="alert"
              className="rounded-lg p-3 text-xs"
              style={{
                backgroundColor: "rgb(var(--app-danger-rgb, 239 68 68) / 10%)",
                color: "var(--app-danger, #EF4444)",
                border: "1px solid rgb(var(--app-danger-rgb, 239 68 68) / 30%)",
              }}
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy || !companyName.trim()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-medium transition disabled:opacity-50"
            style={{
              border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
              color: "var(--app-brand-gold-deep)",
              backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {busy ? "Création…" : "Continuer"}
            {!busy ? <ArrowRight className="h-4 w-4" /> : null}
          </button>
        </div>
      </form>
    </div>
  );
}

function ChoiceCard({
  active,
  onClick,
  icon,
  title,
  description,
  ariaLabel,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  description: string;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={ariaLabel}
      className="flex flex-col items-start gap-1.5 rounded-lg p-3 text-left transition"
      style={{
        border: active
          ? "1px solid rgb(var(--app-brand-gold-deep-rgb) / 60%)"
          : "1px solid var(--app-border-strong)",
        backgroundColor: active
          ? "rgb(var(--app-brand-gold-deep-rgb) / 10%)"
          : "var(--app-surface-soft)",
      }}
    >
      <span
        className="inline-flex items-center gap-1.5 text-xs font-medium"
        style={{
          color: active
            ? "var(--app-brand-gold-deep)"
            : "var(--app-text-primary)",
        }}
      >
        {icon}
        {title}
      </span>
      <span
        className="text-[11px]"
        style={{ color: "var(--app-text-tertiary)" }}
      >
        {description}
      </span>
    </button>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-xs font-medium"
        style={{ color: "var(--app-text-secondary)" }}
      >
        {label}
      </label>
      {children}
      {hint ? (
        <p className="mt-1 text-[11px]" style={{ color: "var(--app-text-tertiary)" }}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
