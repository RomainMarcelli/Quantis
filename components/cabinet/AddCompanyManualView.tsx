// File: components/cabinet/AddCompanyManualView.tsx
// Role: form d'ajout manuel d'une entreprise au cabinet.
//
// Champs : nom (obligatoire), SIREN (optionnel — auto-complétion désactivée
// pour l'instant, à câbler quand une route /api/pappers/company sera créée),
// fichier comptable optionnel (FEC ou Excel/PDF selon `?source=`).
//
// Comportement :
//   - POST /api/companies/create (à créer côté serveur) avec firmId + nom.
//     En attendant la route, on appelle une route stub /api/cabinet/companies/create.
//   - Si fichier présent, l'upload est délégué au pipeline existant
//     /api/analyses (parse → mappedData → kpis → score Vyzor).
//
// Réservé aux firm_member (garde via useAccountType + redirect).
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Upload } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { useAccountType } from "@/hooks/useAccountType";
import { useActiveCompany } from "@/lib/stores/activeCompanyStore";
import { ROUTES } from "@/lib/config/routes";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import { getDataSourceByProvider } from "@/lib/config/data-sources";
import { saveAnalysisDraft } from "@/services/analysisStore";
import { createUserFolder } from "@/services/folderStore";
import { writeActiveAccountingSource } from "@/services/dataSourcesStore";
import { isValidSiren, lookupSiren } from "@/lib/onboarding/sirenLookup";
import { SECTOR_OPTIONS } from "@/lib/onboarding/options";
import type { CompanySizeCategory, FinanceLevel } from "@/services/companies/types";
import type { AnalysisDraft } from "@/types/analysis";

const SIZE_OPTIONS: { value: CompanySizeCategory; label: string }[] = [
  { value: "<10", label: "Moins de 10 salariés" },
  { value: "10-49", label: "10 à 49 salariés" },
  { value: "50-249", label: "50 à 249 salariés" },
  { value: "250+", label: "250 salariés et plus" },
];
const FINANCE_OPTIONS: { value: FinanceLevel; label: string }[] = [
  { value: "debutant", label: "Débutant" },
  { value: "intermediaire", label: "Intermédiaire" },
  { value: "expert", label: "Expert" },
];

// Couleurs explicites des <option> natives : sur Windows/Chrome, le menu
// déroulant retombe sur un fond blanc OS → texte clair invisible. On force un
// fond sombre + texte clair de la DA (doublé par la règle globale `option`
// dans globals.css, mais explicite ici pour garantir le rendu cross-browser).
const OPTION_STYLE: React.CSSProperties = {
  backgroundColor: "var(--app-card-bg)",
  color: "var(--app-text-primary)",
};

export function AddCompanyManualView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sourceProvider = searchParams.get("source") || "fec";
  const source = getDataSourceByProvider(sourceProvider);

  const { accountType, firmId, loading: accountLoading } = useAccountType();
  const { setActiveCompanyId } = useActiveCompany();

  const [companyName, setCompanyName] = useState("");
  const [siren, setSiren] = useState("");
  const [sector, setSector] = useState("");
  const [sizeCategory, setSizeCategory] = useState<CompanySizeCategory | "">("");
  const [financeLevel, setFinanceLevel] = useState<FinanceLevel | "">("");
  const [sirenLoading, setSirenLoading] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-complétion via l'API gouv quand le SIREN est valide (9 chiffres),
  // debouncée. Remplit Nom + NAF + Taille ; tout reste éditable ensuite.
  useEffect(() => {
    if (!isValidSiren(siren)) return;
    let cancelled = false;
    setSirenLoading(true);
    const timer = setTimeout(async () => {
      const res = await lookupSiren(siren);
      if (cancelled) return;
      setSirenLoading(false);
      if (!res) return;
      // Auto-remplissage : on écrase les champs (le cabinet a saisi un SIREN
      // justement pour récupérer ces infos). Ils restent éditables ensuite.
      if (res.name) setCompanyName(res.name);
      if (res.sizeCategory) setSizeCategory(res.sizeCategory);
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      setSirenLoading(false);
    };
  }, [siren]);

  if (!accountLoading && accountType !== ACCOUNT_TYPES.FIRM_MEMBER) {
    router.replace(ROUTES.SYNTHESE);
    return null;
  }

  // Le champ accept liste tous les formats supportés par le pipeline,
  // quel que soit le provider choisi en amont. Le `source` côté Firestore
  // garde la classification (fec / static_file / manual), mais le user
  // peut joindre n'importe quel fichier de la liste — utile quand il
  // s'est trompé de carte dans /cabinet/entreprises/ajouter.
  const fileAccept = ".txt,.csv,.tsv,.xlsx,.xls,.pdf";
  const isFec = sourceProvider === "fec";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = companyName.trim();
    if (!trimmedName) {
      setError("Le nom de l'entreprise est obligatoire.");
      return;
    }
    if (!financeLevel) {
      setError("Indiquez le niveau de connaissances en finance du dirigeant.");
      return;
    }
    if (!firmId) {
      setError("Aucun cabinet rattaché à votre compte.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");

      // Création de la Company côté serveur.
      const createRes = await fetch("/api/cabinet/companies/create", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          siren: siren.replace(/\D/g, "").slice(0, 9) || null,
          sector: sector || null,
          sizeCategory: sizeCategory || null,
          financeLevel,
          provider: sourceProvider,
        }),
      });
      const createPayload = (await createRes.json().catch(() => ({}))) as {
        companyId?: string;
        error?: string;
      };
      if (!createRes.ok || !createPayload.companyId) {
        throw new Error(createPayload.error || "Création de l'entreprise échouée.");
      }

      // Fix B2 — la nouvelle entreprise devient l'entreprise ACTIVE. Sans ça,
      // /documents (et le cockpit) resteraient pointés sur l'ancien
      // activeCompanyId → la nouvelle entreprise paraîtrait vide. Garantit aussi
      // que l'upload ci-dessous est scopé sur le bon companyId.
      setActiveCompanyId(createPayload.companyId);

      // Upload optionnel — pipeline existant /api/analyses parse le fichier
      // et renvoie un AnalysisDraft. On l'enrichit avec le companyId de la
      // nouvelle entreprise puis on persiste via saveAnalysisDraft (client
      // Firestore) — sans cette étape, le draft était jeté et l'entreprise
      // restait vide côté portefeuille/cockpit.
      if (file) {
        const user = firebaseAuthGateway.getCurrentUser();
        if (user) {
          try {
            // 1) Crée le dossier user/folders pour que l'analyse apparaisse
            //    dans /documents (la vue groupe les analyses par folderName
            //    et n'affiche que les dossiers présents dans la collection
            //    `folders`).
            await createUserFolder(user.uid, trimmedName, createPayload.companyId);

            // 2) Pipeline /api/analyses → AnalysisDraft.
            const formData = new FormData();
            formData.append("folderName", trimmedName);
            formData.append("companyId", createPayload.companyId);
            formData.append("source", "upload");
            formData.append("files", file);
            // D1 : /api/analyses exige l'auth serveur (userId dérivé du token).
            const res = await fetch("/api/analyses", {
              method: "POST",
              headers: { Authorization: `Bearer ${idToken}` },
              body: formData,
            });
            const payload = (await res.json().catch(() => ({}))) as {
              analysisDraft?: AnalysisDraft;
              error?: string;
              detail?: string;
            };
            if (!res.ok || !payload.analysisDraft) {
              throw new Error(payload.detail || payload.error || "Le pipeline d'upload a échoué.");
            }
            // 3) Injecte le companyId AVANT la persistance pour que le
            //    portefeuille + le cockpit retrouvent l'analyse via la query
            //    par companyId.
            const draftWithCompany: AnalysisDraft = {
              ...payload.analysisDraft,
              companyId: createPayload.companyId,
            };
            await saveAnalysisDraft(draftWithCompany);

            // Active la source "fec" pour ce dossier — l'upload Excel/PDF
            // passe par le même pipeline parser/folder que FEC, donc on
            // utilise cette source pour activer la tuile et alimenter les
            // KPIs scopés au dossier dans /synthese, /analysis, etc.
            await writeActiveAccountingSource(
              user.uid,
              "fec",
              trimmedName,
              createPayload.companyId
            );
          } catch (uploadErr) {
            throw new Error(
              `Entreprise créée, mais l'import du fichier a échoué : ${
                uploadErr instanceof Error ? uploadErr.message : "erreur inconnue"
              }`
            );
          }
        }
      }

      router.push(ROUTES.CABINET_PORTFOLIO);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl">
      <button
        type="button"
        onClick={() => router.push(ROUTES.CABINET_ADD_COMPANY)}
        className="mb-4 inline-flex items-center gap-1.5 text-xs"
        style={{ color: "var(--app-text-tertiary)" }}
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Retour
      </button>

      <div
        className="rounded-2xl p-7"
        style={{
          backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
          border: "1px solid var(--app-border)",
          backdropFilter: "blur(24px)",
        }}
      >
        <h1
          className="text-xl font-semibold md:text-2xl"
          style={{ color: "var(--app-text-primary)" }}
        >
          Ajouter une entreprise
        </h1>
        <p
          className="mt-1 text-sm"
          style={{ color: "var(--app-text-secondary)" }}
        >
          Source&nbsp;: {source?.name ?? sourceProvider}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <Field
            id="siren"
            label="SIREN (optionnel)"
            hint="9 chiffres → auto-complétion (nom, NAF, taille) via l'API entreprises."
          >
            <div className="relative">
              <input
                id="siren"
                type="text"
                value={siren}
                onChange={(e) => setSiren(e.target.value.replace(/\D/g, "").slice(0, 9))}
                placeholder="123 456 789"
                inputMode="numeric"
                maxLength={9}
                className="w-full rounded-lg px-3 py-2.5 pr-9 font-mono text-sm outline-none"
                style={{
                  border: "1px solid var(--app-border-strong)",
                  backgroundColor: "var(--app-surface-soft)",
                  color: "var(--app-text-primary)",
                  minHeight: 44,
                }}
              />
              {sirenLoading ? (
                <Loader2
                  className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin"
                  style={{ color: "var(--app-brand-gold-deep)" }}
                />
              ) : null}
            </div>
          </Field>

          <Field id="companyName" label="Nom de l'entreprise *">
            <input
              id="companyName"
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="SARL Martin & Fils"
              maxLength={200}
              className="w-full rounded-lg px-3 py-2.5 text-sm outline-none"
              style={{
                border: "1px solid var(--app-border-strong)",
                backgroundColor: "var(--app-surface-soft)",
                color: "var(--app-text-primary)",
                minHeight: 44,
              }}
            />
          </Field>

          <Field id="sector" label="Secteur d'activité (optionnel)">
            <select
              id="sector"
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className="w-full rounded-lg px-3 py-2.5 text-sm outline-none"
              style={{
                border: "1px solid var(--app-border-strong)",
                backgroundColor: "var(--app-surface-soft)",
                color: "var(--app-text-primary)",
                minHeight: 44,
              }}
            >
              <option value="" style={OPTION_STYLE}>—</option>
              {SECTOR_OPTIONS.map((s) => (
                <option key={s} value={s} style={OPTION_STYLE}>{s}</option>
              ))}
            </select>
          </Field>

          <Field id="sizeCategory" label="Taille (optionnel)">
            <select
              id="sizeCategory"
              value={sizeCategory}
              onChange={(e) => setSizeCategory(e.target.value as CompanySizeCategory | "")}
              className="w-full rounded-lg px-3 py-2.5 text-sm outline-none"
              style={{
                border: "1px solid var(--app-border-strong)",
                backgroundColor: "var(--app-surface-soft)",
                color: "var(--app-text-primary)",
                minHeight: 44,
              }}
            >
              <option value="" style={OPTION_STYLE}>—</option>
              {SIZE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value} style={OPTION_STYLE}>{o.label}</option>
              ))}
            </select>
          </Field>

          <Field id="financeLevel" label="Niveau en finance du dirigeant *" hint="Pilote la vulgarisation des analyses.">
            <select
              id="financeLevel"
              value={financeLevel}
              onChange={(e) => setFinanceLevel(e.target.value as FinanceLevel | "")}
              className="w-full rounded-lg px-3 py-2.5 text-sm outline-none"
              style={{
                border: "1px solid var(--app-border-strong)",
                backgroundColor: "var(--app-surface-soft)",
                color: "var(--app-text-primary)",
                minHeight: 44,
              }}
            >
              <option value="" style={OPTION_STYLE}>Sélectionnez…</option>
              {FINANCE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value} style={OPTION_STYLE}>{o.label}</option>
              ))}
            </select>
          </Field>

          <Field
            id="file"
            label={
              isFec
                ? "Fichier comptable (FEC .txt/.csv ou Excel/PDF)"
                : "Fichier comptable (Excel .xlsx, PDF ou FEC .txt/.csv)"
            }
            hint="Optionnel — l'entreprise peut être créée vide, l'analyse peut venir plus tard. Tous les formats supportés sont acceptés ici."
          >
            <label
              className="flex h-28 cursor-pointer items-center justify-center rounded-lg text-center"
              style={{
                border: "2px dashed var(--app-border-strong)",
                backgroundColor: "var(--app-surface-soft)",
              }}
            >
              <input
                id="file"
                type="file"
                accept={fileAccept}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              {file ? (
                <div>
                  <p className="text-sm font-medium" style={{ color: "var(--app-brand-gold-deep)" }}>
                    {file.name}
                  </p>
                  <p className="mt-1 text-[11px]" style={{ color: "var(--app-text-tertiary)" }}>
                    {(file.size / 1024).toFixed(0)} Ko
                  </p>
                </div>
              ) : (
                <div>
                  <Upload
                    className="mx-auto mb-1 h-4 w-4"
                    style={{ color: "var(--app-text-tertiary)" }}
                  />
                  <p className="text-xs" style={{ color: "var(--app-text-secondary)" }}>
                    Cliquez pour sélectionner un fichier
                  </p>
                </div>
              )}
            </label>
          </Field>

          {error ? (
            <p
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
              minHeight: 44,
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {busy ? "Création…" : "Ajouter l'entreprise"}
          </button>
        </form>
      </div>
    </div>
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
