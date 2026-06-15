// File: components/analysis/AnalysisDetailView.tsx
// Role: assemble la page /analysis (et /analysis/[id]) avec dashboard premium, dossiers, upload et debug.
"use client";

import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  FileText,
  Bot,
  Folder,
  LayoutDashboard,
  Lock,
  LogOut,
  Pencil,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  RefreshCcw,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  UserCircle2
} from "lucide-react";
import { SimulationToggleButton } from "@/components/simulation/SimulationWidget";
import { downloadFinancialReport } from "@/lib/reports/downloadFinancialReport";
import type { DashboardTestTabId } from "@/components/dashboard/navigation/DashboardFinancialTestMenu";
import { DashboardFinancialTestContent } from "@/components/dashboard/navigation/DashboardFinancialTestContent";
import { CreateDashboardModal } from "@/components/dashboard/widgets/CreateDashboardModal";
import { useUserDashboards } from "@/hooks/useUserDashboards";
import { clearLocalAnalysisHint, setLocalAnalysisHint } from "@/lib/analysis/analysisAvailability";
import {
  DEFAULT_FOLDER_NAME,
  getKnownFolderNames,
  registerKnownFolderName,
  removeKnownFolderName,
  renameKnownFolderName
} from "@/lib/folders/folderRegistry";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { useDelayedFlag } from "@/lib/ui/useDelayedFlag";
import {
  buildSyntheseYearOptions,
  filterAnalysesByYear,
  SYNTHESIS_CURRENT_YEAR_KEY
} from "@/lib/synthese/synthesePeriod";
import {
  deleteUserAnalysisById,
  deleteUserFolderAnalyses,
  getUserAnalysisById,
  listUserAnalyses,
  renameUserFolder,
  saveAnalysisDraft
} from "@/services/analysisStore";
import { findPreviousAnalysisByFiscalYear } from "@/services/analysisHistory";
import {
  createUserFolder,
  deleteUserFoldersByName,
  listUserFolders,
  renameUserFoldersByName
} from "@/services/folderStore";
import { firebaseAuthGateway } from "@/services/auth";
import { persistPendingAnalysisForUser } from "@/services/pendingAnalysisSync";
import { getUserProfile } from "@/services/userProfileStore";
import { useTemporality } from "@/lib/temporality/temporalityContext";
import {
  useCockpitReadScopeId,
  useCompanyScopeReady,
  useEffectiveCompanyId,
} from "@/hooks/useEffectiveCompanyId";
import { VyzorLoader } from "@/components/ui/VyzorLoader";
import { CockpitEmptyState } from "@/components/analysis/CockpitEmptyState";
import { recomputeKpisForPeriod } from "@/lib/temporality/recomputeKpisForPeriod";
import { computePreviousPeriod } from "@/lib/temporality/computePreviousPeriod";
import { computeAvailableRange, shouldShowTemporalityBar } from "@/lib/temporality/availableRange";
import { TemporalityBar } from "@/components/temporality/TemporalityBar";
import { StaticYearBar } from "@/components/temporality/StaticYearBar";
import { ComparisonModeToggle } from "@/components/kpi/ComparisonModeToggle";
import { ActiveSourceBadge } from "@/components/source/ActiveSourceBadge";
import { useActiveDataSource } from "@/hooks/useActiveDataSource";
import { useSourceScopedYear } from "@/hooks/useSourceScopedYear";
import {
  filterAnalysesBySource,
  resolveCurrentAnalysisForSource
} from "@/lib/source/resolveSourceAnalyses";
import type { AnalysisDraft, AnalysisRecord } from "@/types/analysis";
import type { AuthenticatedUser } from "@/types/auth";
import {
  consumeSearchTarget,
  routeMatchesPath,
  SEARCH_NAVIGATE_EVENT,
  scrollToSearchTarget,
  type SearchNavigationTarget,
  type SearchRoute
} from "@/lib/search/globalSearch";
import {
  readSidebarCollapsedPreference,
  writeSidebarCollapsedPreference
} from "@/lib/ui/sidebarPreference";
import {
  DashboardReportModal,
  type DashboardOption,
} from "@/components/dashboard/DashboardReportModal";
import { useBridgeStatus } from "@/lib/banking/useBridgeStatus";
import { computeShowTresorerie } from "@/lib/banking/disponibilitesOverride";
import { useConnectorVisibility } from "@/lib/hooks/useConnectorVisibility";

type AnalysisDetailViewProps = {
  analysisId?: string;
  viewMode?: "analysis" | "documents";
};

type FolderFileItem = {
  analysisId: string;
  folderName: string;
  name: string;
  createdAt: string;
};

type FolderDialogMode = "create" | "rename" | "delete" | null;

const ACCEPTED_EXTENSIONS = [".xlsx", ".xls", ".csv", ".pdf"];
const DEFAULT_ANALYSIS_TAB: DashboardTestTabId = "creation-valeur";

export function AnalysisDetailView({ analysisId, viewMode = "analysis" }: AnalysisDetailViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentCalendarYear = new Date().getFullYear();
  const isDocumentsView = viewMode === "documents";

  // Brief 09/06/2026 : depuis la sidebar (sous-menu Tableau de bord visible
  // partout), un clic sur "Création de valeur" / "Investissement" / etc.
  // depuis n'importe quelle page navigue vers `/analysis?tab=<id>`. On lit
  // ici le param et on l'applique sur le state local au montage.
  const initialTabFromQuery = searchParams.get("tab");

  // ── Focus KPI depuis l'assistant IA ────────────────────────────────────
  // Quand on arrive avec `?focusKpi=<kpiId>` (clic sur "Voir le détail" dans
  // la carte de réponse de l'IA), on scroll vers la card KPI correspondante
  // (data-kpi-id) et on applique un halo doré pulsé ~2 s. Le query param est
  // nettoyé après animation pour ne pas re-trigger au reload.
  // Edge cases :
  //   - kpiId absent du DOM (KPI hors page actuelle / lazy mount) → no-op
  //     silencieux, l'utilisateur voit juste /analysis sans surprise.
  //   - reload avec le param toujours présent → re-trigger une fois puis
  //     nettoyage.
  useEffect(() => {
    // Mission 2 — priorité à `focusChart` (plus spécifique) sur `focusKpi`.
    // Si focusChart est présent → on cible `[data-chart-id="<id>"]`
    // (KpiEvolutionChart racine). Sinon fallback sur `[data-kpi-id="<id>"]`
    // (card KPI). Même animation `kpi-highlight-pulse`, même nettoyage URL
    // après 2 s.
    const focusChart = searchParams.get("focusChart");
    const focusKpi = searchParams.get("focusKpi");
    const targetId = focusChart ?? focusKpi;
    const targetSelector = focusChart
      ? `[data-chart-id="${CSS.escape(focusChart)}"]`
      : focusKpi
        ? `[data-kpi-id="${CSS.escape(focusKpi)}"]`
        : null;
    const cleanupParam = focusChart ? "focusChart" : "focusKpi";
    if (!targetId || !targetSelector) return;
    // Petit délai pour laisser le temps aux cards KPI / charts de monter
    // (fade-up, computations KPI sur l'analyse chargée).
    const mountTimer = setTimeout(() => {
      const element = document.querySelector(targetSelector);
      if (!element) return;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.classList.add("kpi-highlight-pulse");
      const cleanupTimer = setTimeout(() => {
        element.classList.remove("kpi-highlight-pulse");
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete(cleanupParam);
          window.history.replaceState({}, "", url.toString());
        } catch {
          // best-effort — pas critique si replaceState échoue.
        }
      }, 2000);
      // Stocker le cleanup secondaire sur l'élément pour qu'un unmount le
      // capture aussi (rare mais propre).
      (element as HTMLElement).dataset.kpiPulseCleanup = String(cleanupTimer);
    }, 300);
    return () => clearTimeout(mountTimer);
  }, [searchParams]);

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisRecord | null>(null);
  const [allAnalyses, setAllAnalyses] = useState<AnalysisRecord[]>([]);

  // Scope multi-tenant — déclaré tôt pour pouvoir être utilisé dans les
  // useEffect plus bas (loadDashboardData filtre par activeCompanyId).
  // Dossier effectif : dirigeant → sa company ; cabinet → dossier actif du store.
  const activeCompanyId = useEffectiveCompanyId();
  // Scope des LECTURES (analyses, dossiers) : firm_member sans dossier actif →
  // sentinel = aucune donnée (pas de fuite inter-dossiers). Cf. FIX_FIRM_SCOPE.
  const readScopeId = useCockpitReadScopeId();
  // Contexte « dossier actif » hydraté ? Sinon on affiche un loader (pas un
  // écran vide/noir) au 1er rendu, le temps de résoudre le dossier.
  const scopeReady = useCompanyScopeReady();

  // L'onglet Trésorerie n'apparaît que si LES TROIS conditions sont vraies :
  //   1. l'utilisateur a activé Bridge via le toggle de /documents
  //      (`activeBankingSource === "bridge"`, lu plus bas via useActiveDataSource).
  //   2. une connexion Bridge active existe (useBridgeStatus polle /status)
  //      OU l'analyse courante porte un bankingSummary (sync précédent attaché
  //      à cette analyse, même si la connexion vient d'être supprimée).
  //   3. (implicite) le toggle l'emporte sur les données en cache : un
  //      bankingSummary historique n'est plus rendu si l'utilisateur a
  //      explicitement désactivé sa source banque dans /documents.
  // L'expression finale est dérivée plus bas, après l'appel à
  // useActiveDataSource (qui est plus tardif dans la fonction).
  const bridgeStatus = useBridgeStatus();
  // Fallback summary : si l'analyse courante n'a pas de bankingSummary
  // attaché (cas typique : sync standalone effectué depuis Documents sans
  // analysisId), on récupère celui de banking_summaries/{userId} via le
  // status endpoint.
  const bankingSummary =
    analysis?.bankingSummary ?? bridgeStatus.status?.summary ?? null;

  // L'onglet principal "Création de valeur" est affiché par défaut sur /analysis.
  // Si `?tab=<id>` est passé dans l'URL (depuis la sidebar globale d'une
  // autre page), on initialise sur cet onglet — sinon on garde le défaut.
  const [activeDashboardTab, setActiveDashboardTab] = useState<DashboardTestTabId>(
    () => (initialTabFromQuery as DashboardTestTabId | null) ?? DEFAULT_ANALYSIS_TAB
  );

  // Sync le tab si le query param change (l'utilisateur reclique sur un
  // sous-item de la sidebar alors qu'il est déjà sur /analysis).
  useEffect(() => {
    if (initialTabFromQuery && initialTabFromQuery !== activeDashboardTab) {
      setActiveDashboardTab(initialTabFromQuery as DashboardTestTabId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTabFromQuery]);

  // Garde-fou onglet par défaut : arriver sur /analysis SANS ?tab= normalise
  // l'URL vers ?tab=creation-valeur (URL cohérente + onglet toujours
  // sélectionné, plus d'écran sans contenu). On ne touche pas /analysis/[id].
  useEffect(() => {
    if (isDocumentsView || analysisId) return;
    if (!initialTabFromQuery) {
      router.replace(`/analysis?tab=${DEFAULT_ANALYSIS_TAB}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTabFromQuery, isDocumentsView, analysisId]);
  // Phase 4 — modale "Nouveau tableau de bord" pour créer un dashboard custom.
  const [createDashboardOpen, setCreateDashboardOpen] = useState(false);
  // Modale "Télécharger le rapport" — choix synthèse vs sélection multi-tableaux.
  const [dashboardReportOpen, setDashboardReportOpen] = useState(false);
  // Phase 4 — liste des dashboards custom de l'utilisateur (CRUD Firestore).
  const userDashboards = useUserDashboards(user?.uid ?? null);
  // L'année du dashboard est gérée par useSourceScopedYear (déclaré plus bas,
  // après dashboardYearOptions) : scoping par source + mémorisation durable.
  // currentFolder = sous-sélection locale dans la vue Documents (liste des
  // fichiers d'un dossier). Distinct de `activeFecFolderName` (Firestore) qui
  // est l'éventuel folder utilisé comme source active du dashboard. Initialisé
  // à DEFAULT — sera resync'é depuis useActiveDataSource si une source FEC est
  // active (cf. effet ci-dessous).
  const [currentFolder, setCurrentFolder] = useState<string>(DEFAULT_FOLDER_NAME);
  const [knownFolders, setKnownFolders] = useState<string[]>(() => getKnownFolderNames());
  const [greetingName, setGreetingName] = useState("Utilisateur");
  const [companyName, setCompanyName] = useState("Vyzor");
  // Brief 09/06/2026 — state d'édition lifté : pilote tous les
  // CustomizableDashboards des onglets (Création de valeur, Investissement,
  // etc.) via `controlledIsEditing`. Le bouton "Personnaliser" du AppHeader
  // est désormais l'UNIQUE point d'entrée pour toggler l'édition (le
  // doublon interne `DashboardActions` est masqué via `hideHeaderTitle`).
  const [headerEditing, setHeaderEditing] = useState(false);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  // Loader visible uniquement si le chargement dépasse 400 ms (cf. hook).
  const showAnalysisLoader = useDelayedFlag(loadingAnalysis);
  const [uploading, setUploading] = useState(false);
  const [folderActionName, setFolderActionName] = useState<string | null>(null);
  const [folderDialogMode, setFolderDialogMode] = useState<FolderDialogMode>(null);
  const [folderDialogName, setFolderDialogName] = useState("");
  const [folderDialogTargetName, setFolderDialogTargetName] = useState<string | null>(null);
  const [folderDialogSubmitting, setFolderDialogSubmitting] = useState(false);
  // Etat de selection multiple pour la suppression groupee de fichiers sources.
  const [selectedSourceFileKeys, setSelectedSourceFileKeys] = useState<string[]>([]);
  // Etat de confirmation pour la suppression de fichiers (simple ou multiple).
  const [pendingSourceFilesDeletion, setPendingSourceFilesDeletion] = useState<FolderFileItem[]>([]);
  const [sourceFilesDeletionSubmitting, setSourceFilesDeletionSubmitting] = useState(false);
  const [fileActionKey, setFileActionKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isSidebarPreferenceReady, setIsSidebarPreferenceReady] = useState(false);
  const [pendingSearchTarget, setPendingSearchTarget] = useState<SearchNavigationTarget | null>(null);

  useEffect(() => {
    // Les messages de succes sont temporaires pour eviter d'encombrer l'ecran.
    if (!infoMessage) {
      return;
    }
    const timeout = window.setTimeout(() => setInfoMessage(null), 2600);
    return () => window.clearTimeout(timeout);
  }, [infoMessage]);

  useEffect(() => {
    setIsSidebarCollapsed(readSidebarCollapsedPreference());
    setIsSidebarPreferenceReady(true);
  }, []);

  useEffect(() => {
    if (!isSidebarPreferenceReady) {
      return;
    }
    writeSidebarCollapsedPreference(isSidebarCollapsed);
  }, [isSidebarCollapsed, isSidebarPreferenceReady]);

  useEffect(() => {
    const unsubscribe = firebaseAuthGateway.subscribe((nextUser) => {
      if (!nextUser) {
        setUser(null);
        setLoadingAuth(false);
        router.replace("/login");
        return;
      }

      if (!nextUser.emailVerified) {
        void firebaseAuthGateway.signOut();
        setUser(null);
        setLoadingAuth(false);
        router.replace("/login");
        return;
      }

      setUser(nextUser);
      setLoadingAuth(false);
    });

    return unsubscribe;
  }, [router]);

  // Source active globale (Firestore via useActiveDataSource). Si l'URL ne
  // pointe pas explicitement sur une analyse (analysisId dans la prop), on
  // résout l'analyse à afficher en filtrant la liste par
  // `activeAccountingSource` (et `activeFecFolderName` si FEC).
  const { activeAccountingSource, activeFecFolderName, activeBankingSource } = useActiveDataSource({
    analyses: allAnalyses,
    companyId: activeCompanyId,
  });

  // Onglet Trésorerie : visible UNIQUEMENT si l'utilisateur a activé Bridge
  // via le toggle de /documents. Le toggle l'emporte sur le cache : un
  // bankingSummary historique attaché à une analyse passée n'est plus
  // exploité quand l'utilisateur a désactivé sa source banque (cf. brief
  // data-sources : "désactiver Bridge masque l'onglet Trésorerie").
  //
  // FEAT_CASH_FLOW_TFT (Volet B) — la page Trésorerie Bridge est aussi gatée
  // par le feature flag `BRIDGE_VISIBLE` côté serveur. Tant que l'accès beta
  // Bridge n'est pas négocié, le flag reste à false et la page reste masquée
  // même pour une session legacy. Pour activer : `BRIDGE_VISIBLE=true` dans
  // l'env serveur (Vercel / .env) — cf. services/integrations/connectorVisibility.ts.
  const connectorVisibility = useConnectorVisibility();
  const showTresorerie = computeShowTresorerie({
    activeBankingSource,
    bridgeConnected: Boolean(bridgeStatus.status?.connected),
    hasBankingSummary: bankingSummary !== null,
    bridgeFeatureEnabled: connectorVisibility.isVisible("bridge"),
  });

  // Sync currentFolder local avec l'éventuel folder FEC actif.
  useEffect(() => {
    if (activeAccountingSource === "fec" && activeFecFolderName) {
      setCurrentFolder(activeFecFolderName);
    }
  }, [activeAccountingSource, activeFecFolderName]);

  useEffect(() => {
    if (!user) {
      return;
    }

    // Priorité 1 : l'analysisId explicite venant de l'URL (/analysis/{id}).
    // Priorité 2 : on laisse loadDashboardData résoudre via la source active
    // (filtrage par provider + folder dans le matcher).
    void loadDashboardData(user, analysisId ?? undefined);
    // Recharge quand le dossier cabinet actif change (mode firm_member).
  }, [user, analysisId, activeAccountingSource, activeFecFolderName, activeCompanyId, readScopeId]);

  useEffect(() => {
    if (currentFolder.trim()) {
      // On enregistre le folder dans le registre local (apparaît dans les
      // menus de déplacement). L'activation comme source FEC se fait via
      // le toggle binaire de /documents (cf. useActiveDataSource).
      setKnownFolders(registerKnownFolderName(currentFolder));
    }
  }, [currentFolder]);

  useEffect(() => {
    // Les dossiers deja utilises dans l'historique sont memorises localement
    // pour permettre de jongler entre plusieurs dossiers, meme avant nouvel upload.
    if (!allAnalyses.length) {
      return;
    }

    allAnalyses.forEach((item) => registerKnownFolderName(item.folderName));
    setKnownFolders(getKnownFolderNames());
  }, [allAnalyses]);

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

  // Analyses de la SOURCE ACTIVE uniquement — aligné sur /synthese (filtre
  // unifié partagé filterAnalysesBySource). Le DASHBOARD (KPI + badge de
  // source) doit refléter la source active réelle (Pennylane si Pennylane est
  // actif), pas la dernière analyse uploadée. Les listes de fichiers/dossiers
  // ci-dessous restent, elles, basées sur `allAnalyses` (gestion documentaire).
  const sourceAnalyses = useMemo(
    () =>
      activeAccountingSource
        ? filterAnalysesBySource(allAnalyses, activeAccountingSource, activeFecFolderName)
        : [],
    [allAnalyses, activeAccountingSource, activeFecFolderName]
  );

  // Règle 1 (cf. FIX_ANNEE_PAR_SOURCE) — années du sélecteur = celles de la
  // source active uniquement.
  const dashboardYearOptions = useMemo(
    () => buildSyntheseYearOptions(sourceAnalyses, currentCalendarYear),
    [sourceAnalyses, currentCalendarYear]
  );

  // Exercice sélectionné : scoping PAR SOURCE + mémorisé durablement (partagé
  // avec /synthese). Restaure l'année de la source au changement de source,
  // recale sur la plus récente si absente. Le sélecteur d'exercice n'est affiché
  // que pour les sources statiques (Documents) ; pour Pennylane, c'est la
  // TemporalityBar qui pilote la période → l'année est sans objet mais reste
  // mémorisée par source sans interférence.
  const [selectedDashboardYear, setSelectedDashboardYear] = useSourceScopedYear(
    activeAccountingSource,
    dashboardYearOptions
  );

  // Liasse du dashboard, filtrée par source + année sélectionnée.
  const sourceAnalysesByYear = useMemo(
    () => filterAnalysesByYear(sourceAnalyses, selectedDashboardYear, currentCalendarYear),
    [sourceAnalyses, selectedDashboardYear, currentCalendarYear]
  );

  // Filtrage par année sur TOUTES les analyses — conservé pour la gestion
  // documentaire (liste de fichiers par dossier), indépendante de la source.
  const analysesFilteredByYear = useMemo(
    () => filterAnalysesByYear(allAnalyses, selectedDashboardYear, currentCalendarYear),
    [allAnalyses, selectedDashboardYear, currentCalendarYear]
  );

  const analysesInCurrentFolder = useMemo(
    () =>
      analysesFilteredByYear.filter(
        (item) => normalizeFolderName(item.folderName) === normalizeFolderName(currentFolder)
      ),
    [analysesFilteredByYear, currentFolder]
  );

  const hasNoAnalysisForSelectedYear = allAnalyses.length > 0 && analysesFilteredByYear.length === 0;
  const previousAnalysis = useMemo(
    () =>
      analysis
        ? findPreviousAnalysisByFiscalYear({
            analyses: allAnalyses,
            currentAnalysis: analysis,
            preferSameFolder: true
          })
        : null,
    [allAnalyses, analysis]
  );

  // Filtre temporel global : si l'analyse possède du dailyAccounting (source dynamique
  // Pennylane), on recalcule les KPI flow (CA, VA, EBITDA, charges…) sur la période
  // sélectionnée par la TemporalityBar. Les KPI bilan (BFR, dispo, total_cp…) restent
  // ceux du snapshot car ils sont à un instant T.
  // Source statique (PDF) : recomputeKpisForPeriod renvoie l'annuel inchangé.
  const temporality = useTemporality();

  // Sprint C — quand l'user firm_member switche de dossier via CompanySelector,
  // loadDashboardData se rejoue déjà via la dépendance `activeCompanyId` du
  // useEffect principal. Ce useEffect post-load gère l'edge case "le dossier
  // actif n'a aucune analyse" en affichant un message clair plutôt qu'un
  // cockpit vide ambigu.
  useEffect(() => {
    if (!activeCompanyId) return;
    if (allAnalyses.length === 0 && !loadingAnalysis) {
      setAnalysis(null);
      setInfoMessage("Ce dossier n'a pas encore d'analyse financière.");
    } else {
      setInfoMessage(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanyId, allAnalyses]);

  const effectiveAnalysis = useMemo(() => {
    if (!analysis) return null;
    return recomputeKpisForPeriod(analysis, temporality.periodStart, temporality.periodEnd);
  }, [analysis, temporality.periodStart, temporality.periodEnd]);

  // KPIs de la période ANTÉRIEURE de même durée — pour la variation
  // +/-X% sur les cartes de chaque onglet du tableau de bord.
  const previousPeriodKpis = useMemo(() => {
    if (!analysis) return null;
    if (!shouldShowTemporalityBar(analysis)) return null;
    const prev = computePreviousPeriod(temporality.periodStart, temporality.periodEnd);
    if (!prev) return null;
    return recomputeKpisForPeriod(analysis, prev.periodStart, prev.periodEnd).kpis;
  }, [analysis, temporality.periodStart, temporality.periodEnd]);

  useEffect(() => {
    if (!pendingSearchTarget) {
      return;
    }

    const currentRoute: SearchRoute = isDocumentsView ? "/documents" : "/analysis";
    if (!routeMatchesPath(currentRoute, pendingSearchTarget.route)) {
      return;
    }

    // Si la recherche cible un onglet d'analyse, on l'ouvre avant d'appliquer le scroll.
    if (!isDocumentsView && pendingSearchTarget.section) {
      const targetTab =
        pendingSearchTarget.section === "cockpit"
          ? DEFAULT_ANALYSIS_TAB
          : (pendingSearchTarget.section as DashboardTestTabId);
      if (targetTab !== activeDashboardTab) {
        selectDashboardTab(targetTab);
        return;
      }
    }

    if (!pendingSearchTarget.refId) {
      setPendingSearchTarget(null);
      return;
    }

    void scrollToSearchTarget(pendingSearchTarget.refId, pendingSearchTarget.query).finally(() => {
      setPendingSearchTarget(null);
    });
  }, [pendingSearchTarget, isDocumentsView, activeDashboardTab, analysis?.id, loadingAnalysis]);

  // Le recalage de l'année (valeur valide quand la liste d'options change) est
  // désormais géré par useSourceScopedYear (Règle 2) — plus d'effet local ici.

  // ── Sélection de la liasse du DASHBOARD (vue /analysis) ──────────────────
  // Alignée sur /synthese : filtrée par SOURCE active + année sélectionnée. Le
  // badge de source et les KPI reflètent ainsi la source réelle (Pennylane,
  // Documents…), pas la dernière analyse uploadée. Le changement de source
  // (sélecteur header) se propage ici via `activeAccountingSource`.
  useEffect(() => {
    if (isDocumentsView) return; // la vue Documents garde sa logique par dossier
    if (analysisId) return; // /analysis/[id] : analyse explicite, ne pas écraser
    if (!allAnalyses.length) return;
    if (!activeAccountingSource) return; // source pas encore résolue (évite un flash)
    const resolved = resolveCurrentAnalysisForSource(
      sourceAnalysesByYear,
      activeAccountingSource,
      activeFecFolderName
    );
    setAnalysis((prev) => (prev && resolved && prev.id === resolved.id ? prev : resolved));
  }, [
    isDocumentsView,
    analysisId,
    allAnalyses,
    activeAccountingSource,
    activeFecFolderName,
    sourceAnalysesByYear
  ]);

  // ── Sélection par DOSSIER (vue Documents uniquement) ─────────────────────
  // Logique historique conservée pour la vue documentaire (navigation par
  // dossier). N'intervient PAS sur /analysis (gérée par l'effet source ci-dessus).
  useEffect(() => {
    if (!isDocumentsView) return;
    if (!allAnalyses.length) {
      return;
    }

    if (!analysesFilteredByYear.length) {
      setAnalysis(null);
      return;
    }

    if (!analysis) {
      if (analysesInCurrentFolder.length) {
        setAnalysis(analysesInCurrentFolder[0]);
        return;
      }
      // Aucune analyse dans le dossier actif → on adopte la première analyse disponible
      // ET on bascule sur son dossier (sinon le check de folder ci-dessous nullifierait
      // l'analyse au prochain render, créant une boucle setAnalysis(null) ↔ setAnalysis(...)).
      const fallback = analysesFilteredByYear[0]!;
      setAnalysis(fallback);
      if (normalizeFolderName(fallback.folderName) !== normalizeFolderName(currentFolder)) {
        setCurrentFolder(fallback.folderName);
      }
      return;
    }

    const analysisStillInSelectedYear = analysesFilteredByYear.some((item) => item.id === analysis.id);
    if (!analysisStillInSelectedYear) {
      const fallback = analysesInCurrentFolder[0] ?? analysesFilteredByYear[0] ?? null;
      setAnalysis(fallback);
      if (fallback && normalizeFolderName(fallback.folderName) !== normalizeFolderName(currentFolder)) {
        setCurrentFolder(fallback.folderName);
      }
      return;
    }

    // Folder mismatch : si le dossier actif ne contient pas l'analyse, on switch
    // le dossier au lieu de nullifier l'analyse (sinon oscillation).
    if (normalizeFolderName(analysis.folderName) !== normalizeFolderName(currentFolder)) {
      if (analysesInCurrentFolder.length) {
        setAnalysis(analysesInCurrentFolder[0]);
      } else {
        setCurrentFolder(analysis.folderName);
      }
    }
  }, [analysis, analysesFilteredByYear, analysesInCurrentFolder, allAnalyses, currentFolder]);

  // NB : l'onglet n'est PLUS réinitialisé au changement d'analyse/source.
  // L'URL `?tab=` est la source de vérité (mise à jour à chaque sélection
  // d'onglet via `selectDashboardTab`) et l'effet de sync `initialTabFromQuery`
  // ci-dessus suffit. Réinitialiser ici sur `analysis?.id` remettait l'onglet
  // sur « Création de valeur » dès qu'on changeait de source (bug corrigé).

  const folderNames = useMemo(() => {
    const set = new Set<string>();
    allAnalyses.forEach((item) => set.add(normalizeFolderName(item.folderName)));
    knownFolders.forEach((folderName) => set.add(normalizeFolderName(folderName)));
    set.add(normalizeFolderName(currentFolder));
    return Array.from(set).sort((left, right) => left.localeCompare(right, "fr"));
  }, [allAnalyses, currentFolder, knownFolders]);

  const sourceFiles = useMemo<FolderFileItem[]>(() => {
    const allFiles: FolderFileItem[] = [];
    analysesInCurrentFolder
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .forEach((item) => {
        item.sourceFiles.forEach((file) => {
          allFiles.push({
            analysisId: item.id,
            folderName: normalizeFolderName(item.folderName),
            name: file.name,
            createdAt: item.createdAt
          });
        });
      });

    return allFiles;
  }, [analysesInCurrentFolder]);

  const selectedSourceFiles = useMemo(
    () => sourceFiles.filter((file) => selectedSourceFileKeys.includes(buildSourceFileKey(file))),
    [sourceFiles, selectedSourceFileKeys]
  );

  useEffect(() => {
    // Nettoie la selection quand on change de dossier/source pour eviter des suppressions hors contexte.
    const availableKeys = new Set(sourceFiles.map((file) => buildSourceFileKey(file)));
    setSelectedSourceFileKeys((current) => current.filter((key) => availableKeys.has(key)));
  }, [sourceFiles]);

  const folderDialogAnalysesCount = useMemo(() => {
    if (!folderDialogTargetName) {
      return 0;
    }
    return allAnalyses.filter((analysisItem) =>
      isSameFolderName(analysisItem.folderName, folderDialogTargetName)
    ).length;
  }, [allAnalyses, folderDialogTargetName]);

  const pendingSourceFilesDeletionAnalysesCount = useMemo(
    () => new Set(pendingSourceFilesDeletion.map((file) => file.analysisId)).size,
    [pendingSourceFilesDeletion]
  );

  async function loadDashboardData(currentUser: AuthenticatedUser, targetAnalysisId?: string) {
    setLoadingAnalysis(true);
    setErrorMessage(null);

    try {
      // Persiste en base une éventuelle analyse locale créée avant inscription.
      // Ce raccord empêche l'utilisateur de tomber sur un dashboard vide après connexion.
      try {
        await persistPendingAnalysisForUser(currentUser.uid);
      } catch {
        // Non bloquant: on garde le chargement des analyses déjà persistées.
      }

      const [history, profile, persistedFolders] = await Promise.all([
        listUserAnalyses(currentUser.uid, undefined, readScopeId),
        getUserProfile(currentUser.uid),
        listUserFolders(currentUser.uid, readScopeId)
      ]);

      setAllAnalyses(history);
      setGreetingName(resolveFirstName(currentUser, profile?.firstName));
      setCompanyName(profile?.companyName?.trim() || "Vyzor");
      const persistedFolderNames = persistedFolders.map((folder) => normalizeFolderName(folder.name));
      persistedFolderNames.forEach((folderName) => registerKnownFolderName(folderName));
      setKnownFolders(getKnownFolderNames());

      if (!history.length) {
        // Aucun historique: on retire l'indicateur local d'existence d'analyses.
        // Pas de bandeau d'erreur rouge ici : l'état vide est rendu par
        // <CockpitEmptyState> (même bloc que la Synthèse).
        clearLocalAnalysisHint();
        setAnalysis(null);
        setCurrentFolder(persistedFolderNames[0] ?? DEFAULT_FOLDER_NAME);
        return;
      }

      // Historique present: on force l'indicateur local pour harmoniser /dashboard.
      setLocalAnalysisHint(true);

      let selected: AnalysisRecord | null = null;
      if (targetAnalysisId) {
        selected = history.find((item) => item.id === targetAnalysisId) ?? null;
        if (!selected) {
          const fetched = await getUserAnalysisById(currentUser.uid, targetAnalysisId);
          selected = fetched;
        }
      }

      // Pas d'analyse ciblée par l'URL : on utilise la source active globale
      // (Firestore via useActiveDataSource) pour choisir la liasse à afficher.
      // Le helper `resolveCurrentAnalysisForSource` est testé unitairement.
      if (!selected && activeAccountingSource) {
        selected = resolveCurrentAnalysisForSource(
          history,
          activeAccountingSource,
          activeFecFolderName
        );
      }

      // Fallback : seulement s'il n'y a PAS de source active (état transitoire
      // avant résolution Firestore). Si une source est active mais sans analyse
      // résolue, on laisse null — l'effet de sélection source-scoped (vue
      // /analysis) gérera l'état, sans afficher par erreur une analyse d'une
      // autre source (ex. la dernière uploadée Documents alors que Pennylane est
      // actif → badge faux).
      if (!selected && !activeAccountingSource) {
        selected = history[0] ?? null;
      }

      setAnalysis(selected);
      if (selected) {
        setCurrentFolder(normalizeFolderName(selected.folderName));
      }
      // Note: on n'écrit PLUS dans le localStorage legacy "active folder" —
      // l'écriture Firestore se fait explicitement via le toggle binaire de
      // /documents (cf. useActiveDataSource).
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Erreur inattendue pendant le chargement."
      );
    } finally {
      setLoadingAnalysis(false);
    }
  }

  async function handleUploadFiles(files: File[], force = false, replace = false) {
    if (!user || !files.length) {
      return;
    }

    const folderName = currentFolder.trim() || DEFAULT_FOLDER_NAME;
    registerKnownFolderName(folderName);

    setUploading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      // Garantit la persistance du dossier en base avant la creation d'analyse.
      await createUserFolder(user.uid, folderName, activeCompanyId);

      const formData = new FormData();
      formData.append("userId", user.uid);
      formData.append("folderName", folderName);
      formData.append("source", "analysis");
      if (force) formData.append("force", "true");
      if (replace) formData.append("replace", "true");
      files.forEach((file) => formData.append("files", file));

      // D1 — /api/analyses exige le Bearer token (userId dérivé du token).
      const idToken = await firebaseAuthGateway.getIdToken();
      const response = await fetch("/api/analyses", {
        method: "POST",
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
        body: formData
      });

      const payload = (await response.json()) as {
        analysisDraft?: AnalysisDraft;
        error?: string;
        reason?: string;
        detectedType?: string;
        detail?: string;
        existingAnalysisId?: string;
        existingAnalysisName?: string;
        existingAnalysisDate?: string;
      };

      // 409 = doublon (contenu déjà analysé) → proposer le remplacement.
      if (response.status === 409 && payload.error === "duplicate_document") {
        setUploading(false);
        const existingDate = payload.existingAnalysisDate
          ? new Date(payload.existingAnalysisDate).toLocaleDateString("fr-FR")
          : "une date inconnue";
        const confirmed = window.confirm(
          `Ce fichier a déjà été analysé le ${existingDate} sous le nom « ${payload.existingAnalysisName ?? "Analyse"} ».\n\n` +
            "Remplacer l'analyse existante ? Elle sera recalculée et écrasée (pas de doublon)."
        );
        if (confirmed) {
          try {
            if (payload.existingAnalysisId) {
              await deleteUserAnalysisById(user.uid, payload.existingAnalysisId);
            }
          } catch (err) {
            console.warn("[analysis] suppression de l'analyse existante (remplacement) échouée", err);
          }
          await handleUploadFiles(files, false, true);
        }
        return;
      }

      // 422 = document non conforme → proposer le forçage via confirmation.
      if (response.status === 422 && payload.error === "document_not_conform") {
        setUploading(false);
        const confirmed = window.confirm(
          `${payload.reason ?? "Ce document ne semble pas être des comptes sociaux réels."}\n\nAnalyser quand même ? Les KPI pourraient être faussés.`
        );
        if (confirmed) {
          await handleUploadFiles(files, true);
        }
        return;
      }

      if (!response.ok || !payload.analysisDraft) {
        throw new Error(payload.detail ?? payload.error ?? "Le traitement du fichier a échoué.");
      }

      const saved = await saveAnalysisDraft(payload.analysisDraft);
      setAllAnalyses((current) => [saved, ...current]);
      setLocalAnalysisHint(true);
      setCurrentFolder(normalizeFolderName(saved.folderName));
      setKnownFolders(registerKnownFolderName(saved.folderName));
      setAnalysis(saved);
      setInfoMessage("Fichier traité avec succès. Dashboard mis à jour.");
      router.replace("/analysis");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Erreur inattendue pendant l'ajout du fichier.");
    } finally {
      setUploading(false);
    }
  }

  function handleNewFolder() {
    // Ouvre une modale applicative au lieu d'un prompt navigateur.
    setFolderDialogMode("create");
    setFolderDialogTargetName(null);
    setFolderDialogName(buildNextFolderName(folderNames));
  }

  function openRenameFolderDialog(folderName: string) {
    setFolderDialogMode("rename");
    setFolderDialogTargetName(folderName);
    setFolderDialogName(folderName);
  }

  function openDeleteFolderDialog(folderName: string) {
    setFolderDialogMode("delete");
    setFolderDialogTargetName(folderName);
    setFolderDialogName(folderName);
  }

  async function handleSubmitFolderDialog() {
    if (!user || !folderDialogMode) {
      return;
    }

    const normalizedInputName = normalizeFolderName(folderDialogName);
    const targetFolderName = folderDialogTargetName ? normalizeFolderName(folderDialogTargetName) : null;

    if (!normalizedInputName) {
      setErrorMessage("Le nom du dossier est requis.");
      return;
    }

    if (folderDialogMode !== "delete" && !targetFolderName) {
      const alreadyExists = folderNames.some((knownFolderName) =>
        isSameFolderName(knownFolderName, normalizedInputName)
      );
      if (alreadyExists) {
        setErrorMessage("Un dossier avec ce nom existe déjà.");
        return;
      }
    }

    if (folderDialogMode === "rename" && targetFolderName) {
      const alreadyExists = folderNames.some(
        (knownFolderName) =>
          !isSameFolderName(knownFolderName, targetFolderName) &&
          isSameFolderName(knownFolderName, normalizedInputName)
      );
      if (alreadyExists) {
        setErrorMessage("Un dossier avec ce nom existe déjà.");
        return;
      }
    }

    setFolderActionName(targetFolderName ?? normalizedInputName);
    setFolderDialogSubmitting(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      if (folderDialogMode === "create") {
        await createUserFolder(user.uid, normalizedInputName, activeCompanyId);
        setCurrentFolder(normalizedInputName);
        setKnownFolders(registerKnownFolderName(normalizedInputName));
        setInfoMessage(`Dossier créé et actif : ${normalizedInputName}`);
      }

      if (folderDialogMode === "rename" && targetFolderName) {
        const movedAnalyses = await renameUserFolder(user.uid, targetFolderName, normalizedInputName);
        await renameUserFoldersByName(user.uid, targetFolderName, normalizedInputName, activeCompanyId);

        const remainingAnalyses = allAnalyses.filter(
          (analysisItem) => !isSameFolderName(analysisItem.folderName, targetFolderName)
        );
        const nextAnalyses = [...movedAnalyses, ...remainingAnalyses].sort((left, right) =>
          right.createdAt.localeCompare(left.createdAt)
        );
        setAllAnalyses(nextAnalyses);
        setKnownFolders(renameKnownFolderName(targetFolderName, normalizedInputName));

        if (isSameFolderName(currentFolder, targetFolderName)) {
          setCurrentFolder(normalizedInputName);
        }

        if (analysis && isSameFolderName(analysis.folderName, targetFolderName)) {
          setAnalysis(movedAnalyses[0] ?? null);
        }

        setInfoMessage(`Dossier renommé : ${targetFolderName} -> ${normalizedInputName}`);
      }

      if (folderDialogMode === "delete" && targetFolderName) {
        const deletedCount = await deleteUserFolderAnalyses(user.uid, targetFolderName);
        await deleteUserFoldersByName(user.uid, targetFolderName, activeCompanyId);

        const remainingAnalyses = allAnalyses.filter(
          (analysisItem) => !isSameFolderName(analysisItem.folderName, targetFolderName)
        );
        const remainingKnownFolders = removeKnownFolderName(targetFolderName);

        setAllAnalyses(remainingAnalyses);
        setKnownFolders(remainingKnownFolders);

        const fallbackFolderName = resolveNextFolderName(
          remainingAnalyses,
          remainingKnownFolders,
          currentFolder,
          targetFolderName
        );
        if (fallbackFolderName) {
          setCurrentFolder(fallbackFolderName);
        }

        if (analysis && isSameFolderName(analysis.folderName, targetFolderName)) {
          setAnalysis(null);
        }

        if (deletedCount > 0) {
          setInfoMessage(`Dossier supprimé : ${targetFolderName} (${deletedCount} analyses).`);
        } else {
          setInfoMessage(`Dossier vide supprimé : ${targetFolderName}.`);
        }
      }

      closeFolderDialog();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Opération dossier impossible."
      );
    } finally {
      setFolderDialogSubmitting(false);
      setFolderActionName(null);
    }
  }

  function closeFolderDialog() {
    setFolderDialogMode(null);
    setFolderDialogTargetName(null);
    setFolderDialogName("");
    setFolderDialogSubmitting(false);
  }

  function toggleSourceFileSelection(file: FolderFileItem) {
    const key = buildSourceFileKey(file);
    setSelectedSourceFileKeys((current) =>
      current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key]
    );
  }

  function toggleSelectAllSourceFiles() {
    if (selectedSourceFileKeys.length === sourceFiles.length) {
      setSelectedSourceFileKeys([]);
      return;
    }
    setSelectedSourceFileKeys(sourceFiles.map((file) => buildSourceFileKey(file)));
  }

  function requestSourceFilesDeletion(files: FolderFileItem[]) {
    if (!files.length) {
      return;
    }
    // Affiche une confirmation explicite avant toute suppression de donnees.
    setPendingSourceFilesDeletion(files);
    setErrorMessage(null);
    setInfoMessage(null);
  }

  function closeSourceFilesDeletionDialog() {
    setPendingSourceFilesDeletion([]);
    setSourceFilesDeletionSubmitting(false);
  }

  async function confirmSourceFilesDeletion() {
    if (!user || !pendingSourceFilesDeletion.length) {
      return;
    }

    // Deduplication par analyse: plusieurs fichiers peuvent appartenir au meme lot d'analyse.
    const analysisIdsToDelete = Array.from(
      new Set(pendingSourceFilesDeletion.map((file) => file.analysisId))
    );

    setSourceFilesDeletionSubmitting(true);
    setFileActionKey(analysisIdsToDelete.length === 1 ? analysisIdsToDelete[0] : null);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      const deletedAnalysisIds: string[] = [];
      for (const analysisIdToDelete of analysisIdsToDelete) {
        const deleted = await deleteUserAnalysisById(user.uid, analysisIdToDelete);
        if (deleted) {
          deletedAnalysisIds.push(analysisIdToDelete);
        }
      }

      if (!deletedAnalysisIds.length) {
        setErrorMessage("Impossible de supprimer les fichiers sélectionnés.");
        return;
      }

      const deletedIdsSet = new Set(deletedAnalysisIds);
      const remainingAnalyses = allAnalyses.filter((analysisItem) => !deletedIdsSet.has(analysisItem.id));
      setAllAnalyses(remainingAnalyses);
      setSelectedSourceFileKeys([]);

      if (!remainingAnalyses.length) {
        // Plus d'analyse : l'état vide est rendu par <CockpitEmptyState>, pas
        // par un bandeau rouge.
        clearLocalAnalysisHint();
        setAnalysis(null);
      } else {
        setLocalAnalysisHint(true);
      }

      if (analysis && deletedIdsSet.has(analysis.id)) {
        const nextInFolder = remainingAnalyses.find((item) =>
          isSameFolderName(item.folderName, currentFolder)
        );
        setAnalysis(nextInFolder ?? remainingAnalyses[0] ?? null);
      }

      const deletedFilesCount = pendingSourceFilesDeletion.length;
      const deletedAnalysesCount = deletedAnalysisIds.length;
      setInfoMessage(
        deletedFilesCount === 1
          ? "Fichier source supprimé. Les données associées ont été mises à jour."
          : `${deletedFilesCount} fichiers supprimés (${deletedAnalysesCount} analyses). Les données associées ont été mises à jour.`
      );
      closeSourceFilesDeletionDialog();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Suppression des fichiers sources impossible."
      );
    } finally {
      setFileActionKey(null);
      setSourceFilesDeletionSubmitting(false);
    }
  }

  function onSourceFilesDeletionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void confirmSourceFilesDeletion();
  }

  function onFolderDialogSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleSubmitFolderDialog();
  }

  // Sélection d'onglet (action utilisateur) : met à jour le state ET l'URL
  // `?tab=`. Garder l'URL synchronisée fait que refresh/partage/retour
  // conservent l'onglet, et que le changement de source ne réinitialise plus
  // l'onglet (l'effet de sync lit `?tab=`). Depuis /analysis on `replace`
  // (pas d'entrée d'historique en trop) ; depuis une autre page (vue partagée)
  // on `push` vers /analysis.
  function selectDashboardTab(nextTab: DashboardTestTabId) {
    setActiveDashboardTab(nextTab);
    const href = `/analysis?tab=${encodeURIComponent(nextTab)}`;
    if (typeof window !== "undefined" && window.location.pathname === "/analysis") {
      router.replace(href);
    } else {
      router.push(href);
    }
  }

  function onInputFilesSelected(fileList: FileList | null) {
    if (!fileList) {
      return;
    }

    const filtered = Array.from(fileList).filter((file) => {
      const name = file.name.toLowerCase();
      return ACCEPTED_EXTENSIONS.some((extension) => name.endsWith(extension));
    });

    if (!filtered.length) {
      setErrorMessage("Aucun fichier supporté détecté. Formats : .xlsx .xls .csv .pdf");
      return;
    }

    void handleUploadFiles(filtered);
  }

  async function handleLogout() {
    await firebaseAuthGateway.signOut();
    router.replace("/");
  }

  async function handleDocumentsRefresh() {
    if (!user) {
      return;
    }
    await loadDashboardData(user, analysis?.id);
  }

  // Loader tant que la session OU le dossier actif (firm_member) ne sont pas
  // résolus. Évite l'écran vide/noir au 1er rendu (activeCompanyId hydraté
  // après le mount → on attend avant de décider quoi afficher).
  if (loadingAuth || !scopeReady) {
    return (
      <div className="grid min-h-[70vh] w-full place-items-center">
        <VyzorLoader variant="inline" size={48} message="Chargement du tableau de bord…" />
      </div>
    );
  }

  if (!user) {
    return (
      <section className="precision-card rounded-2xl p-8 text-center">
        <p className="text-sm text-white/80">Votre session est expirée. Reconnectez-vous pour continuer.</p>
        <button
          type="button"
          onClick={() => router.replace("/login")}
          className="mt-4 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm text-white/85 hover:bg-white/10"
        >
          Se connecter
        </button>
      </section>
    );
  }

  // ─── Header unifié — Phase 3 brief 09/05/2026 ──────────────────────
  // Mêmes 3 boutons que la page Synthèse : Simuler / Exporter la synthèse
  // / Personnaliser. Le state `isEditing` est tracké au niveau de la vue
  // (cosmétique pour le bouton ; les sections d'onglet — RentabilityTest,
  // etc. — gèrent elles-mêmes leur mode édition via leur CustomizableDashboard).

  // Titre combiné "Tableau de bord - <section>" : on résout le label de
  // l'onglet actif en cherchant d'abord parmi les 5 fixes, puis dans la
  // liste des dashboards custom de l'utilisateur.
  const activeDashboardLabel = resolveActiveDashboardLabel(
    activeDashboardTab,
    userDashboards.dashboards
  );

  // Brief 09/06/2026 : pour les sources statiques (PDF/Excel), on remplace
  // l'absence de TemporalityBar par un sélecteur "Exercice <année>" qui
  // permet de basculer entre exercices quand le dossier en contient
  // plusieurs (ex: 2 liasses Excel pour 2023 et 2024).
  const showHeaderTemporalityBar =
    analysis && shouldShowTemporalityBar(analysis);
  // Toggle "% / Volume" rendu à côté de la barre temporelle (cf.
  // FEAT_COMPARISON_ENRICH). Pilote globalement l'affichage de l'évolution
  // N-1 sur toutes les cartes KPI de la page.
  const headerTemporalityBar = showHeaderTemporalityBar ? (
    <div className="flex flex-wrap items-center gap-3">
      <TemporalityBar
        availableRange={computeAvailableRange(analysis!)}
        daysInPeriod={null}
        flat
      />
      <ComparisonModeToggle />
    </div>
  ) : analysis && dashboardYearOptions.length > 0 ? (
    <div className="flex flex-wrap items-center gap-3">
      <StaticYearBar
        options={dashboardYearOptions}
        value={selectedDashboardYear}
        onChange={setSelectedDashboardYear}
      />
      <ComparisonModeToggle />
    </div>
  ) : null;

  const headerActions = analysis ? (
    <>
      {effectiveAnalysis ? (
        <SimulationToggleButton
          mappedData={effectiveAnalysis.mappedData}
          portalContainerId="simulation-portal-container"
        />
      ) : null}
      <button
        type="button"
        onClick={() => setDashboardReportOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition"
        style={{
          border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 30%)",
          color: "var(--app-brand-gold-deep)",
          backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 10%)",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor =
            "rgb(var(--app-brand-gold-deep-rgb) / 18%)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor =
            "rgb(var(--app-brand-gold-deep-rgb) / 10%)";
        }}
      >
        <FileText className="h-3.5 w-3.5" />
        Exporter les tableaux
      </button>
      <button
        type="button"
        onClick={() => setHeaderEditing((v) => !v)}
        aria-pressed={headerEditing}
        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition"
        style={{
          border: "1px solid var(--app-border-strong)",
          color: headerEditing ? "var(--app-brand-gold-deep)" : "var(--app-text-primary)",
          backgroundColor: headerEditing
            ? "rgb(var(--app-brand-gold-deep-rgb) / 8%)"
            : "transparent",
        }}
        onMouseEnter={(e) => {
          if (!headerEditing) {
            e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
          }
        }}
        onMouseLeave={(e) => {
          if (!headerEditing) {
            e.currentTarget.style.backgroundColor = "transparent";
          }
        }}
      >
        <Pencil className="h-3.5 w-3.5" />
        {headerEditing ? "Terminer" : "Personnaliser"}
      </button>
    </>
  ) : null;

  return (
    <section className="w-full space-y-4">
      {/* Phase 3 brief Header unifié 09/05/2026 — variant="data" + 3 actions
          (Simuler / Exporter la synthèse / Personnaliser) en ligne 2.
          Les onglets (Création de valeur / Investissement / etc.) restent
          dans la zone de contenu sous le header. */}
      <AppHeader
        variant="data"
        companyName={companyName}
        contextBadge={analysis ? <ActiveSourceBadge analysis={analysis} /> : undefined}
        temporalityBar={headerTemporalityBar}
        headerActions={headerActions}
      />

      {/* Container Portal pour le simulateur (cf. brief simulator panneau
          autonome 08/05/2026). Le widget se rend ici plein largeur quand
          le bouton "Simuler" est activé. */}
      <div id="simulation-portal-container" />

      {/* Loader retardé : ne s'affiche que si le chargement dépasse 400 ms. */}
      {showAnalysisLoader ? (
        <div className="precision-card rounded-2xl px-4 py-3 text-sm text-white/70">Chargement de l&apos;analyse...</div>
      ) : null}

      {errorMessage ? (
        <div className="precision-card rounded-2xl border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {errorMessage}
        </div>
      ) : null}

      {infoMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 top-4 z-50 w-full max-w-sm rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-100 shadow-[0_16px_40px_rgba(0,0,0,0.45)] backdrop-blur-sm"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-300" />
            <p>{infoMessage}</p>
          </div>
        </div>
      ) : null}

      <div className="relative grid gap-6 grid-cols-1 lg:grid-cols-[auto_minmax(0,1fr)]">
        <AppSidebar
          activeRoute={isDocumentsView ? "documents" : "analysis"}
          accountFirstName={greetingName}
          dashboardSubmenu={
            isDocumentsView
              ? undefined
              : {
                  // Sous-onglets fixes (Trésorerie conditionnel selon Bridge),
                  // suivis des dashboards custom de l'utilisateur. Le bouton
                  // "+ Nouveau" est exposé dans la liste si l'user est connecté.
                  items: [
                    { id: "creation-valeur", label: "Création de valeur", kind: "fixed" as const },
                    { id: "investissement-bfr", label: "Investissement", kind: "fixed" as const },
                    { id: "financement", label: "Financement", kind: "fixed" as const },
                    { id: "rentabilite", label: "Rentabilité", kind: "fixed" as const },
                    ...(showTresorerie
                      ? [{ id: "tresorerie", label: "Trésorerie", kind: "fixed" as const }]
                      : []),
                    ...userDashboards.dashboards.map((d) => ({
                      id: d.id,
                      label: d.name,
                      kind: "custom" as const
                    }))
                  ],
                  activeId: activeDashboardTab,
                  // Sélection d'onglet → state + URL `?tab=` (cf.
                  // selectDashboardTab : replace sur /analysis, push sinon).
                  onSelectItem: (id) => {
                    selectDashboardTab(id as DashboardTestTabId);
                  },
                  onCreate: user ? () => setCreateDashboardOpen(true) : undefined,
                  onDelete: async (id) => {
                    await userDashboards.deleteDashboard(id);
                    if (activeDashboardTab === id) {
                      selectDashboardTab(DEFAULT_ANALYSIS_TAB);
                    }
                  }
                }
          }
        />

        <div className="space-y-6">
          {isDocumentsView ? (
            <>
              <section className="precision-card rounded-2xl p-5" data-search-id="documents-folders">
                <div className="flex items-center justify-between">
                  <p className="text-xs uppercase tracking-wide text-white/50">Dossiers</p>
                  <button
                    type="button"
                    onClick={handleNewFolder}
                    className="rounded p-1 text-white/60 hover:bg-white/10 hover:text-white"
                    aria-label="Nouveau dossier"
                    title="Nouveau dossier"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-2 space-y-1">
                  {folderNames.map((folderName) => {
                    const isActive = normalizeFolderName(folderName) === normalizeFolderName(currentFolder);
                    const count = allAnalyses.filter(
                      (item) => normalizeFolderName(item.folderName) === normalizeFolderName(folderName)
                    ).length;
                    const isBusy = folderActionName ? isSameFolderName(folderActionName, folderName) : false;
                    return (
                      <div
                        key={folderName}
                        className={`flex items-center gap-1 rounded-lg px-1 py-1 ${
                          isActive ? "bg-white/10 text-white" : "text-white/60 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setCurrentFolder(normalizeFolderName(folderName))}
                          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left"
                          disabled={isBusy}
                        >
                          <Folder className="h-4 w-4" />
                          <span className="min-w-0 flex-1 truncate text-sm">{folderName}</span>
                          <span className="text-[11px]">{count}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openRenameFolderDialog(folderName)}
                          className="rounded p-1 text-white/60 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                          aria-label={`Renommer le dossier ${folderName}`}
                          title="Renommer"
                          disabled={isBusy}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDeleteFolderDialog(folderName)}
                          className="rounded p-1 text-white/60 hover:bg-rose-500/20 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                          aria-label={`Supprimer le dossier ${folderName}`}
                          title="Supprimer"
                          disabled={isBusy}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section
                className="precision-card rounded-2xl p-5"
                id="documents-files"
                data-search-id="documents-files"
                data-tour-id="documents-files"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs uppercase tracking-wide text-white/50">Fichiers sources</p>
                  {sourceFiles.length > 0 ? (
                    <button
                      type="button"
                      onClick={toggleSelectAllSourceFiles}
                      className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-white/75 hover:bg-white/10"
                    >
                      {selectedSourceFileKeys.length === sourceFiles.length
                        ? "Tout désélectionner"
                        : "Tout sélectionner"}
                    </button>
                  ) : null}
                </div>

                {selectedSourceFiles.length > 0 ? (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => requestSourceFilesDeletion(selectedSourceFiles)}
                      className="w-full rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20"
                    >
                      Supprimer la sélection ({selectedSourceFiles.length})
                    </button>
                  </div>
                ) : null}

                <div className="mt-2 max-h-64 space-y-1 overflow-y-auto">
                  {sourceFiles.length === 0 ? (
                    <p className="px-1 text-xs text-white/55">Aucun fichier importé pour le moment.</p>
                  ) : (
                    sourceFiles.map((file) => (
                      <div
                        key={`${file.analysisId}-${file.name}-${file.createdAt}`}
                        className="rounded-lg border border-white/10 bg-black/20 px-2 py-1.5"
                      >
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={selectedSourceFileKeys.includes(buildSourceFileKey(file))}
                            onChange={() => toggleSourceFileSelection(file)}
                            className="mt-1 h-3.5 w-3.5 rounded border-white/20 bg-black/40 text-quantis-gold accent-quantis-gold"
                            aria-label={`Sélectionner ${file.name}`}
                          />
                          <FileText className="mt-0.5 h-3.5 w-3.5 text-white/55" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-white">{file.name}</p>
                            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-white/55">
                              <span>{new Date(file.createdAt).toLocaleDateString("fr-FR")}</span>
                              <span>•</span>
                              <span className="truncate">{file.folderName}</span>
                              <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => requestSourceFilesDeletion([file])}
                            className="rounded p-1 text-white/55 transition-colors hover:bg-rose-500/20 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                            aria-label={`Supprimer ${file.name}`}
                            title="Supprimer ce fichier source"
                            disabled={fileActionKey === file.analysisId || sourceFilesDeletionSubmitting}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section
                className="precision-card rounded-2xl p-5"
                id="documents-upload"
                data-search-id="documents-upload"
                data-tour-id="documents-upload"
              >
                <div className="mb-3 flex justify-end">
                  <button
                    type="button"
                    id="documents-update"
                    data-tour-id="documents-update"
                    onClick={() => void handleDocumentsRefresh()}
                    disabled={loadingAnalysis}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/85 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <RefreshCcw className={`h-3.5 w-3.5 ${loadingAnalysis ? "animate-spin" : ""}`} />
                    Actualiser l&apos;analyse
                  </button>
                </div>
                <div className="rounded-xl border border-dashed border-white/20 bg-black/15 p-3 text-center">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".xlsx,.xls,.csv,.pdf"
                    className="hidden"
                    onChange={(event) => {
                      onInputFilesSelected(event.target.files);
                      event.currentTarget.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="w-full rounded-lg px-2 py-3 text-xs text-white/85 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
                    onDrop={(event) => {
                      event.preventDefault();
                      onInputFilesSelected(event.dataTransfer.files);
                    }}
                    onDragOver={(event) => event.preventDefault()}
                  >
                    <Upload className="mx-auto h-4 w-4 text-white/60" />
                    <p className="mt-2 font-medium">Glisser-déposer</p>
                    <p className="text-[11px] text-white/55">ou cliquer pour parcourir</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push("/upload/manual")}
                    className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-2 py-2 text-xs font-medium text-white/85 transition-colors hover:bg-white/10"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Saisie manuelle des données
                  </button>
                </div>
              </section>
            </>
          ) : analysis ? (
            <>
              {/* Titre combiné "Tableau de bord - <section>" — la section est
                  déterminée par l'onglet actif (5 fixes + dashboards custom).
                  Le format reste constant quelle que soit la page (fixe ou
                  custom) — cf. brief 09/05/2026. */}
              <div className="px-1">
                <h1 className="text-2xl font-semibold text-white md:text-3xl">
                  Tableau de bord{activeDashboardLabel ? ` - ${activeDashboardLabel}` : ""}
                </h1>
                <p className="mt-1 text-sm text-white/65">
                  Bonjour {greetingName}, voici la vue détaillée de vos indicateurs financiers.
                </p>
              </div>

              {/* Phase 3 brief Header unifié 09/05/2026 — bandeaux meta /
                  TemporalityBar interne / sélecteur d'année statique /
                  DashboardFinancialTestMenu supprimés. La TemporalityBar
                  globale est désormais portée par le AppHeader (ligne 2),
                  la navigation entre onglets se fait via la sidebar. */}
              {/* previousKpis :
                   - Priorité 1 = KPIs de la période antérieure de même durée
                     (Année → N-1, Mois → M-1…) calculés via dailyAccounting.
                   - Priorité 2 = KPIs de l'exercice N-1 (fallback historique
                     pour les sources statiques PDF/Excel sans daily). */}
              <DashboardFinancialTestContent
                activeTab={activeDashboardTab}
                kpis={effectiveAnalysis?.kpis ?? analysis.kpis}
                mappedData={effectiveAnalysis?.mappedData ?? analysis.mappedData}
                previousKpis={previousPeriodKpis ?? previousAnalysis?.kpis ?? null}
                bankingSummary={showTresorerie ? bankingSummary : null}
                analyses={allAnalyses}
                currentAnalysis={analysis}
                analysisModeLabel={
                  (analysis.dailyAccounting?.length ?? 0) > 0
                    ? "Analyse dynamique"
                    : "Analyse statique"
                }
                userId={user?.uid ?? null}
                customDashboards={userDashboards.dashboards}
                controlledIsEditing={headerEditing}
                onEditingChange={setHeaderEditing}
              />

              {/* Modal Phase 4 — création d'un dashboard custom nommé. */}
              <CreateDashboardModal
                open={createDashboardOpen}
                onClose={() => setCreateDashboardOpen(false)}
                onConfirm={async (name) => {
                  const newId = await userDashboards.createDashboard(name);
                  setCreateDashboardOpen(false);
                  if (newId) {
                    // Bascule directement sur le nouveau dashboard fraîchement créé.
                    selectDashboardTab(newId as DashboardTestTabId);
                  }
                }}
              />

              {/* Modale "Rapport tableau de bord" — verrouillée en mode
                  dashboard (l'export synthèse est dans l'onglet Synthèse). */}
              <DashboardReportModal
                open={dashboardReportOpen}
                onClose={() => setDashboardReportOpen(false)}
                analysisId={analysis.id}
                lockType="dashboard"
                effectiveKpis={effectiveAnalysis?.kpis ?? analysis.kpis}
                options={(((): DashboardOption[] => {
                  const fixed: DashboardOption[] = [
                    { id: "creation-valeur", label: "Création de valeur", description: "Indicateurs de richesse créée et marges opérationnelles" },
                    { id: "investissement-bfr", label: "Investissement & BFR", description: "Cycle d'exploitation et besoin en fonds de roulement" },
                    { id: "financement", label: "Financement", description: "Structure financière et capacité de remboursement" },
                    { id: "rentabilite", label: "Rentabilité", description: "Performance des capitaux engagés (ROE, ROCE)" },
                  ];
                  const customs: DashboardOption[] = userDashboards.dashboards.map((d) => ({
                    id: d.id,
                    label: d.name || "Tableau personnalisé",
                    description: "Tableau personnalisé",
                  }));
                  return [...fixed, ...customs];
                }))()}
              />
            </>
          ) : (
            <CockpitEmptyState
              hasAnyAnalysis={hasNoAnalysisForSelectedYear || allAnalyses.length > 0}
              onImport={() => router.push("/upload")}
              onConnect={() => router.push("/documents")}
              onManualEntry={() => router.push("/upload/manual")}
            />
          )}
        </div>
      </div>

      {pendingSourceFilesDeletion.length > 0 ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4">
          <form
            className="precision-card w-full max-w-lg rounded-2xl p-5"
            onSubmit={onSourceFilesDeletionSubmit}
          >
            <h3 className="text-base font-semibold text-white">Confirmer la suppression</h3>
            <p className="mt-3 text-sm leading-relaxed text-white/75">
              {pendingSourceFilesDeletion.length === 1
                ? `Vous allez supprimer le fichier "${pendingSourceFilesDeletion[0]?.name ?? "source"}".`
                : `Vous allez supprimer ${pendingSourceFilesDeletion.length} fichiers sources.`}
              {" "}
              Cette action supprime aussi les données d’analyse associées ({pendingSourceFilesDeletionAnalysesCount} analyses)
              et elle est irreversible.
            </p>
            <div className="mt-4 max-h-40 space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-3">
              {pendingSourceFilesDeletion.map((file) => (
                <div
                  key={buildSourceFileKey(file)}
                  className="flex items-center justify-between gap-2 text-xs text-white/70"
                >
                  <span className="truncate">{file.name}</span>
                  <span className="shrink-0 text-white/45">{file.folderName}</span>
                </div>
              ))}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeSourceFilesDeletionDialog}
                className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                disabled={sourceFilesDeletionSubmitting}
              >
                Annuler
              </button>
              <button
                type="submit"
                className="rounded-lg border border-rose-300/30 bg-rose-500/80 px-3 py-2 text-sm font-medium text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={sourceFilesDeletionSubmitting}
                autoFocus
              >
                {sourceFilesDeletionSubmitting ? "Suppression..." : "Confirmer la suppression"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {folderDialogMode ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
          <form
            className="precision-card w-full max-w-md rounded-2xl p-5"
            onSubmit={onFolderDialogSubmit}
          >
            <h3 className="text-base font-semibold text-white">
              {folderDialogMode === "create"
                ? "Créer un dossier"
                : folderDialogMode === "rename"
                  ? "Renommer le dossier"
                  : "Supprimer le dossier"}
            </h3>

            {folderDialogMode === "delete" ? (
              <p className="mt-3 text-sm text-white/70">
                {folderDialogAnalysesCount > 0
                  ? `Le dossier "${folderDialogTargetName}" contient ${folderDialogAnalysesCount} analyses. Elles seront supprimées.`
                  : `Le dossier "${folderDialogTargetName}" est vide et sera supprimé.`}
              </p>
            ) : (
              <div className="mt-4">
                <label className="text-xs uppercase tracking-wide text-white/60" htmlFor="folder-name-input">
                  Nom du dossier
                </label>
                <input
                  id="folder-name-input"
                  value={folderDialogName}
                  onChange={(event) => setFolderDialogName(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-quantis-gold/60"
                  placeholder="Nom du dossier"
                  autoFocus
                />
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeFolderDialog}
                className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                disabled={folderDialogSubmitting}
              >
                Annuler
              </button>
              <button
                type="submit"
                className="btn-gold-premium rounded-lg px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60"
                disabled={folderDialogSubmitting}
                autoFocus={folderDialogMode === "delete"}
              >
                {folderDialogSubmitting ? "Traitement..." : folderDialogMode === "delete" ? "Supprimer" : "Valider"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}

// Labels des 5 onglets fixes — alignés sur DashboardFinancialTestMenu.
// Source unique pour le titre combiné "Tableau de bord - <section>".
const FIXED_DASHBOARD_LABELS: Record<string, string> = {
  "creation-valeur": "Création de valeur",
  "investissement-bfr": "Investissement",
  financement: "Financement",
  rentabilite: "Rentabilité",
  tresorerie: "Trésorerie",
};

function resolveActiveDashboardLabel(
  activeTab: DashboardTestTabId,
  customDashboards: ReadonlyArray<{ id: string; name: string }>
): string | null {
  const fixed = FIXED_DASHBOARD_LABELS[activeTab];
  if (fixed) return fixed;
  const custom = customDashboards.find((d) => d.id === activeTab);
  return custom?.name?.trim() || null;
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

function normalizeFolderName(folderName?: string | null): string {
  const cleaned = folderName?.trim();
  return cleaned || DEFAULT_FOLDER_NAME;
}

function buildNextFolderName(existingFolderNames: string[]): string {
  const takenNames = new Set(existingFolderNames.map((folderName) => folderName.toLowerCase()));
  let index = 1;

  while (takenNames.has(`nouveau dossier ${index}`.toLowerCase())) {
    index += 1;
  }

  return `Nouveau dossier ${index}`;
}

function resolveNextFolderName(
  remainingAnalyses: AnalysisRecord[],
  remainingKnownFolders: string[],
  currentFolderName: string,
  deletedFolderName: string
): string | null {
  if (!isSameFolderName(currentFolderName, deletedFolderName)) {
    return normalizeFolderName(currentFolderName);
  }

  const candidateFolders = new Set<string>();
  remainingAnalyses.forEach((analysisItem) => {
    candidateFolders.add(normalizeFolderName(analysisItem.folderName));
  });
  remainingKnownFolders.forEach((folderName) => {
    candidateFolders.add(normalizeFolderName(folderName));
  });

  if (!candidateFolders.size) {
    return DEFAULT_FOLDER_NAME;
  }

  return Array.from(candidateFolders)[0];
}

function isSameFolderName(leftFolderName?: string | null, rightFolderName?: string | null): boolean {
  return normalizeFolderName(leftFolderName).toLowerCase() === normalizeFolderName(rightFolderName).toLowerCase();
}

function buildSourceFileKey(file: FolderFileItem): string {
  return `${file.analysisId}:${file.name}:${file.createdAt}`;
}

function NavRow({
  children,
  icon,
  active,
  collapsed,
  disabled,
  onClick
}: {
  children: ReactNode;
  icon: ReactNode;
  active?: boolean;
  collapsed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  const label = typeof children === "string" ? children : undefined;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      className={`flex w-full items-center rounded-xl transition-colors ${
        collapsed ? "group justify-center px-2 py-2" : "gap-2 px-3 py-2 text-left"
      } ${
        active
          ? "bg-white/10 text-white"
          : disabled
            ? "cursor-not-allowed text-white/40"
            : "text-white/75 hover:bg-white/10 hover:text-white"
      }`}
    >
      {collapsed ? (
        <span
          className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
            active
              ? "border-quantis-gold/60 bg-quantis-gold/15 text-quantis-gold"
              : "border-white/15 bg-white/5 text-white/80 group-hover:border-white/30 group-hover:bg-white/10 group-hover:text-white"
          }`}
        >
          {icon}
        </span>
      ) : (
        icon
      )}
      {!collapsed ? <span>{children}</span> : null}
    </button>
  );
}
