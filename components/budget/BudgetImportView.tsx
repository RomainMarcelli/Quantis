// File: components/budget/BudgetImportView.tsx
// Role: page d'import du budget prévisionnel — file picker Excel + sélection
// d'année + parsing côté client (réutilise `parseBudgetExcel`) + persistance
// Firestore scopée (companyId, fiscalYear) via `saveBudget`.
//
// DA Vyzor : tokens --app-*, lucide-react only, touch >= 44px, responsive,
// prefers-reduced-motion. Pas de hex.
"use client";

import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileCheck2,
  Replace,
  Trash2,
  Upload,
  Wallet,
  X,
} from "lucide-react";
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
import { getUserProfile } from "@/services/userProfileStore";
import { BudgetImportConfirmModal } from "@/components/budget/BudgetImportConfirmModal";
import type { BudgetRecord } from "@/types/budget";

type Status =
  | { kind: "idle" }
  | { kind: "parsing"; fileName: string }
  | { kind: "saving"; fileName: string }
  | { kind: "saved"; budget: BudgetRecord }
  | { kind: "error"; message: string };

export function BudgetImportView() {
  const companyId = useEffectiveCompanyId();

  const currentYear = new Date().getFullYear();
  const [fiscalYear, setFiscalYear] = useState<number>(currentYear);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [existing, setExisting] = useState<BudgetRecord | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [existingDocNames, setExistingDocNames] = useState<string[]>([]);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  // UI uniquement : feedback drag-and-drop + ref vers l'input caché (réutilisé
  // par la zone de drop ET le bouton "Remplacer"). Aucune incidence sur la
  // logique d'import.
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Prénom pour le bloc "Compte" de la sidebar — sans cette prop, AppSidebar
  // ne rend pas le bloc (d'où son absence sur /budget/import auparavant).
  // Le nom d'entité réel est résolu par la sidebar ; ceci n'est que le fallback
  // + le déclencheur d'affichage. Effet indépendant de la logique d'import.
  const [greetingName, setGreetingName] = useState("Utilisateur");
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      try {
        const profile = await getUserProfile(userId);
        if (!cancelled) setGreetingName(profile?.firstName?.trim() || "Utilisateur");
      } catch {
        /* best-effort — le fallback "Utilisateur" suffit à afficher le bloc */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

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

  // Drag-and-drop : pur wiring UI vers `handleFilePicked` (même chemin que le
  // clic sur la zone). Ne touche pas au parsing / à la persistance.
  const openFilePicker = useCallback(() => fileInputRef.current?.click(), []);
  const onDropZoneDragOver = useCallback((e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);
  const onDropZoneDragLeave = useCallback((e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);
  const onDropZoneDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      setIsDragging(false);
      const f = e.dataTransfer.files?.[0];
      if (f) handleFilePicked(f);
    },
    [handleFilePicked],
  );

  const isBusy = status.kind === "parsing" || status.kind === "saving";

  return (
    <section className="w-full space-y-4">
      <AppHeader variant="data" companyName="Budget prévisionnel" subtitle="Import & comparaison Réel vs Prévu" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
        <AppSidebar activeRoute="budget" accountFirstName={greetingName} />

        {/* Hero pleine largeur : une grande carte immersive qui occupe la
            hauteur disponible. En-tête intégré en haut, sélecteur d'année en
            coin, zone de drop géante au centre. Plus de bouton "Retour" (la
            sidebar suffit pour la navigation). */}
        <section className="fade-up flex w-full flex-col gap-4 lg:min-h-[480px]">
          {/* Input fichier caché — partagé par la zone de drop et "Remplacer" */}
          <input
            ref={fileInputRef}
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

          <div
            onDragOver={onDropZoneDragOver}
            onDragLeave={onDropZoneDragLeave}
            onDrop={onDropZoneDrop}
            className="relative flex flex-1 flex-col overflow-hidden rounded-3xl px-5 py-6 sm:px-8 sm:py-8"
            style={{
              backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
              border: "1px solid var(--app-border)",
              backdropFilter: "blur(24px)",
            }}
          >
            {/* Halo décoratif or en haut — pur visuel. */}
            <div
              aria-hidden
              className="pointer-events-none absolute -top-24 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full blur-3xl"
              style={{ backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)" }}
            />

            {/* Barre du haut : en-tête (gauche) + sélecteur d'année (droite) */}
            <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="relative flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl"
                  style={{
                    backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                    border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 35%)",
                    color: "var(--app-brand-gold-deep)",
                  }}
                >
                  <Wallet className="h-5 w-5" />
                </span>
                <div>
                  <h1 className="text-lg font-semibold sm:text-xl" style={{ color: "var(--app-text-primary)" }}>
                    Importer un budget prévisionnel
                  </h1>
                  <p className="mt-0.5 text-sm" style={{ color: "var(--app-text-secondary)" }}>
                    Comparez ensuite le réalisé au prévu sur la Synthèse et les états financiers.
                  </p>
                </div>
              </div>

              <div className="flex flex-shrink-0 items-center gap-2">
                <label
                  htmlFor="budget-fiscal-year"
                  className="flex items-center gap-1.5 text-xs font-medium"
                  style={{ color: "var(--app-text-secondary)" }}
                >
                  <Calendar className="h-3.5 w-3.5" style={{ color: "var(--app-text-tertiary)" }} />
                  Année
                </label>
                <select
                  id="budget-fiscal-year"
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
              </div>
            </div>

            {/* Bannière "budget existant" — discrète, warning */}
            {!loadingExisting && existing ? (
              <div
                className="relative z-10 mt-4 flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] leading-relaxed"
                style={{
                  color: "var(--app-warning)",
                  backgroundColor: "color-mix(in srgb, var(--app-warning) 8%, transparent)",
                  border: "1px solid color-mix(in srgb, var(--app-warning) 35%, transparent)",
                }}
              >
                <AlertTriangle className="mt-px h-3.5 w-3.5 flex-shrink-0" />
                <span>Un budget existe déjà pour {fiscalYear} — un nouvel import remplacera l'existant.</span>
              </div>
            ) : null}

            {/* Centre immersif (flex-1) : loader / fichier importé / zone de drop */}
            <div className="relative z-10 mt-5 flex flex-1 items-stretch justify-center">
              {isBusy ? (
                <div className="flex w-full items-center justify-center rounded-2xl border border-dashed py-16"
                  style={{ borderColor: "rgb(var(--app-brand-gold-deep-rgb) / 30%)" }}
                >
                  <VyzorLoader
                    variant="inline"
                    message={status.kind === "parsing" ? `Analyse de ${status.fileName}…` : "Sauvegarde du budget…"}
                  />
                </div>
              ) : existing ? (
                <div
                  className="flex w-full flex-col items-center justify-center gap-4 rounded-2xl px-6 py-12 text-center"
                  style={{ backgroundColor: "var(--app-surface-soft)", border: "1px solid var(--app-border)" }}
                >
                  <span
                    aria-hidden
                    className="budget-check-pop flex h-16 w-16 items-center justify-center rounded-2xl"
                    style={{
                      backgroundColor: "color-mix(in srgb, var(--app-success) 14%, transparent)",
                      border: "1px solid color-mix(in srgb, var(--app-success) 40%, transparent)",
                      color: "var(--app-success)",
                    }}
                  >
                    <FileCheck2 className="h-8 w-8" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold" style={{ color: "var(--app-text-primary)" }}>
                      {existing.sourceFileName}
                    </p>
                    <p className="mt-1 text-xs" style={{ color: "var(--app-text-tertiary)" }}>
                      Importé le {new Date(existing.uploadedAt).toLocaleDateString("fr-FR")} · exercice {existing.fiscalYear}
                    </p>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={openFilePicker}
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 text-xs font-medium transition-colors"
                      style={{
                        color: "var(--app-brand-gold-deep)",
                        backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                        border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                        minHeight: 44,
                      }}
                    >
                      <Replace className="h-3.5 w-3.5" />
                      Remplacer
                    </button>
                    <button
                      type="button"
                      onClick={handleDelete}
                      aria-label="Supprimer le budget importé"
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 text-xs transition-colors"
                      style={{
                        color: "var(--app-danger)",
                        backgroundColor: "color-mix(in srgb, var(--app-danger) 8%, transparent)",
                        border: "1px solid color-mix(in srgb, var(--app-danger) 35%, transparent)",
                        minHeight: 44,
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Supprimer
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={openFilePicker}
                  disabled={isBusy}
                  className={`group relative flex w-full flex-1 flex-col items-center justify-center gap-5 overflow-hidden rounded-2xl border-2 border-dashed px-4 py-12 text-center transition-colors duration-200 motion-reduce:transition-none disabled:opacity-60 ${
                    isDragging ? "drop-target-ring budget-sheen" : ""
                  }`}
                  style={{
                    minHeight: 320,
                    borderColor: isDragging
                      ? "var(--app-brand-gold-deep)"
                      : "rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                    backgroundColor: isDragging
                      ? "rgb(var(--app-brand-gold-deep-rgb) / 10%)"
                      : "var(--app-surface-soft)",
                  }}
                >
                  {/* Icône d'upload flottante + halo pulsé + points dorés au drag */}
                  <span className="relative flex h-24 w-24 items-center justify-center">
                    {/* Halo pulsé */}
                    <span
                      aria-hidden
                      className="budget-glow absolute inset-0 rounded-full"
                      style={{ backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 14%)" }}
                    />
                    {/* Points dorés montants — uniquement pendant le drag */}
                    {isDragging ? (
                      <span aria-hidden className="pointer-events-none absolute inset-0">
                        {[12, 30, 50, 70, 88].map((left, i) => (
                          <span
                            key={left}
                            className="budget-drag-dot absolute bottom-2 h-1.5 w-1.5 rounded-full"
                            style={{
                              left: `${left}%`,
                              backgroundColor: "var(--app-brand-gold-deep)",
                              animationDelay: `${i * 160}ms`,
                            }}
                          />
                        ))}
                      </span>
                    ) : null}
                    <span
                      aria-hidden
                      className="budget-float relative flex h-16 w-16 items-center justify-center rounded-2xl"
                      style={{
                        backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 14%)",
                        border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 45%)",
                        color: "var(--app-brand-gold-deep)",
                      }}
                    >
                      <Upload className="h-7 w-7" />
                    </span>
                  </span>

                  <div>
                    <p className="text-base font-semibold sm:text-lg" style={{ color: "var(--app-text-primary)" }}>
                      {isDragging ? "Déposez votre fichier" : "Glissez votre fichier Excel ici"}
                    </p>
                    <p className="mt-1 text-sm" style={{ color: "var(--app-text-secondary)" }}>
                      ou cliquez n'importe où pour parcourir
                    </p>
                  </div>
                  <span
                    className="rounded-full px-3 py-1 text-[11px] font-medium"
                    style={{
                      color: "var(--app-text-tertiary)",
                      backgroundColor: "var(--app-surface-medium)",
                      border: "1px solid var(--app-border)",
                    }}
                  >
                    Formats acceptés : .xlsx, .xls
                  </span>
                </button>
              )}
            </div>

            {/* Statut transitoire saved / error (le busy est au centre) */}
            {status.kind === "saved" || status.kind === "error" ? (
              <div className="relative z-10 mt-4 flex justify-center">
                {status.kind === "saved" ? (
                  <p
                    className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
                    style={{
                      color: "var(--app-success)",
                      backgroundColor: "color-mix(in srgb, var(--app-success) 8%, transparent)",
                      border: "1px solid color-mix(in srgb, var(--app-success) 35%, transparent)",
                    }}
                  >
                    <CheckCircle2 className="budget-check-pop h-3.5 w-3.5" />
                    Budget importé pour {status.budget.fiscalYear} — postes captés depuis « {status.budget.sourceFileName} ».
                  </p>
                ) : (
                  <p
                    className="inline-flex items-start gap-2 rounded-lg px-3 py-2 text-xs"
                    style={{
                      color: "var(--app-danger)",
                      backgroundColor: "color-mix(in srgb, var(--app-danger) 8%, transparent)",
                      border: "1px solid color-mix(in srgb, var(--app-danger) 35%, transparent)",
                    }}
                  >
                    <X className="mt-px h-3.5 w-3.5 flex-shrink-0" />
                    {status.message}
                  </p>
                )}
              </div>
            ) : null}
          </div>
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
