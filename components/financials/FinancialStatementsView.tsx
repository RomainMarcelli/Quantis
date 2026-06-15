// File: components/financials/FinancialStatementsView.tsx
// Role: page /etats-financiers — assemble compte de résultat + bilan +
// vérifications de cohérence à partir de l'analyse active.
//
// Cible UX : expert-comptable / dirigeant rigoureux. Le rendu est
// volontairement sobre (peu de couleurs, beaucoup de typographie
// monospace pour les montants, alignement strict). On affiche une
// photo comptable, pas un dashboard de growth.
"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AppHeader } from "@/components/layout/AppHeader";
import { listUserAnalyses } from "@/services/analysisStore";
import { getUserProfile } from "@/services/userProfileStore";
import { useActiveDataSource } from "@/hooks/useActiveDataSource";
import { resolveCurrentAnalysisForSource, filterAnalysesBySource } from "@/lib/source/resolveSourceAnalyses";
import { ActiveSourceBadge } from "@/components/source/ActiveSourceBadge";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { useDelayedFlag } from "@/lib/ui/useDelayedFlag";
import { buildIncomeStatement } from "@/lib/financials/buildIncomeStatement";
import { buildBalanceSheet } from "@/lib/financials/buildBalanceSheet";
import { buildSigCascade } from "@/lib/financials/buildSigCascade";
import { buildCashFlowStatement } from "@/lib/financials/buildCashFlowStatement";
import { findPriorYearAnalysis, shiftPeriodByOneYear } from "@/lib/financials/findReferenceAnalysis";
import { SigCascadeTable } from "@/components/financials/SigCascadeTable";
import { BalanceSheetTable } from "@/components/financials/BalanceSheetTable";
import { CashFlowStatementTable } from "@/components/financials/CashFlowStatementTable";
import { ComparisonModeToggle } from "@/components/kpi/ComparisonModeToggle";
import { VyzorLoader } from "@/components/ui/VyzorLoader";
import { DataQualityPanel } from "@/components/dataQuality/DataQualityPanel";
import { runQualityChecks } from "@/services/dataQuality/runQualityChecks";
import { TemporalityBar } from "@/components/temporality/TemporalityBar";
import { StaticYearBar } from "@/components/temporality/StaticYearBar";
import { computeAvailableRange, shouldShowTemporalityBar } from "@/lib/temporality/availableRange";
import { useTemporality } from "@/lib/temporality/temporalityContext";
import { recomputeKpisForPeriod } from "@/lib/temporality/recomputeKpisForPeriod";
import { buildSyntheseYearOptions, filterAnalysesByYear, resolveAnalysisYear } from "@/lib/synthese/synthesePeriod";

// buildIncomeStatement / buildBalanceSheet sont CONSERVÉS — utilisés par
// l'export PDF (downloadStatementReport) et par les vues legacy
// IncomeStatement / BalanceSheet qui restent disponibles via les autres
// pages (Synthèse, rapports). Sur /etats-financiers, le rendu écran passe
// désormais par SigCascadeTable + BalanceSheetTable (présentation tableau
// + drill-down + colonne comparaison N-1).
import { ExportSyntheseButton } from "@/components/synthese/ExportSyntheseButton";
import { downloadStatementReport } from "@/lib/reports/downloadStatementReport";
import { describeReportError } from "@/lib/reports/reportErrorMessage";
import { CockpitEmptyState } from "@/components/analysis/CockpitEmptyState";
import { useCockpitReadScopeId, useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { AnalysisRecord } from "@/types/analysis";
import type { AuthenticatedUser } from "@/types/auth";

type FetchState = "idle" | "loading" | "ready" | "error";

/**
 * Mode d'affichage de la page États financiers. Brief 09/06/2026 : la
 * page unifiée (bilan + CDR + cohérence) est scindée en deux pages
 * dédiées accessibles via sous-menu sidebar. La carte de cohérence est
 * affichée sur les deux pages — l'utilisateur veut la réconciliation
 * KPI/comptable quel que soit le document consulté.
 */
export type FinancialStatementsMode = "bilan" | "cdr" | "tft";

type FinancialStatementsViewProps = {
  mode: FinancialStatementsMode;
};

export function FinancialStatementsView({ mode }: FinancialStatementsViewProps) {
  const router = useRouter();
  // Dossier effectif : dirigeant → sa company ; cabinet → dossier actif du store.
  const activeCompanyId = useEffectiveCompanyId();
  // Scope des LECTURES (firm_member sans dossier → aucune donnée). Cf. FIX_FIRM_SCOPE.
  const readScopeId = useCockpitReadScopeId();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [fetchState, setFetchState] = useState<FetchState>("idle");
  // Loader visible uniquement si la requête dépasse 400 ms.
  const showSlowLoader = useDelayedFlag(fetchState === "loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState("Vyzor");
  const [greetingName, setGreetingName] = useState("Utilisateur");

  const { activeAccountingSource, activeFecFolderName } = useActiveDataSource({
    analyses,
    companyId: activeCompanyId,
  });

  useEffect(() => {
    let unsub: (() => void) | undefined;
    void (async () => {
      const { firebaseAuthGateway } = await import("@/services/auth");
      unsub = firebaseAuthGateway.subscribe((nextUser) => {
        if (!nextUser) {
          router.replace("/login");
          return;
        }
        if (!nextUser.emailVerified) {
          void firebaseAuthGateway.signOut();
          router.replace("/login");
          return;
        }
        setUser(nextUser);
      });
    })();
    return () => unsub?.();
  }, [router]);

  useEffect(() => {
    if (!user) return;
    void loadAnalyses(user);
    // Recharge quand le dossier actif change (mode cabinet).
  }, [user, activeCompanyId, readScopeId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadAnalyses(currentUser: AuthenticatedUser) {
    setFetchState("loading");
    setErrorMessage(null);
    try {
      const [history, profile] = await Promise.all([
        listUserAnalyses(currentUser.uid, undefined, readScopeId),
        getUserProfile(currentUser.uid),
      ]);
      setAnalyses(history);
      setCompanyName(profile?.companyName?.trim() || "Vyzor");
      // Prénom affiché dans le bloc Compte de la sidebar — même règle de
      // résolution que les autres pages (profile.firstName en priorité,
      // puis displayName, puis email).
      setGreetingName(resolveFirstName(currentUser, profile?.firstName));
      setFetchState("ready");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Erreur de chargement");
      setFetchState("error");
    }
  }

  const baseAnalysis = useMemo<AnalysisRecord | null>(() => {
    return resolveCurrentAnalysisForSource(
      analyses,
      activeAccountingSource,
      activeFecFolderName
    );
  }, [analyses, activeAccountingSource, activeFecFolderName]);

  // ── Temporality (slider de période, dynamique) ──
  // Utilisé pour recomputer les mappedData/kpis sur la fenêtre choisie.
  // Sur sources statiques (PDF / Excel = snapshots annuels), la fenêtre
  // n'a pas d'effet — recomputeKpisForPeriod retourne le snapshot tel quel.
  const temporality = useTemporality();

  // ── Sélecteur d'année statique ──
  // Quand le dossier comporte plusieurs analyses statiques (uploads PDF
  // multi-exercices), l'utilisateur choisit l'exercice à afficher via la
  // StaticYearBar du header.
  const currentYearForOptions = useMemo(
    () => new Date().getFullYear(),
    [],
  );
  // Analyses RESTREINTES à la source active — sinon le sélecteur d'année et la
  // résolution year-scoped piocheraient dans d'autres sources (ex: rester sur
  // Pennylane alors qu'on a basculé sur Excel). La source active pilote tout.
  const sourceScopedAnalyses = useMemo(
    () => filterAnalysesBySource(analyses, activeAccountingSource, activeFecFolderName),
    [analyses, activeAccountingSource, activeFecFolderName],
  );
  const yearOptions = useMemo(
    () => buildSyntheseYearOptions(sourceScopedAnalyses, currentYearForOptions),
    [sourceScopedAnalyses, currentYearForOptions],
  );
  const [selectedYearValue, setSelectedYearValue] = useState<string>("");
  useEffect(() => {
    if (!yearOptions.length) return;
    const exists = yearOptions.some((opt) => opt.value === selectedYearValue);
    if (!exists || !selectedYearValue) {
      setSelectedYearValue(yearOptions[0]!.value);
    }
  }, [yearOptions, selectedYearValue]);

  // Pour les sources STATIQUES multi-exercices : on bascule l'analyse de
  // base sur celle de l'année sélectionnée. `filterAnalysesByYear` gère la
  // résolution. Pour les sources DYNAMIQUES, baseAnalysis reste le snapshot
  // courant (un seul exercice = celui synchronisé).
  const yearScopedAnalysis = useMemo<AnalysisRecord | null>(() => {
    if (!baseAnalysis) return null;
    if (shouldShowTemporalityBar(baseAnalysis)) return baseAnalysis;
    if (!selectedYearValue) return baseAnalysis;
    // On filtre par année DANS la source active (pas dans toutes les analyses),
    // sinon on récupèrerait l'analyse d'une autre source pour la même année.
    const filtered = filterAnalysesByYear(sourceScopedAnalyses, selectedYearValue, currentYearForOptions);
    return filtered[0] ?? baseAnalysis;
  }, [sourceScopedAnalyses, baseAnalysis, selectedYearValue, currentYearForOptions]);

  // ── Analyse effective (post-recompute temporality) ──
  // Pour le mode dynamique, on recompute les mappedData/kpis sur la fenêtre
  // [periodStart, periodEnd] choisie via la TemporalityBar. Pour le mode
  // statique, recomputeKpisForPeriod retourne le snapshot tel quel.
  const effective = useMemo(() => {
    if (!yearScopedAnalysis) return null;
    return recomputeKpisForPeriod(
      yearScopedAnalysis,
      temporality.periodStart,
      temporality.periodEnd,
    );
  }, [yearScopedAnalysis, temporality.periodStart, temporality.periodEnd]);

  // L'analyse "active" affichée à l'écran ET utilisée comme base pour
  // l'export. mappedData/kpis viennent de `effective` (recomputé), tout
  // le reste vient de `yearScopedAnalysis` (id, fiscalYear, sourceMetadata).
  const activeAnalysis = useMemo<AnalysisRecord | null>(() => {
    if (!yearScopedAnalysis || !effective) return null;
    return {
      ...yearScopedAnalysis,
      mappedData: effective.mappedData,
      kpis: effective.kpis,
    };
  }, [yearScopedAnalysis, effective]);

  const incomeStatement = useMemo(
    () =>
      activeAnalysis
        ? buildIncomeStatement(activeAnalysis.mappedData, activeAnalysis.fiscalYear)
        : null,
    [activeAnalysis]
  );
  const balanceSheet = useMemo(
    () =>
      activeAnalysis
        ? buildBalanceSheet(activeAnalysis.mappedData, activeAnalysis.fiscalYear)
        : null,
    [activeAnalysis]
  );

  // ── Cascade SIG (compte de résultat en flux, sommé sur la période) ──
  // `activeAnalysis.mappedData` est déjà sommé sur la période par
  // recomputeKpisForPeriod plus haut → on construit la cascade directement
  // depuis. Le bilan reste un STOCK (snapshot fermeture).
  const sigCascade = useMemo(
    () =>
      activeAnalysis
        ? buildSigCascade(activeAnalysis.mappedData, activeAnalysis.fiscalYear)
        : null,
    [activeAnalysis]
  );

  // BATCH_SYNC_LOADER_QUALITY §3 — contrôle qualité déterministe à l'import,
  // affiché AU-DESSUS du reporting. Non bloquant : l'utilisateur voit le
  // bilan / CDR même si la fiabilité est dégradée.
  const qualityReport = useMemo(
    () =>
      activeAnalysis
        ? runQualityChecks({
            mappedData: activeAnalysis.mappedData,
            fiscalYear: activeAnalysis.fiscalYear,
            hasJournalEntries: Array.isArray(activeAnalysis.dailyAccounting) && activeAnalysis.dailyAccounting.length > 0,
            source: activeAccountingSource ?? null,
          })
        : null,
    [activeAnalysis, activeAccountingSource]
  );

  // ── Analyse N-1 du même dossier/source pour comparaison + bilan d'ouverture
  // L'utilisateur a besoin :
  //   - colonne d'évolution sur la cascade SIG → on recompute la cascade
  //     N-1 sur une fenêtre décalée d'un an si dispo ;
  //   - photo d'ouverture du bilan → on prend le `mappedData` (donc le snapshot)
  //     de l'analyse N-1.
  // Si pas d'analyse N-1 dans le dossier, on dégrade proprement (pas de
  // colonne, pas de panneau).
  const priorAnalysis = useMemo<AnalysisRecord | null>(() => {
    const currentYear = activeAnalysis?.fiscalYear ?? null;
    return findPriorYearAnalysis(sourceScopedAnalyses, currentYear);
  }, [sourceScopedAnalyses, activeAnalysis]);

  const priorEffective = useMemo(() => {
    if (!priorAnalysis) return null;
    // Mode dynamique = la source courante porte du dailyAccounting. Recompute
    // la cascade N-1 sur la même fenêtre décalée d'un an pour comparer des
    // intervalles homogènes (ex: "mai 2026" vs "mai 2025"). En mode statique,
    // on prend le snapshot annuel du N-1 tel quel.
    if (activeAnalysis && shouldShowTemporalityBar(activeAnalysis)) {
      const shifted = shiftPeriodByOneYear(temporality.periodStart, temporality.periodEnd);
      return recomputeKpisForPeriod(priorAnalysis, shifted.periodStart, shifted.periodEnd);
    }
    return recomputeKpisForPeriod(
      priorAnalysis,
      `${resolveAnalysisYear(priorAnalysis)}-01-01`,
      `${resolveAnalysisYear(priorAnalysis)}-12-31`,
    );
  }, [priorAnalysis, activeAnalysis, temporality.periodStart, temporality.periodEnd]);

  const priorSigCascade = useMemo(
    () =>
      priorEffective
        ? buildSigCascade(priorEffective.mappedData, priorAnalysis?.fiscalYear ?? null)
        : null,
    [priorEffective, priorAnalysis]
  );

  const priorBalanceSheet = useMemo(
    () =>
      priorAnalysis && priorEffective
        ? buildBalanceSheet(priorEffective.mappedData, priorAnalysis.fiscalYear)
        : null,
    [priorAnalysis, priorEffective]
  );

  // ── TFT (Tableau de Flux de Trésorerie, méthode indirecte) ──────────────
  // Source : `lib/financials/buildCashFlowStatement`. Lit le résultat net
  // dans le MÊME champ que la Synthèse / cascade SIG (autorité res_net) et
  // les variations de bilan entre ouverture (N-1) et fermeture (N).
  // Si priorAnalysis est null (premier exercice), le TFT s'affiche quand
  // même mais avec missingOpening=true → bannière "exercice N-1 absent".
  const cashFlowStatement = useMemo(
    () =>
      activeAnalysis
        ? buildCashFlowStatement({
            closing: activeAnalysis.mappedData,
            opening: priorEffective?.mappedData ?? null,
            fiscalYear: activeAnalysis.fiscalYear,
          })
        : null,
    [activeAnalysis, priorEffective]
  );

  const documentLabel = mode === "bilan"
    ? "Bilan"
    : mode === "tft"
      ? "Tableau de flux de trésorerie"
      : "Compte de résultat";
  const subtitle = activeAnalysis
    ? `${documentLabel} · Exercice ${activeAnalysis.fiscalYear ?? "—"}`
    : documentLabel;

  // ── Ligne 2 du AppHeader : sélecteur de période + actions ──
  // Aligné sur la Synthèse pour cohérence visuelle. La TemporalityBar
  // (mode dynamique) recompute les mappedData via `effective` ci-dessus ;
  // la StaticYearBar (mode statique) bascule entre les analyses du dossier
  // multi-exercices via `yearScopedAnalysis`.
  const showDynamicBar = activeAnalysis && shouldShowTemporalityBar(activeAnalysis);
  // Brief 09/06/2026 ÉTATS FINANCIERS : on ajoute le toggle volume/% à droite
  // de la TemporalityBar / StaticYearBar pour piloter l'évolution affichée
  // dans la colonne comparaison du CDR SIG et du bilan ouverture/fermeture.
  // Le toggle est partagé avec la Synthèse (ComparisonModeProvider est monté
  // à la racine dans app/layout.tsx) — un seul choix global.
  const headerTemporalityBar = showDynamicBar
    ? (
      <div className="flex flex-wrap items-center gap-3">
        <TemporalityBar
          availableRange={computeAvailableRange(activeAnalysis!)}
          daysInPeriod={null}
          flat
        />
        <ComparisonModeToggle />
      </div>
    )
    : activeAnalysis && yearOptions.length > 0
      ? (
        <div className="flex flex-wrap items-center gap-3">
          <StaticYearBar
            options={yearOptions}
            value={selectedYearValue}
            onChange={setSelectedYearValue}
          />
          <ComparisonModeToggle />
        </div>
      )
      : null;

  // Action principale : exporter le document courant en PDF / Word.
  // Pipeline dédié `/api/reports/statement` : cover + sommaire + l'état
  // sélectionné UNIQUEMENT (pas de synthèse Vyzor ni d'analyse). On pousse
  // les `effectiveMappedData` (post-recompute par la TemporalityBar /
  // sélecteur d'année) pour garantir la parité écran ↔ export.
  const exportLabel = mode === "bilan" ? "Exporter le bilan" : "Exporter le compte de résultat";
  // TFT : pas d'export dédié pour l'instant — le pipeline `/api/reports/statement`
  // ne couvre que bilan + CDR. À étendre quand le besoin sera explicitement
  // exprimé (le TFT est consultable à l'écran ; l'export PDF reste secondaire).
  const headerActions = activeAnalysis && mode !== "tft" ? (
    <ExportSyntheseButton
      label={exportLabel}
      exportKind="statement"
      onExport={async (format) => {
        const err = await downloadStatementReport({
          analysisId: activeAnalysis.id,
          kind: mode === "bilan" ? "bilan" : "cdr",
          effectiveMappedData: activeAnalysis.mappedData,
          format,
        });
        // Throw → la modale d'export affiche l'erreur (Réessayer / Fermer).
        if (err) throw new Error(describeReportError(err));
      }}
    />
  ) : null;

  return (
    <section className="w-full space-y-4">
      {/* Phase 3 brief Header unifié 09/05/2026 + brief 10/05/2026 :
          variant="data" + ligne 2 alignée sur la Synthèse (sélecteur de
          période + bouton Exporter). Bouton Retour supprimé — la sidebar
          suffit pour la navigation. */}
      <AppHeader
        variant="data"
        companyName={companyName}
        subtitle={subtitle}
        contextBadge={activeAnalysis ? <ActiveSourceBadge analysis={activeAnalysis} /> : undefined}
        temporalityBar={headerTemporalityBar}
        headerActions={headerActions}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
        <AppSidebar activeRoute="etats-financiers" accountFirstName={greetingName} />

        <section className="space-y-5">

        {fetchState === "loading" && showSlowLoader && (
          /* BATCH_SYNC_LOADER_QUALITY §2 — VyzorLoader plutôt qu'un texte
             brut "Chargement de votre analyse…" qui ne donne aucun signal
             visuel d'attente. */
          <div className="precision-card rounded-2xl px-5 py-6 flex justify-center">
            <VyzorLoader variant="inline" message="Chargement de votre analyse…" />
          </div>
        )}

        {fetchState === "error" && errorMessage && (
          <p className="rounded-2xl border border-rose-500/30 bg-rose-500/5 px-5 py-4 text-sm text-rose-300">
            {errorMessage}
          </p>
        )}

        {fetchState === "ready" && !activeAnalysis && (
          /* Empty state PARTAGÉ (même bloc que Synthèse / Tableau de bord) au
             lieu de l'ancien message brut "Aucune analyse disponible…". */
          <CockpitEmptyState
            hasAnyAnalysis={false}
            onImport={() => router.push("/upload")}
            onConnect={() => router.push("/documents")}
            onManualEntry={() => router.push("/upload/manual")}
          />
        )}

        {fetchState === "ready" && activeAnalysis && qualityReport ? (
          <DataQualityPanel report={qualityReport} />
        ) : null}

        {fetchState === "ready" && activeAnalysis && incomeStatement && balanceSheet && sigCascade && (
          <>
            {/* Brief 09/06/2026 ÉTATS FINANCIERS : présentation tableau +
                cascade SIG pour le CDR (flux) + bilan ouverture/fermeture
                côte à côte (stock). Drill-down ligne par ligne via expansion.
                Colonne d'évolution alimentée par computePeriodComparison. */}
            {mode === "bilan" ? (
              <BalanceSheetTable
                closing={balanceSheet}
                opening={priorBalanceSheet}
                closingDate={
                  showDynamicBar
                    ? temporality.periodEnd
                    : `${activeAnalysis.fiscalYear ?? new Date().getFullYear()}-12-31`
                }
                openingDate={
                  priorAnalysis
                    ? showDynamicBar
                      ? shiftPeriodByOneYear(temporality.periodStart, temporality.periodEnd).periodEnd
                      : `${priorAnalysis.fiscalYear ?? (activeAnalysis.fiscalYear ? activeAnalysis.fiscalYear - 1 : new Date().getFullYear() - 1)}-12-31`
                    : null
                }
              />
            ) : mode === "tft" ? (
              cashFlowStatement ? (
                <CashFlowStatementTable
                  tft={cashFlowStatement}
                  periodLabel={
                    showDynamicBar
                      ? formatPeriodLabel(temporality.periodStart, temporality.periodEnd)
                      : `Exercice ${activeAnalysis.fiscalYear ?? "—"}`
                  }
                  openingLabel={
                    priorAnalysis
                      ? `31/12/${priorAnalysis.fiscalYear ?? (activeAnalysis.fiscalYear ? activeAnalysis.fiscalYear - 1 : new Date().getFullYear() - 1)}`
                      : null
                  }
                  closingLabel={`31/12/${activeAnalysis.fiscalYear ?? new Date().getFullYear()}`}
                />
              ) : null
            ) : (
              <SigCascadeTable
                cascade={sigCascade}
                referenceCascade={priorSigCascade}
                periodLabel={
                  showDynamicBar
                    ? formatPeriodLabel(temporality.periodStart, temporality.periodEnd)
                    : `Exercice ${activeAnalysis.fiscalYear ?? "—"}`
                }
                referenceLabel={
                  priorAnalysis
                    ? showDynamicBar
                      ? "Période N-1"
                      : `Exercice ${priorAnalysis.fiscalYear ?? "—"}`
                    : null
                }
              />
            )}
            <p className="text-center text-[10px] italic" style={{ color: "var(--app-text-tertiary)" }}>
              Cliquez sur une ligne pour voir son détail · postes à zéro masqués pour la lisibilité.
            </p>
          </>
        )}
        </section>
      </div>
    </section>
  );
}

/**
 * Prénom à afficher dans le bloc Compte. Aligné sur les règles utilisées
 * par les autres vues (Synthèse, Tableau de bord, Documents) pour rester
 * cohérent d'une page à l'autre.
 */
function resolveFirstName(user: AuthenticatedUser, profileFirstName?: string): string {
  if (profileFirstName && profileFirstName.trim()) return profileFirstName.trim();
  if (user.displayName?.trim()) return user.displayName.trim().split(" ")[0] || "Utilisateur";
  if (user.email) return user.email.split("@")[0] || "Utilisateur";
  return "Utilisateur";
}

// Libellé "Du DD/MM/YYYY au DD/MM/YYYY" affiché en tête du compte de
// résultat en mode dynamique. Le CDR est toujours "sur une période", donc
// préférable au seul "Exercice 2026" hardcodé qui ne reflète pas la
// fenêtre choisie via la TemporalityBar.
function formatPeriodLabel(start: string, end: string): string {
  const fmt = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
  };
  return `Du ${fmt(start)} au ${fmt(end)}`;
}
