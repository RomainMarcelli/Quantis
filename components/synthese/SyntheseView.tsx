// File: components/synthese/SyntheseView.tsx
// Role: charge les données utilisateur + analyses et affiche la page /synthèse dans la DA premium existante.
"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  Inbox,
  LayoutDashboard,
  Lock,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plug,
  Receipt,
  Settings,
  Sparkles,
  UserCircle2,
  Bot
} from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { CreateDashboardModal } from "@/components/dashboard/widgets/CreateDashboardModal";
import { useUserDashboards } from "@/hooks/useUserDashboards";
import { useDelayedFlag } from "@/lib/ui/useDelayedFlag";
import { useActiveDataSource } from "@/hooks/useActiveDataSource";
import {
  filterAnalysesBySource,
  resolveCurrentAnalysisForSource
} from "@/lib/source/resolveSourceAnalyses";
import { downloadFinancialReport } from "@/lib/reports/downloadFinancialReport";
import { describeReportError } from "@/lib/reports/reportErrorMessage";
import { exportAnalysisDataAsJson } from "@/lib/export/exportAnalysisData";
import {
  buildSyntheseYearOptions,
  filterAnalysesByYear,
  SYNTHESIS_CURRENT_YEAR_KEY
} from "@/lib/synthese/synthesePeriod";
import { useSourceScopedYear } from "@/hooks/useSourceScopedYear";
import { buildSyntheseViewModel } from "@/lib/synthese/syntheseViewModel";
import { listUserAnalyses } from "@/services/analysisStore";
import {
  findPreviousAnalysisByFiscalYear,
  normalizeAnalysisFolderName
} from "@/services/analysisHistory";
import { firebaseAuthGateway } from "@/services/auth";
import { persistPendingAnalysisForUser } from "@/services/pendingAnalysisSync";
import { getUserProfile } from "@/services/userProfileStore";
import { useCockpitReadScopeId, useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { AnalysisRecord } from "@/types/analysis";
import type { AuthenticatedUser } from "@/types/auth";
import { SyntheseDashboard } from "@/components/synthese/SyntheseDashboard";
import { ExportSyntheseButton } from "@/components/synthese/ExportSyntheseButton";
import { TemporalityBar } from "@/components/temporality/TemporalityBar";
import { StaticYearBar } from "@/components/temporality/StaticYearBar";
import { ComparisonModeToggle } from "@/components/kpi/ComparisonModeToggle";
import { ComparisonReferenceToggle } from "@/components/kpi/ComparisonReferenceToggle";
import { useComparisonReference } from "@/lib/kpi/comparisonReferenceStore";
import { resolveReferenceKpis } from "@/lib/kpi/resolveReferenceKpis";
import { useBudget } from "@/hooks/useBudget";
import { useTemporality } from "@/lib/temporality/temporalityContext";
import { recomputeKpisForPeriod } from "@/lib/temporality/recomputeKpisForPeriod";
import { computePreviousPeriod } from "@/lib/temporality/computePreviousPeriod";
import { computeAvailableRange, shouldShowTemporalityBar } from "@/lib/temporality/availableRange";
import { ActiveSourceBadge } from "@/components/source/ActiveSourceBadge";
import { SimulationToggleButton } from "@/components/simulation/SimulationWidget";
import {
  consumeSearchTarget,
  routeMatchesPath,
  SEARCH_NAVIGATE_EVENT,
  scrollToSearchTarget,
  type SearchNavigationTarget
} from "@/lib/search/globalSearch";
import {
  readSidebarCollapsedPreference,
  writeSidebarCollapsedPreference
} from "@/lib/ui/sidebarPreference";

export function SyntheseView() {
  const router = useRouter();
  // Dossier effectif : dirigeant → sa company ; cabinet → dossier actif du store.
  const effectiveCompanyId = useEffectiveCompanyId();
  // Scope des LECTURES (firm_member sans dossier → aucune donnée). Cf. FIX_FIRM_SCOPE.
  const readScopeId = useCockpitReadScopeId();

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [greetingName, setGreetingName] = useState("Utilisateur");
  const [companyName, setCompanyName] = useState("Vyzor");
  const [sector, setSector] = useState<string | null>(null);
  const [allAnalyses, setAllAnalyses] = useState<AnalysisRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingSearchTarget, setPendingSearchTarget] = useState<SearchNavigationTarget | null>(null);
  const [createDashboardOpen, setCreateDashboardOpen] = useState(false);
  // Liste des dashboards custom de l'user — alimente le sous-menu "Tableau de
  // bord" de la sidebar (visible aussi depuis Synthèse pour navigation rapide).
  const userDashboards = useUserDashboards(user?.uid ?? null);
  // Le loader visible n'apparaît que si la requête dépasse 400 ms — sinon
  // on évite un flash désagréable sur les chargements rapides.
  const showSlowLoader = useDelayedFlag(loading);
  // L'état replié de la sidebar est désormais géré par AppSidebar lui-même.

  // Référence utilisée pour l'option "Année en cours" dans le sélecteur de synthèse.
  const currentCalendarYear = new Date().getFullYear();

  useEffect(() => {
    const initialTarget = consumeSearchTarget();
    if (initialTarget) {
      setPendingSearchTarget(initialTarget);
    }

    const onSearchNavigate = (event: Event) => {
      const detail = (event as CustomEvent<SearchNavigationTarget>).detail;
      if (!detail) {
        return;
      }
      setPendingSearchTarget(detail);
    };

    window.addEventListener(SEARCH_NAVIGATE_EVENT, onSearchNavigate as EventListener);
    return () => window.removeEventListener(SEARCH_NAVIGATE_EVENT, onSearchNavigate as EventListener);
  }, []);

  useEffect(() => {
    const unsubscribe = firebaseAuthGateway.subscribe((nextUser) => {
      if (!nextUser) {
        router.replace("/");
        return;
      }

      if (!nextUser.emailVerified) {
        void firebaseAuthGateway.signOut();
        router.replace("/");
        return;
      }

      setUser(nextUser);
    });

    return unsubscribe;
  }, [router]);

  useEffect(() => {
    if (!user) {
      return;
    }

    void loadSyntheseData(user);
    // Recharge quand le dossier actif change (mode cabinet — switch dossier
    // dans le dropdown ou depuis le portefeuille).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, effectiveCompanyId, readScopeId]);

  // Source active : lue depuis Firestore via le hook unifié.
  // Si l'utilisateur n'a rien sélectionné (toggle binaire vert/rouge dans
  // /documents), `activeAccountingSource` est null → on n'affiche pas de
  // dashboard, on guide l'utilisateur à choisir.
  const { activeAccountingSource, activeFecFolderName, activeBankingSource } = useActiveDataSource({
    analyses: allAnalyses,
    companyId: effectiveCompanyId,
  });

  // Analyses de la SOURCE ACTIVE uniquement (filtre unifié partagé, garde-fou
  // dossier inclus). Toute la sélection d'exercice (liste d'années + filtrage)
  // est dérivée de ce sous-ensemble → les années ne se mélangent JAMAIS entre
  // sources (une année Pennylane ne fuite plus dans la liste quand Documents
  // est actif, et inversement).
  const sourceAnalyses = useMemo(
    () =>
      activeAccountingSource
        ? filterAnalysesBySource(allAnalyses, activeAccountingSource, activeFecFolderName)
        : [],
    [allAnalyses, activeAccountingSource, activeFecFolderName]
  );

  // Règle 1 — la liste des exercices = UNIQUEMENT ceux de la source active.
  const yearOptions = useMemo(
    () => buildSyntheseYearOptions(sourceAnalyses, currentCalendarYear),
    [sourceAnalyses, currentCalendarYear]
  );

  // Exercice sélectionné : scoping PAR SOURCE + mémorisé durablement (partagé
  // avec /analysis). Restaure l'année de la source au changement de source,
  // recale sur la plus récente si absente (Règle 2). Voir useSourceScopedYear.
  const [selectedYearValue, setSelectedYearValue] = useSourceScopedYear(
    activeAccountingSource,
    yearOptions
  );

  const analysesBySelectedYear = useMemo(
    () => filterAnalysesByYear(sourceAnalyses, selectedYearValue, currentCalendarYear),
    [sourceAnalyses, selectedYearValue, currentCalendarYear]
  );
  const selectedYearLabel = useMemo(
    () =>
      yearOptions.find((option) => option.value === selectedYearValue)?.label ??
      `Année en cours (${currentCalendarYear})`,
    [currentCalendarYear, selectedYearValue, yearOptions]
  );

  const analysisPair = useMemo(() => {
    if (!analysesBySelectedYear.length || !activeAccountingSource) {
      return { current: null as AnalysisRecord | null, previous: null as AnalysisRecord | null };
    }

    // Filtre par source comptable active (helper pur, testé unitairement).
    const current = resolveCurrentAnalysisForSource(
      analysesBySelectedYear,
      activeAccountingSource,
      activeFecFolderName
    );

    if (!current) {
      return { current: null as AnalysisRecord | null, previous: null as AnalysisRecord | null };
    }

    const previous = findPreviousAnalysisByFiscalYear({
      analyses: allAnalyses,
      currentAnalysis: current,
      preferSameFolder: true
    });

    return { current, previous };
  }, [allAnalyses, analysesBySelectedYear, activeAccountingSource, activeFecFolderName]);

  // Filtre temporel global. Si l'analyse a un dailyAccounting (source dynamique Pennylane),
  // les KPI flow (CA, VA, EBITDA…) sont recalculés sur la période sélectionnée. Les KPI bilan
  // (BFR, dispo, total_cp…) restent ceux du snapshot, car ils sont à un instant T.
  const temporality = useTemporality();
  const effective = useMemo(() => {
    if (!analysisPair.current) return null;
    return recomputeKpisForPeriod(
      analysisPair.current,
      temporality.periodStart,
      temporality.periodEnd
    );
  }, [analysisPair.current, temporality.periodStart, temporality.periodEnd]);

  // KPIs de la période ANTÉRIEURE de même durée — pour calculer la
  // variation +/-X% sur chaque carte. On recalcule via la même fonction
  // que la période courante. null si :
  //   - pas d'analyse sélectionnée,
  //   - pas de dailyAccounting (source statique : pas de variation
  //     intra-exercice exploitable),
  //   - bornes invalides.
  const previousKpis = useMemo(() => {
    if (!analysisPair.current) return null;
    if (!shouldShowTemporalityBar(analysisPair.current)) return null;
    const prev = computePreviousPeriod(temporality.periodStart, temporality.periodEnd);
    if (!prev) return null;
    return recomputeKpisForPeriod(
      analysisPair.current,
      prev.periodStart,
      prev.periodEnd
    ).kpis;
  }, [analysisPair.current, temporality.periodStart, temporality.periodEnd]);

  // FEAT_BUDGET_VS_ACTUAL — charge le budget de l'exercice courant et
  // résout la référence affichée (N-1 ou Budget) selon le toggle utilisateur.
  // Fallback silencieux sur N-1 si le mode = "budget" mais aucun budget
  // n'est importé pour l'année.
  const { reference: comparisonReference } = useComparisonReference();
  const { budgetKpis } = useBudget(
    effectiveCompanyId,
    analysisPair.current?.fiscalYear ?? null,
  );
  const resolvedReference = useMemo(
    () =>
      resolveReferenceKpis({
        mode: comparisonReference,
        previousKpis: previousKpis ?? analysisPair.previous?.kpis ?? null,
        budgetKpis,
      }),
    [comparisonReference, previousKpis, analysisPair.previous, budgetKpis],
  );

  const synthese = useMemo(() => {
    if (!analysisPair.current || !effective) return null;
    // Le ViewModel reçoit la RÉFÉRENCE RÉSOLUE (peut être budget OU N-1) —
    // c'est la même primitive `computePeriodComparison` qui consomme derrière.
    return buildSyntheseViewModel(effective.kpis, resolvedReference.kpis, sector);
  }, [analysisPair, effective, sector, resolvedReference]);

  useEffect(() => {
    if (!pendingSearchTarget) {
      return;
    }
    if (!routeMatchesPath("/synthese", pendingSearchTarget.route)) {
      return;
    }
    if (!pendingSearchTarget.refId) {
      setPendingSearchTarget(null);
      return;
    }
    void scrollToSearchTarget(pendingSearchTarget.refId, pendingSearchTarget.query).finally(() => {
      setPendingSearchTarget(null);
    });
  }, [pendingSearchTarget, analysisPair.current?.id]);

  async function loadSyntheseData(currentUser: AuthenticatedUser) {
    setLoading(true);
    setErrorMessage(null);

    try {
      // Si une analyse "invité" existe, on la rattache d'abord au compte connecté.
      // Cette étape garantit qu'aucune analyse n'est perdue après inscription.
      try {
        await persistPendingAnalysisForUser(currentUser.uid);
      } catch {
        // Non bloquant: on conserve la lecture des analyses existantes et
        // la donnée locale restera disponible pour une prochaine tentative.
      }

      const [history, profile] = await Promise.all([
        listUserAnalyses(currentUser.uid, undefined, readScopeId),
        getUserProfile(currentUser.uid)
      ]);

      setGreetingName(resolveFirstName(currentUser, profile?.firstName));
      setCompanyName(profile?.companyName?.trim() || "Vyzor");
      setSector(profile?.sector ?? null);
      setAllAnalyses(history);

      // Pas de bandeau "Aucune analyse…" ici : l'état vide est déjà rendu par
      // <SyntheseEmptyState> (bloc dédié). Évite le message dupliqué.
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Impossible de charger la synthèse pour le moment."
      );
    } finally {
      setLoading(false);
    }
  }

  async function onLogout() {
    await firebaseAuthGateway.signOut();
    router.replace("/");
  }

  // ─── Phase 3 brief Header unifié 09/05/2026 ───────────────────────
  // State `isEditing` lifté au niveau de la vue pour pouvoir poser le
  // bouton "Personnaliser" dans la ligne 2 du AppHeader (vs ancien
  // bandeau meta interne au SyntheseDashboard, désormais supprimé).
  const [isEditing, setIsEditing] = useState(false);

  // Brief 09/06/2026 : pour les sources statiques (PDF/Excel sans
  // dailyAccounting), on affiche désormais un sélecteur "Exercice <année>"
  // dans le slot temporalityBar du AppHeader — même quand un seul
  // exercice est disponible (badge non-interactif). Permet de naviguer
  // entre exercices quand le dossier en contient plusieurs.
  const showTemporalityBar =
    analysisPair.current && shouldShowTemporalityBar(analysisPair.current);
  // Le toggle de comparaison (% / Volume) est rendu À CÔTÉ de la barre de
  // temporalité — il pilote l'affichage de l'évolution N-1 sur toutes les
  // cartes KPI de la page. Visible uniquement quand une analyse est active
  // (sinon il n'y a rien à comparer).
  const budgetAvailableForYear = budgetKpis !== null;
  const headerTemporalityBar = showTemporalityBar ? (
    <div className="flex flex-wrap items-center gap-3">
      <TemporalityBar
        availableRange={computeAvailableRange(analysisPair.current!)}
        daysInPeriod={null}
        flat
      />
      <ComparisonReferenceToggle budgetAvailable={budgetAvailableForYear} />
      <ComparisonModeToggle />
    </div>
  ) : analysisPair.current && yearOptions.length > 0 ? (
    <div className="flex flex-wrap items-center gap-3">
      <StaticYearBar
        options={yearOptions}
        value={selectedYearValue}
        onChange={setSelectedYearValue}
      />
      <ComparisonReferenceToggle budgetAvailable={budgetAvailableForYear} />
      <ComparisonModeToggle />
    </div>
  ) : null;

  // Boutons de la ligne 2 — toujours visibles dès qu'une analyse est
  // active. "Simuler" rend le widget via Portal (cf. SimulationWidget).
  // "Exporter la synthèse" expose un dropdown PDF / Word (le bouton est
  // unique à la page Synthèse — sur les pages Tableau de bord, c'est
  // "Exporter les tableaux" qui prend sa place).
  const headerActions = analysisPair.current ? (
    <>
      {effective ? (
        <SimulationToggleButton
          mappedData={effective.mappedData}
          portalContainerId="simulation-portal-container"
        />
      ) : null}
      <ExportSyntheseButton
        onExport={async (format) => {
          if (!analysisPair.current) return;
          const err = await downloadFinancialReport({
            analysisId: analysisPair.current.id,
            effectiveKpis: effective?.kpis ?? null,
            format,
          });
          // Throw → la modale d'export (ExportLoadingModal) affiche l'erreur
          // avec un bouton Réessayer au lieu d'un échec silencieux.
          if (err) throw new Error(describeReportError(err));
        }}
      />
      <button
        type="button"
        onClick={() => setIsEditing((v) => !v)}
        aria-pressed={isEditing}
        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition"
        style={{
          border: "1px solid var(--app-border-strong)",
          color: isEditing ? "var(--app-brand-gold-deep)" : "var(--app-text-primary)",
          backgroundColor: isEditing
            ? "rgb(var(--app-brand-gold-deep-rgb) / 8%)"
            : "transparent",
        }}
        onMouseEnter={(e) => {
          if (!isEditing) {
            e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
          }
        }}
        onMouseLeave={(e) => {
          if (!isEditing) {
            e.currentTarget.style.backgroundColor = "transparent";
          }
        }}
      >
        <Pencil className="h-3.5 w-3.5" />
        {isEditing ? "Terminer" : "Personnaliser"}
      </button>
    </>
  ) : null;

  return (
    <section className="w-full space-y-4">
      <AppHeader
        variant="data"
        companyName={companyName}
        contextBadge={<ActiveSourceBadge analysis={analysisPair.current} />}
        temporalityBar={headerTemporalityBar}
        headerActions={headerActions}
      />

      {/* Loader retardé : n'apparaît que si la requête dépasse 400 ms.
          Évite le flash sous le header pour les chargements rapides. */}
      {showSlowLoader ? (
        <div className="precision-card rounded-2xl px-4 py-3 text-sm text-white/70">Chargement de la synthèse...</div>
      ) : null}

      {errorMessage ? (
        <div className="precision-card rounded-2xl border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {errorMessage}
        </div>
      ) : null}

      <div className="relative grid gap-6 grid-cols-1 lg:grid-cols-[auto_minmax(0,1fr)]">
        <AppSidebar
          activeRoute="synthese"
          accountFirstName={greetingName}
          dashboardSubmenu={{
            // Sous-onglets fixes du Tableau de bord + dashboards custom user.
            // Depuis Synthèse, cliquer redirige vers /analysis ; activeId est
            // undefined car aucun onglet n'est "actif" sur cette page.
            items: [
              { id: "creation-valeur", label: "Création de valeur", kind: "fixed" as const },
              { id: "investissement-bfr", label: "Investissement", kind: "fixed" as const },
              { id: "financement", label: "Financement", kind: "fixed" as const },
              { id: "rentabilite", label: "Rentabilité", kind: "fixed" as const },
              ...userDashboards.dashboards.map((d) => ({
                id: d.id,
                label: d.name,
                kind: "custom" as const
              }))
            ],
            activeId: undefined,
            // Brief 09/06/2026 : on transmet le tab choisi via ?tab=<id>
            // pour que /analysis ouvre directement la bonne section
            // (sinon l'utilisateur retombe systématiquement sur
            // "Création de valeur").
            onSelectItem: (id) => router.push(`/analysis?tab=${encodeURIComponent(id)}`),
            onCreate: user ? () => setCreateDashboardOpen(true) : undefined,
            onDelete: async (id) => {
              await userDashboards.deleteDashboard(id);
            }
          }}
        />

        {/* Modale de création de dashboard custom — accessible depuis le
            sous-menu de la sidebar. Après création on bascule directement
            sur /analysis pour que l'user voie son nouveau dashboard. */}
        <CreateDashboardModal
          open={createDashboardOpen}
          onClose={() => setCreateDashboardOpen(false)}
          onConfirm={async (name) => {
            const newId = await userDashboards.createDashboard(name);
            setCreateDashboardOpen(false);
            if (newId) router.push("/analysis");
          }}
        />

        <div className="space-y-4">
          {analysisPair.current && synthese ? (
            <SyntheseDashboard
              greetingName={greetingName}
              companyName={companyName}
              analysisCreatedAt={analysisPair.current.createdAt}
              onExportData={() => {
                if (!analysisPair.current) return;
                exportAnalysisDataAsJson({ analysis: analysisPair.current, companyName });
              }}
              onReupload={() => router.push("/upload")}
              onManualEntry={() => router.push("/upload/manual")}
              onDownloadFinancialReport={async (format) => {
                // Le format est choisi via le menu déroulant du bouton (PDF
                // ou Word). On pousse les KPIs effectifs pour garantir la
                // parité écran ↔ rapport.
                if (!analysisPair.current) return;
                const err = await downloadFinancialReport({
                  analysisId: analysisPair.current.id,
                  effectiveKpis: effective?.kpis ?? null,
                  format,
                });
                if (err) console.warn("[financial-report] download failed", err);
              }}
              synthese={synthese}
              parserVersion={analysisPair.current.parserVersion}
              sourceMetadata={analysisPair.current.sourceMetadata ?? null}
              currentKpis={effective?.kpis ?? null}
              previousKpis={resolvedReference.kpis}
              analyses={allAnalyses}
              currentAnalysis={analysisPair.current}
              activeBankingSource={activeBankingSource}
              periodLabel={
                shouldShowTemporalityBar(analysisPair.current)
                  ? null
                  : analysisPair.current.fiscalYear
                    ? `Exercice ${analysisPair.current.fiscalYear}`
                    : null
              }
              userId={user?.uid ?? null}
              // Phase 3 (header unifié 09/05/2026) : la TemporalityBar est
              // désormais portée par le AppHeader (ligne 2). On ne fournit
              // plus de temporalitySlot ici. Idem pour simulationSlot
              // (déplacé vers headerActions) et le bandeau meta supprimé.
              isEditingControlled={isEditing}
              onEditingChange={setIsEditing}
              yearOptions={yearOptions}
              selectedYearValue={selectedYearValue}
              onYearChange={setSelectedYearValue}
            />
          ) : (
            <SyntheseEmptyState
              hasAnyAnalysis={allAnalyses.length > 0}
              onImport={() => router.push("/upload")}
              onConnect={() => router.push("/documents")}
              onManualEntry={() => router.push("/upload/manual")}
            />
          )}
        </div>
      </div>

    </section>
  );
}

function resolveFirstName(user: AuthenticatedUser, profileFirstName?: string): string {
  if (profileFirstName && profileFirstName.trim()) {
    return profileFirstName.trim();
  }

  if (user.displayName && user.displayName.trim()) {
    return user.displayName.trim().split(" ")[0] || "Utilisateur";
  }

  if (user.email) {
    return user.email.split("@")[0] || "Utilisateur";
  }

  return "Utilisateur";
}

// (NavRow déplacé dans `components/layout/AppSidebar.tsx` — source unique
// pour la navigation latérale.)

// ─── État vide synthèse ───────────────────────────────────────────────
// Affiché quand l'utilisateur n'a aucune analyse (jamais importé) ou
// quand l'année sélectionnée n'a pas de données. DA cohérente (tokens
// --app-*), centré, responsive, touch ≥ 44 px.
function SyntheseEmptyState({
  hasAnyAnalysis,
  onImport,
  onConnect,
  onManualEntry,
}: {
  hasAnyAnalysis: boolean;
  onImport: () => void;
  onConnect: () => void;
  onManualEntry: () => void;
}) {
  const title = hasAnyAnalysis
    ? "Aucune donnée pour cet exercice"
    : "Aucune donnée à afficher";
  const description = hasAnyAnalysis
    ? "Aucune analyse n'est disponible pour l'année sélectionnée. Importez un fichier de cet exercice, connectez une source comptable, ou changez d'année dans le filtre."
    : "Importez vos états financiers ou connectez une source pour démarrer votre analyse Vyzor.";

  return (
    <section
      className="precision-card mx-auto flex w-full flex-col items-center rounded-2xl p-8 text-center md:p-12"
      style={{ maxWidth: 640 }}
    >
      <span
        className="mb-5 flex h-16 w-16 items-center justify-center rounded-full"
        style={{
          backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 10%)",
          border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 28%)",
        }}
      >
        <Inbox
          className="h-7 w-7"
          style={{ color: "var(--app-brand-gold-deep)" }}
          aria-hidden
        />
      </span>

      <h2
        className="text-lg font-semibold md:text-xl"
        style={{ color: "var(--app-text-primary)" }}
      >
        {title}
      </h2>
      <p
        className="mt-2 max-w-md text-sm leading-relaxed"
        style={{ color: "var(--app-text-secondary)" }}
      >
        {description}
      </p>

      <div className="mt-6 flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
        <button
          type="button"
          onClick={onImport}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors"
          style={{
            minHeight: 44,
            background: "linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%)",
            color: "#1a1505",
            boxShadow: "0 0 22px rgba(197,160,89,0.22)",
          }}
        >
          <FileText className="h-4 w-4" aria-hidden />
          Importer un fichier
        </button>
        <button
          type="button"
          onClick={onConnect}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors"
          style={{
            minHeight: 44,
            border: "1px solid var(--app-border-strong)",
            backgroundColor: "var(--app-card-bg)",
            color: "var(--app-text-primary)",
          }}
        >
          <Plug className="h-4 w-4" aria-hidden />
          Connecter une source
        </button>
        <button
          type="button"
          onClick={onManualEntry}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm transition-colors"
          style={{
            minHeight: 44,
            color: "var(--app-text-secondary)",
          }}
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden />
          Saisie manuelle
        </button>
      </div>
    </section>
  );
}
