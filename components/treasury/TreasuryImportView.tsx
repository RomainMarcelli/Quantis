// File: components/treasury/TreasuryImportView.tsx
// Page d'import Excel pour la Trésorerie. Alternative à Bridge pour les
// entreprises sans Open Banking. Validation stricte (parser), confirmation
// si le nom du fichier ne correspond pas à l'entreprise (réutilise le
// helper budgetFileNameMatch), limite taille fichier.
"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  FileSpreadsheet,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { AuthGate } from "@/components/auth/AuthGate";
import { VyzorLoader } from "@/components/ui/VyzorLoader";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useActiveCompanyName } from "@/hooks/useActiveCompanyName";
import {
  parseTreasuryExcel,
  MAX_FILE_SIZE_BYTES,
} from "@/lib/treasury/parseTreasuryExcel";
import { needsBudgetImportConfirmation } from "@/lib/budget/budgetFileNameMatch";
import {
  deleteManualSummary,
  getManualSummary,
  saveManualSummary,
  type ManualTreasurySummary,
} from "@/services/treasury/manualSummaryStore";
import { buildBankingSummary } from "@/services/integrations/adapters/bridge";
import { firebaseAuthGateway } from "@/services/auth";
import { BudgetImportConfirmModal } from "@/components/budget/BudgetImportConfirmModal";

type Status =
  | { kind: "idle" }
  | { kind: "parsing"; fileName: string }
  | { kind: "saving"; fileName: string }
  | { kind: "saved"; record: ManualTreasurySummary; warnings: string[] }
  | { kind: "error"; message: string };

export function TreasuryImportView() {
  const router = useRouter();
  const companyId = useEffectiveCompanyId();
  const companyName = useActiveCompanyName(companyId);
  const [userId, setUserId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [existing, setExisting] = useState<ManualTreasurySummary | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  useEffect(() => {
    return firebaseAuthGateway.subscribe((u) => setUserId(u?.uid ?? null));
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!companyId) {
      setExisting(null);
      return;
    }
    void (async () => {
      try {
        const rec = await getManualSummary(companyId);
        if (!cancelled) setExisting(rec);
      } catch {
        if (!cancelled) setExisting(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  // Reset status quand on switche d'entreprise (cohérence cross-tab).
  useEffect(() => {
    setStatus({ kind: "idle" });
    setPendingFile(null);
  }, [companyId]);

  const handleFile = useCallback(
    async (file: File) => {
      if (!companyId || !userId) {
        setStatus({
          kind: "error",
          message:
            "Aucune entreprise sélectionnée — vérifie ton dossier actif.",
        });
        return;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        setStatus({
          kind: "error",
          message: `Fichier trop volumineux (${(file.size / 1024 / 1024).toFixed(1)} Mo > 5 Mo). Scinde-le ou réduis le nombre de lignes.`,
        });
        return;
      }
      setStatus({ kind: "parsing", fileName: file.name });
      try {
        const buffer = Buffer.from(await file.arrayBuffer());
        const parsed = parseTreasuryExcel(buffer, file.name);
        if (!parsed.ok) {
          setStatus({ kind: "error", message: parsed.error });
          return;
        }
        setStatus({ kind: "saving", fileName: file.name });

        // Construit un BankingSummary identique à celui de Bridge.
        const summary = buildBankingSummary({
          accounts: parsed.accounts,
          transactions: parsed.transactions,
          categories: [...parsed.categoryLabels.entries()].map(([id, name]) => ({
            id,
            name,
          })),
        });

        const saved = await saveManualSummary({
          companyId,
          summary,
          sourceFileName: parsed.sourceFileName,
          uploadedBy: userId,
          uploadedAt: new Date().toISOString(),
        });

        setStatus({ kind: "saved", record: saved, warnings: parsed.warnings });
        setExisting(saved);
      } catch (err) {
        setStatus({
          kind: "error",
          message: err instanceof Error ? err.message : "Erreur inattendue.",
        });
      }
    },
    [companyId, userId],
  );

  const handleFilePicked = useCallback(
    (file: File) => {
      const requiresConfirm = needsBudgetImportConfirmation({
        fileName: file.name,
        companyName,
        existingDocumentNames: existing ? [existing.sourceFileName] : [],
      });
      if (requiresConfirm) {
        setPendingFile(file);
        return;
      }
      void handleFile(file);
    },
    [companyName, existing, handleFile],
  );

  const handleDelete = useCallback(async () => {
    if (!companyId) return;
    try {
      await deleteManualSummary(companyId);
      setExisting(null);
      setStatus({ kind: "idle" });
    } catch (err) {
      setStatus({
        kind: "error",
        message: err instanceof Error ? err.message : "Suppression impossible.",
      });
    }
  }, [companyId]);

  return (
    <section className="w-full space-y-4">
      <AppHeader
        variant="data"
        companyName="Trésorerie"
        subtitle="Import manuel · alternative à la connexion Bridge"
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
        <AppSidebar activeRoute="tresorerie" />
        <section className="space-y-5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => router.push("/tresorerie")}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
              style={{
                color: "var(--app-text-secondary)",
                backgroundColor: "var(--app-surface-soft)",
                border: "1px solid var(--app-border)",
                minHeight: 44,
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Retour à la Trésorerie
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
              <h1
                className="text-base font-semibold"
                style={{ color: "var(--app-text-primary)" }}
              >
                Importer un fichier Excel
              </h1>
              <p
                className="mt-1 text-[11px] leading-relaxed"
                style={{ color: "var(--app-text-secondary)" }}
              >
                Pour les entreprises sans Open Banking. Une fois importé, ta
                Trésorerie s'affiche normalement (analyses, comptes,
                transactions, filtres). Coexiste avec Bridge si tu actives la
                connexion plus tard.
              </p>
            </header>

            <section
              className="mb-4 rounded-xl px-4 py-3"
              style={{
                backgroundColor: "var(--app-surface-soft)",
                border: "1px solid var(--app-border)",
              }}
            >
              <p
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--app-text-tertiary)" }}
              >
                Template attendu
              </p>
              <p
                className="mt-1 text-xs"
                style={{ color: "var(--app-text-secondary)" }}
              >
                Le fichier doit contenir <strong>deux feuilles</strong> avec
                des en-têtes précis (insensible à la casse / aux accents).
              </p>

              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <p
                    className="text-[11px] font-semibold"
                    style={{ color: "var(--app-text-primary)" }}
                  >
                    Feuille « Comptes »
                  </p>
                  <ul
                    className="mt-1 list-disc pl-4 text-[11px] font-mono"
                    style={{ color: "var(--app-text-secondary)" }}
                  >
                    <li>nom</li>
                    <li>banque</li>
                    <li>iban</li>
                    <li>solde (nombre)</li>
                    <li>devise (EUR, USD…)</li>
                    <li>type (courant, épargne, carte, emprunt, autre)</li>
                  </ul>
                </div>
                <div>
                  <p
                    className="text-[11px] font-semibold"
                    style={{ color: "var(--app-text-primary)" }}
                  >
                    Feuille « Transactions »
                  </p>
                  <ul
                    className="mt-1 list-disc pl-4 text-[11px] font-mono"
                    style={{ color: "var(--app-text-secondary)" }}
                  >
                    <li>date (YYYY-MM-DD ou DD/MM/YYYY)</li>
                    <li>compte (doit matcher un « nom » ci-dessus)</li>
                    <li>libellé</li>
                    <li>montant (positif = entrée, négatif = sortie)</li>
                    <li>catégorie (libre)</li>
                  </ul>
                </div>
              </div>

              <p
                className="mt-3 text-[11px]"
                style={{ color: "var(--app-text-tertiary)" }}
              >
                Limites : 5 Mo max · 50 comptes · 10 000 transactions.
              </p>
            </section>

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
                  e.target.value = "";
                }}
              />
            </label>

            <div className="mt-4">
              {status.kind === "parsing" && (
                <VyzorLoader
                  variant="inline"
                  message={`Analyse de ${status.fileName}…`}
                />
              )}
              {status.kind === "saving" && (
                <VyzorLoader variant="inline" message="Sauvegarde…" />
              )}
              {status.kind === "saved" && (
                <div className="space-y-2">
                  <p
                    className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
                    style={{
                      color: "var(--app-success)",
                      backgroundColor:
                        "color-mix(in srgb, var(--app-success) 8%, transparent)",
                      border:
                        "1px solid color-mix(in srgb, var(--app-success) 35%, transparent)",
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Importé : {status.record.summary.accounts.length} compte
                    {status.record.summary.accounts.length > 1 ? "s" : ""} ·{" "}
                    {status.record.summary.recentTransactions.length} transaction
                    {status.record.summary.recentTransactions.length > 1 ? "s" : ""}
                    .
                  </p>
                  {status.warnings.length > 0 && (
                    <ul
                      className="rounded-lg px-3 py-2 text-[11px]"
                      style={{
                        color: "var(--app-warning)",
                        backgroundColor:
                          "color-mix(in srgb, var(--app-warning) 8%, transparent)",
                        border:
                          "1px solid color-mix(in srgb, var(--app-warning) 35%, transparent)",
                      }}
                    >
                      {status.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {status.kind === "error" && (
                <p
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
                  style={{
                    color: "var(--app-danger)",
                    backgroundColor:
                      "color-mix(in srgb, var(--app-danger) 8%, transparent)",
                    border:
                      "1px solid color-mix(in srgb, var(--app-danger) 35%, transparent)",
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                  {status.message}
                </p>
              )}
            </div>

            {existing ? (
              <section
                className="mt-5 rounded-xl px-4 py-3"
                style={{
                  backgroundColor: "var(--app-surface-soft)",
                  border: "1px solid var(--app-border)",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet
                      className="h-3.5 w-3.5"
                      style={{ color: "var(--app-brand-gold-deep)" }}
                    />
                    <span
                      className="text-xs"
                      style={{ color: "var(--app-text-primary)" }}
                    >
                      {existing.sourceFileName}
                    </span>
                    <span
                      className="text-[10px]"
                      style={{ color: "var(--app-text-tertiary)" }}
                    >
                      importé le{" "}
                      {new Date(existing.uploadedAt).toLocaleDateString("fr-FR")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px]"
                    style={{
                      color: "var(--app-danger)",
                      backgroundColor:
                        "color-mix(in srgb, var(--app-danger) 8%, transparent)",
                      border:
                        "1px solid color-mix(in srgb, var(--app-danger) 35%, transparent)",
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
        fiscalYear={new Date().getFullYear()}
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

export default function TreasuryImportPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <TreasuryImportView />
      </AuthGate>
    </main>
  );
}
