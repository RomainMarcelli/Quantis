// File: components/budget/BudgetImportView.tsx
// Role: page d'import du budget prévisionnel — file picker Excel + sélection
// d'année + parsing côté client (réutilise `parseBudgetExcel`) + persistance
// Firestore scopée (companyId, fiscalYear) via `saveBudget`.
//
// DA Vyzor : tokens --app-*, lucide-react only, touch >= 44px, responsive,
// prefers-reduced-motion. Pas de hex.
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, FileSpreadsheet, Trash2, Upload, X } from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { AuthGate } from "@/components/auth/AuthGate";
import { VyzorLoader } from "@/components/ui/VyzorLoader";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useActiveCompanyName } from "@/hooks/useActiveCompanyName";
import { parseBudgetExcel } from "@/lib/budget/parseBudgetExcel";
import { needsBudgetImportConfirmation } from "@/lib/budget/budgetFileNameMatch";
import { deleteBudget, getBudget, saveBudget } from "@/services/budget/budgetStore";
import { firebaseAuthGateway } from "@/services/auth";
import { listUserAnalyses } from "@/services/analysisStore";
import { BudgetImportConfirmModal } from "@/components/budget/BudgetImportConfirmModal";
import type { BudgetRecord } from "@/types/budget";

type Status =
  | { kind: "idle" }
  | { kind: "parsing"; fileName: string }
  | { kind: "saving"; fileName: string }
  | { kind: "saved"; budget: BudgetRecord }
  | { kind: "error"; message: string };

export function BudgetImportView() {
  const router = useRouter();
  const companyId = useEffectiveCompanyId();

  const currentYear = new Date().getFullYear();
  const [fiscalYear, setFiscalYear] = useState<number>(currentYear);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [existing, setExisting] = useState<BudgetRecord | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [existingDocNames, setExistingDocNames] = useState<string[]>([]);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  // FIX_BUDGET_MESSAGE_ET_NOM (C2) — le nom de l'entreprise active est lu
  // depuis `companies/{companyId}.externalCompanyName || .name` (même source
  // que CompanySelector / CompanyInfoCard). `getUserProfile` retournait le
  // nom du PROFIL utilisateur (cabinet ou dirigeant), pas celui du dossier
  // sélectionné — d'où l'affichage "(sans nom)" en mode cabinet.
  const companyName = useActiveCompanyName(companyId);

  useEffect(() => {
    return firebaseAuthGateway.subscribe((u) => setUserId(u?.uid ?? null));
  }, []);

  // FIX_BUDGET_TOGGLE_DOCS_NAV_CONFIRM (C4) — pré-charge les noms des
  // documents déjà importés pour évaluer la correspondance du nom de
  // fichier importé.
  useEffect(() => {
    let cancelled = false;
    if (!userId || !companyId) {
      setExistingDocNames([]);
      return;
    }
    void (async () => {
      try {
        const analyses = await listUserAnalyses(userId, undefined, companyId);
        if (cancelled) return;
        const names: string[] = [];
        for (const a of analyses) {
          for (const f of a.sourceFiles ?? []) {
            if (f?.name) names.push(f.name);
          }
          for (const p of a.parsedData ?? []) {
            if (p?.fileName) names.push(p.fileName);
          }
          if (a.folderName) names.push(a.folderName);
        }
        setExistingDocNames(names);
      } catch {
        if (!cancelled) {
          setExistingDocNames([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, companyId]);

  // FIX_BUDGET_MESSAGE_ET_NOM (C1) — reset du statut d'import dès que
  // l'entreprise active OU l'année cible change. Sans ça, un message vert
  // "Budget importé pour 2026" persiste quand on change de dossier ou
  // d'année et fait croire à un import qui n'a pas eu lieu pour la
  // nouvelle combinaison.
  useEffect(() => {
    setStatus({ kind: "idle" });
    setPendingFile(null);
  }, [companyId, fiscalYear]);

  // Recharge le budget existant à chaque changement année OU companyId — c'est
  // ce qui permet à l'utilisateur de SAVOIR avant d'uploader qu'il existe déjà
  // un budget pour ce couple (et qu'un import va l'écraser).
  useEffect(() => {
    let cancelled = false;
    if (!companyId) {
      setExisting(null);
      return;
    }
    setLoadingExisting(true);
    void (async () => {
      try {
        const b = await getBudget(companyId, fiscalYear);
        if (!cancelled) setExisting(b);
      } catch {
        if (!cancelled) setExisting(null);
      } finally {
        if (!cancelled) setLoadingExisting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [companyId, fiscalYear]);

  const handleFile = useCallback(
    async (file: File) => {
      if (!companyId || !userId) {
        setStatus({
          kind: "error",
          message: "Aucune entreprise sélectionnée — vérifiez votre dossier actif.",
        });
        return;
      }
      setStatus({ kind: "parsing", fileName: file.name });
      try {
        const buffer = Buffer.from(await file.arrayBuffer());
        const parsed = parseBudgetExcel(buffer, file.name);
        if (!parsed.ok) {
          setStatus({
            kind: "error",
            message:
              parsed.error === "no-mapping"
                ? "Aucun poste 2033-SD reconnu — vérifiez que le fichier respecte le template (libellés CA, Achats, etc.)."
                : `Lecture du fichier impossible : ${parsed.error}`,
          });
          return;
        }
        setStatus({ kind: "saving", fileName: file.name });
        const saved = await saveBudget({
          companyId,
          fiscalYear,
          mappedData: parsed.mappedData,
          sourceFileName: parsed.sourceFileName,
          uploadedBy: userId,
          uploadedAt: new Date().toISOString(),
        });
        setStatus({ kind: "saved", budget: saved });
        setExisting(saved);
      } catch (err) {
        setStatus({
          kind: "error",
          message: err instanceof Error ? err.message : "Erreur inattendue lors de l'import.",
        });
      }
    },
    [companyId, fiscalYear, userId],
  );

  // Étape 1 : reçoit le fichier du picker, évalue la correspondance du nom
  // et soit déclenche l'import direct, soit ouvre la modale de confirmation.
  const handleFilePicked = useCallback(
    (file: File) => {
      const requiresConfirm = needsBudgetImportConfirmation({
        fileName: file.name,
        companyName,
        existingDocumentNames: existingDocNames,
      });
      if (requiresConfirm) {
        setPendingFile(file);
        return;
      }
      void handleFile(file);
    },
    [companyName, existingDocNames, handleFile],
  );

  const handleDelete = useCallback(async () => {
    if (!companyId) return;
    try {
      await deleteBudget(companyId, fiscalYear);
      setExisting(null);
      setStatus({ kind: "idle" });
    } catch (err) {
      setStatus({
        kind: "error",
        message: err instanceof Error ? err.message : "Suppression impossible.",
      });
    }
  }, [companyId, fiscalYear]);

  const years = useMemo(() => {
    const out: number[] = [];
    for (let y = currentYear - 2; y <= currentYear + 3; y += 1) out.push(y);
    return out;
  }, [currentYear]);

  return (
    <section className="w-full space-y-4">
      <AppHeader variant="data" companyName="Budget prévisionnel" subtitle="Import & comparaison Réel vs Prévu" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
        <AppSidebar activeRoute="budget" />
        <section className="space-y-5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => router.back()}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
              style={{
                color: "var(--app-text-secondary)",
                backgroundColor: "var(--app-surface-soft)",
                border: "1px solid var(--app-border)",
                minHeight: 44,
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Retour
            </button>
          </div>

          <article
            className="rounded-2xl px-4 py-5 sm:px-6"
            style={{
              backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
              border: "1px solid var(--app-border)",
              backdropFilter: "blur(24px)",
            }}
          >
            <header className="mb-4">
              <h1 className="text-base font-semibold" style={{ color: "var(--app-text-primary)" }}>
                Importer un budget prévisionnel
              </h1>
              <p className="mt-1 text-[11px] leading-relaxed" style={{ color: "var(--app-text-secondary)" }}>
                Une fois importé, vous pourrez comparer le réalisé au prévu sur la
                Synthèse et les états financiers — basculez « N-1 » / « Budget »
                via le toggle dans l'en-tête.
              </p>
            </header>

            {/* Template documenté */}
            <section
              className="mb-4 rounded-xl px-4 py-3"
              style={{ backgroundColor: "var(--app-surface-soft)", border: "1px solid var(--app-border)" }}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--app-text-tertiary)" }}>
                Template attendu
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--app-text-secondary)" }}>
                Une ligne par poste, deux colonnes : <strong>Libellé</strong> et <strong>Montant prévu</strong>.
                Libellés acceptés (extrait) :
              </p>
              <ul className="mt-2 grid grid-cols-1 gap-x-3 gap-y-0.5 text-[11px] font-mono sm:grid-cols-2" style={{ color: "var(--app-text-secondary)" }}>
                <li>· Chiffre d'affaires</li>
                <li>· Achats consommés</li>
                <li>· Charges de personnel</li>
                <li>· Dotations aux amortissements</li>
                <li>· Dotations aux provisions</li>
                <li>· Résultat d'exploitation</li>
                <li>· Résultat net</li>
                <li>· Total actif / Total passif</li>
                <li>· Capitaux propres</li>
                <li>· Total dettes</li>
              </ul>
            </section>

            {/* Année cible + état existant */}
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <label className="text-xs font-medium" style={{ color: "var(--app-text-secondary)" }}>
                Année d'application&nbsp;:
              </label>
              <select
                value={fiscalYear}
                onChange={(e) => setFiscalYear(parseInt(e.target.value, 10))}
                className="rounded-lg px-3 text-sm outline-none"
                style={{
                  border: "1px solid var(--app-border-strong)",
                  backgroundColor: "var(--app-surface-soft)",
                  color: "var(--app-text-primary)",
                  minHeight: 44,
                }}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              {loadingExisting ? (
                <span className="text-[11px]" style={{ color: "var(--app-text-tertiary)" }}>
                  Vérification…
                </span>
              ) : existing ? (
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px]"
                  style={{
                    color: "var(--app-warning)",
                    backgroundColor: "color-mix(in srgb, var(--app-warning) 8%, transparent)",
                    border: "1px solid color-mix(in srgb, var(--app-warning) 35%, transparent)",
                  }}
                >
                  Un budget existe déjà pour {fiscalYear} — un import l'écrasera.
                </span>
              ) : (
                <span className="text-[11px]" style={{ color: "var(--app-text-tertiary)" }}>
                  Aucun budget pour cette année.
                </span>
              )}
            </div>

            {/* File picker */}
            <label
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium motion-reduce:transition-none"
              style={{
                color: "var(--app-brand-gold-deep)",
                backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                minHeight: 44,
              }}
            >
              <Upload className="h-4 w-4" />
              Importer un fichier Excel (.xlsx)
              <input
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFilePicked(f);
                  // reset pour permettre de re-sélectionner le même fichier
                  e.target.value = "";
                }}
              />
            </label>

            {/* Status */}
            <div className="mt-4">
              {status.kind === "parsing" && <VyzorLoader variant="inline" message={`Analyse de ${status.fileName}…`} />}
              {status.kind === "saving" && <VyzorLoader variant="inline" message="Sauvegarde du budget…" />}
              {status.kind === "saved" && (
                <p
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
                  style={{
                    color: "var(--app-success)",
                    backgroundColor: "color-mix(in srgb, var(--app-success) 8%, transparent)",
                    border: "1px solid color-mix(in srgb, var(--app-success) 35%, transparent)",
                  }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Budget importé pour {status.budget.fiscalYear} — postes captés depuis « {status.budget.sourceFileName} ».
                </p>
              )}
              {status.kind === "error" && (
                <p
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
                  style={{
                    color: "var(--app-danger)",
                    backgroundColor: "color-mix(in srgb, var(--app-danger) 8%, transparent)",
                    border: "1px solid color-mix(in srgb, var(--app-danger) 35%, transparent)",
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                  {status.message}
                </p>
              )}
            </div>

            {/* Existing budget — actions */}
            {existing ? (
              <section
                className="mt-5 rounded-xl px-4 py-3"
                style={{ backgroundColor: "var(--app-surface-soft)", border: "1px solid var(--app-border)" }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="h-3.5 w-3.5" style={{ color: "var(--app-brand-gold-deep)" }} />
                    <span className="text-xs" style={{ color: "var(--app-text-primary)" }}>
                      {existing.sourceFileName}
                    </span>
                    <span className="text-[10px]" style={{ color: "var(--app-text-tertiary)" }}>
                      importé le {new Date(existing.uploadedAt).toLocaleDateString("fr-FR")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px]"
                    style={{
                      color: "var(--app-danger)",
                      backgroundColor: "color-mix(in srgb, var(--app-danger) 8%, transparent)",
                      border: "1px solid color-mix(in srgb, var(--app-danger) 35%, transparent)",
                      minHeight: 44,
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                    Supprimer
                  </button>
                </div>
              </section>
            ) : null}
          </article>
        </section>
      </div>

      <BudgetImportConfirmModal
        open={pendingFile !== null}
        fileName={pendingFile?.name ?? ""}
        companyName={companyName}
        fiscalYear={fiscalYear}
        onConfirm={() => {
          const f = pendingFile;
          setPendingFile(null);
          if (f) void handleFile(f);
        }}
        onCancel={() => setPendingFile(null)}
      />
    </section>
  );
}

export default function BudgetImportPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <BudgetImportView />
      </AuthGate>
    </main>
  );
}
