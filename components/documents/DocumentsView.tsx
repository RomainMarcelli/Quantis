"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  Folder,
  Landmark,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Sparkles,
  Target,
  Bot
} from "lucide-react";
import { FeedbackToast } from "@/components/ui/FeedbackToast";
import { FolderTabs } from "@/components/documents/FolderTabs";
import { AnalysisCardGrid } from "@/components/documents/AnalysisCardGrid";
import { BudgetCardGrid } from "@/components/documents/BudgetCardGrid";
import { useBudgetsForCompany } from "@/hooks/useBudgetsForCompany";
import { deleteBudget } from "@/services/budget/budgetStore";
import { EmptyFolderState } from "@/components/documents/EmptyFolderState";
import { FolderDialog } from "@/components/documents/FolderDialog";
import { ConfirmDialog } from "@/components/documents/ConfirmDialog";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { useDelayedFlag } from "@/lib/ui/useDelayedFlag";
import { AppHeader } from "@/components/layout/AppHeader";
import { DEFAULT_FOLDER_NAME } from "@/lib/folders/folderRegistry";
import {
  resolveDocumentsFolderToActivate,
  filterAnalysesByFolder,
  resolveDocumentsDefaultFolder
} from "@/lib/source/resolveSourceAnalyses";
import {
  readSidebarCollapsedPreference,
  writeSidebarCollapsedPreference
} from "@/lib/ui/sidebarPreference";
import { useActiveDataSource } from "@/hooks/useActiveDataSource";
import { useBridgeStatus } from "@/lib/banking/useBridgeStatus";
import { SourceTile, type SourceTileState } from "@/components/documents/SourceTile";
import { AccountingDetailsPanel } from "@/components/documents/AccountingDetailsPanel";
import { BankingDetailsPanel } from "@/components/documents/BankingDetailsPanel";
import { ConnectSourceModal } from "@/components/documents/ConnectSourceModal";
import { SourceSwitchConfirmModal } from "@/components/documents/SourceSwitchConfirmModal";
import { useCockpitReadScopeId, useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { ProviderId } from "@/components/integrations/AccountingConnectionWizard";
import type { AccountingSource } from "@/types/dataSources";
import type { ConnectionDto } from "@/app/api/integrations/connections/route";
import { useConnectorVisibility } from "@/lib/hooks/useConnectorVisibility";
import type { ConnectorId } from "@/services/integrations/connectorVisibility";
import {
  listUserFolders,
  createUserFolder,
  renameUserFoldersByName,
  deleteUserFoldersByName
} from "@/services/folderStore";
import {
  listUserAnalyses,
  deleteUserAnalysisById,
  deleteUserFolderAnalyses,
  renameUserFolder,
  moveAnalysisToFolder
} from "@/services/analysisStore";
import { firebaseAuthGateway } from "@/services/auth";
import type { AnalysisRecord } from "@/types/analysis";
import type { AuthenticatedUser } from "@/types/auth";

type FolderDialogState = {
  isOpen: boolean;
  mode: "create" | "rename";
  targetName: string;
};

type DeleteFolderConfirm = {
  isOpen: boolean;
  folderName: string;
  analysisCount: number;
};

// Libellés des sources comptables (pour le bandeau discret quand la source
// active n'est pas « Documents »/fec mais qu'on liste quand même ses analyses).
const ACCOUNTING_SOURCE_LABELS: Record<AccountingSource, string> = {
  pennylane: "Pennylane",
  myunisoft: "MyUnisoft",
  odoo: "Odoo",
  fec: "Documents",
};

export function DocumentsView() {
  const router = useRouter();
  // Dossier effectif : dirigeant → sa company ; cabinet → dossier actif du store.
  const activeCompanyId = useEffectiveCompanyId();
  // Scope des LECTURES : firm_member sans dossier actif → sentinel = aucune
  // donnée (pas de fuite inter-dossiers / données fantômes). Cf. FIX_FIRM_SCOPE.
  const readScopeId = useCockpitReadScopeId();
  // Une entreprise (company_owner), même invitée par un cabinet, peut connecter
  // elle-même ses propres sources (upload Excel/FEC, Pennylane company, etc.).
  const [user, setUser] = useState<AuthenticatedUser | null>(() => firebaseAuthGateway.getCurrentUser());
  const [loading, setLoading] = useState(true);
  // Loader visible uniquement si le chargement dépasse 400 ms — évite le flash.
  const showSlowLoader = useDelayedFlag(loading);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [folderNames, setFolderNames] = useState<string[]>([]);
  const [activeFolder, setActiveFolder] = useState(DEFAULT_FOLDER_NAME);
  const [dialog, setDialog] = useState<FolderDialogState>({ isOpen: false, mode: "create", targetName: "" });
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteFolderConfirm>({ isOpen: false, folderName: "", analysisCount: 0 });
  // Confirmation pour la déconnexion Bridge (remplace l'ancien window.confirm
  // qui n'était pas dans la DA). Utilise ConfirmDialog en mode destructive.
  const [bridgeDisconnectOpen, setBridgeDisconnectOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => readSidebarCollapsedPreference());

  // Connexions actives — utilisées pour calculer l'état de chaque tuile
  // (connectée vs déconnectée). Chargées en parallèle avec analyses + folders.
  const [connections, setConnections] = useState<ConnectionDto[]>([]);

  // Bridge — status temps réel pour la tuile Banque + le détail.
  const bridgeStatus = useBridgeStatus();

  // Visibilité MVP Phase 1 (brief 14/05/2026) — pilote l'affichage des
  // tuiles de connecteurs (Pennylane, MyU, Odoo, Tiime, FEC, Bridge).
  const { isVisible: isConnectorVisible } = useConnectorVisibility();

  // Modal "switch hors Documents" : seulement quand la source active est FEC
  // et que l'utilisateur clique sur Pennylane / MyUnisoft / Odoo.
  const [pendingSwitch, setPendingSwitch] = useState<{
    target: AccountingSource;
    targetLabel: string;
  } | null>(null);

  // Modal de connexion d'une source (wizard) ouverte avec un provider précis.
  const [connectModalProvider, setConnectModalProvider] = useState<ProviderId | null>(null);

  // États transients pour les actions du panneau de détails.
  const [actionBusy, setActionBusy] = useState<{ syncing: boolean; disconnecting: boolean }>(
    { syncing: false, disconnecting: false }
  );
  // Feedback éphémère pour le bouton "Synchroniser" — sans ça la sync
  // échouait silencieusement (cf. BATCH_SYNC_LOADER_QUALITY.md §1).
  const [syncToast, setSyncToast] = useState<
    { type: "success" | "error" | "info"; message: string } | null
  >(null);
  const [bridgeBusy, setBridgeBusy] = useState<{ syncing: boolean; disconnecting: boolean }>(
    { syncing: false, disconnecting: false }
  );
  // "Changer de source ▾" — quand une source est active, la grille des
  // 4 autres tuiles est masquée par défaut. L'utilisateur peut la
  // déplier explicitement via ce toggle.
  const [accountingSwitcherOpen, setAccountingSwitcherOpen] = useState(false);

  // Source active globale (Firestore via useActiveDataSource). Mise à jour
  // par les toggles binaires de cette page. `activeFolderName` ici reflète
  // uniquement la sous-sélection FEC (multi-clients) ; les autres sources
  // (Pennylane, MyUnisoft, Odoo, Bridge) n'ont pas de notion de folder.
  const {
    activeAccountingSource,
    activeFecFolderName: activeFolderName,
    activeBankingSource,
    setActiveAccountingSource,
    setActiveBankingSource,
  } = useActiveDataSource({ companyId: activeCompanyId });

  // FIX_BUDGET_TOGGLE_DOCS_NAV_CONFIRM (C2) — budgets prévisionnels importés
  // pour l'entreprise active, listés à part avec un badge distinctif.
  const { budgets, reload: reloadBudgets } = useBudgetsForCompany(activeCompanyId);

  async function handleDeleteBudget(fiscalYear: number) {
    if (!activeCompanyId) return;
    try {
      await deleteBudget(activeCompanyId, fiscalYear);
    } finally {
      void reloadBudgets();
    }
  }

  // Auto-collapse du switcher dès que la source active change
  // (l'utilisateur a basculé sur une nouvelle source → on cache la grille
  // immédiatement, le panneau de détails se met à jour à sa place).
  useEffect(() => {
    setAccountingSwitcherOpen(false);
  }, [activeAccountingSource]);

  useEffect(() => {
    return firebaseAuthGateway.subscribe(setUser);
  }, []);

  const greetingName = useMemo(() => {
    if (!user) return "Utilisateur";
    if (user.displayName?.trim()) return user.displayName.trim().split(" ")[0] || "Utilisateur";
    if (user.email) return user.email.split("@")[0] || "Utilisateur";
    return "Utilisateur";
  }, [user]);

  async function handleLogout() {
    await firebaseAuthGateway.signOut();
    router.replace("/login");
  }

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [allAnalyses, folders, idToken] = await Promise.all([
        listUserAnalyses(user.uid, undefined, readScopeId),
        // Fix C : dossiers scopés par entreprise (partagés cabinet↔dirigeant),
        // avec fallback legacy géré dans listUserFolders.
        listUserFolders(user.uid, readScopeId),
        firebaseAuthGateway.getIdToken(),
      ]);
      setAnalyses(allAnalyses);
      // Onglets = union (dossier par défaut + dossiers déclarés du périmètre +
      // tout folderName présent dans les analyses du périmètre). L'union sur les
      // analyses garantit qu'AUCUNE analyse n'est inatteignable faute d'onglet
      // (filtrage strict par dossier ci-dessous).
      const names: string[] = [DEFAULT_FOLDER_NAME];
      const seen = new Set([DEFAULT_FOLDER_NAME.toLowerCase()]);
      for (const n of [...folders.map((f) => f.name), ...allAnalyses.map((a) => a.folderName)]) {
        const trimmed = (n ?? "").trim();
        if (trimmed && !seen.has(trimmed.toLowerCase())) {
          seen.add(trimmed.toLowerCase());
          names.push(trimmed);
        }
      }
      setFolderNames(names);
      // Dossier actif par défaut : on évite un onglet vide si des analyses
      // existent ailleurs (sans réintroduire le « tout afficher »). On respecte
      // la sélection courante si elle contient des analyses.
      setActiveFolder(
        (prev) => resolveDocumentsDefaultFolder(allAnalyses, prev) ?? DEFAULT_FOLDER_NAME
      );
      // Connexions actives (Pennylane / MyUnisoft / Odoo) — pour décider
      // de l'état "connectée vs déconnectée" de chaque tuile. Bridge est
      // tracké séparément par useBridgeStatus.
      if (idToken) {
        const connectionsUrl = activeCompanyId
          ? `/api/integrations/connections?companyId=${encodeURIComponent(activeCompanyId)}`
          : "/api/integrations/connections";
        const res = await fetch(connectionsUrl, {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: "no-store",
        });
        if (res.ok) {
          const data = (await res.json()) as { connections?: ConnectionDto[] };
          setConnections((data.connections ?? []).filter((c) => c.provider !== "bridge"));
        } else {
          setConnections([]);
        }
      }
    } catch {
      setAnalyses([]);
      setFolderNames([DEFAULT_FOLDER_NAME]);
      setConnections([]);
    } finally {
      setLoading(false);
    }
    // Recharge quand le dossier actif change (mode cabinet).
  }, [user, activeCompanyId, readScopeId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Quand l'utilisateur revient sur cet onglet après être passé par le
  // widget OAuth (Bridge / Pennylane) ouvert en pop-up, on rafraîchit
  // immédiatement le statut Bridge + la liste des connexions comptables :
  // l'onglet pop-up s'est fermé après sync, mais l'onglet d'origine ne
  // sait pas encore que l'état a changé tant qu'il n'a pas refetch.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void bridgeStatus.refresh();
      void loadData();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [bridgeStatus, loadData]);

  // Retour OAuth Pennylane dans un pop-up : on ferme l'onglet dès qu'on
  // détecte le succès, SANS attendre la résolution de activeCompanyId
  // (qui ne survient pas pour kind=firm et qui peut racer pour company).
  // Le sync scopé est lancé par l'effet ci-dessous quand il peut ;
  // l'essentiel est que l'utilisateur retourne sur son onglet Vyzor.
  // L'onglet d'origine détecte le focus retour (visibilitychange) et
  // rafraîchit ses connexions / statut Bridge.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("pennylane_oauth") !== "success") return;
    let opener: Window | null = null;
    try {
      opener = window.opener;
    } catch {
      opener = null;
    }
    if (!opener || opener.closed) return;
    // Délai court : laisse à l'effet de sync ci-dessous une chance de
    // partir (sa fetch est `fire-and-forget`, pas besoin d'attendre la
    // réponse pour fermer).
    const timer = setTimeout(() => window.close(), 2000);
    return () => clearTimeout(timer);
  }, []);

  // Retour OAuth Pennylane Company (?pennylane_oauth=success&connection_id=...) :
  // la connexion a été rattachée à CE dossier par le callback. On active la
  // source + on lance une sync scopée (companyId requis : un cabinet n'OWN pas
  // le dossier, l'accès passe par le firm) puis on nettoie l'URL. Attend que le
  // dossier soit résolu (activeCompanyId) pour ne pas 404 sur sync/trigger.
  const oauthHandledRef = useRef(false);
  useEffect(() => {
    if (oauthHandledRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("pennylane_oauth") !== "success") return;
    if (!activeCompanyId) return; // attend la résolution du dossier
    oauthHandledRef.current = true;
    const connectionId = params.get("connection_id");
    window.history.replaceState({}, "", window.location.pathname);
    void (async () => {
      try {
        await setActiveAccountingSource("pennylane");
        if (connectionId) {
          const idToken = await firebaseAuthGateway.getIdToken();
          if (idToken) {
            await fetch("/api/sync/trigger", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
              body: JSON.stringify({ connectionId, companyId: activeCompanyId }),
            });
          }
        }
        await loadData();
      } catch {
        /* best-effort : la connexion est créée, l'user peut sync manuellement */
      }
      // Note : la fermeture du pop-up est gérée par l'effet dédié au-dessus,
      // qui se déclenche dès la détection du param ?pennylane_oauth=success
      // sans dépendre de la résolution de activeCompanyId (cas kind=firm).
    })();
  }, [activeCompanyId, setActiveAccountingSource, loadData]);

  const folderItems = useMemo(() => {
    return folderNames.map((name) => ({
      name,
      analysisCount: analyses.filter(
        (a) => a.folderName.toLowerCase() === name.toLowerCase()
      ).length
    }));
  }, [folderNames, analyses]);

  const filteredAnalyses = useMemo(() => {
    // Fix C : filtrage STRICT par dossier — chaque onglet n'affiche QUE ses
    // propres analyses (le scope companyId est déjà appliqué par
    // listUserAnalyses). Plus de « Dossier principal qui montre tout ».
    return filterAnalysesByFolder(analyses, activeFolder).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }, [analyses, activeFolder]);

  const lastUpdated = filteredAnalyses[0]?.createdAt
    ? new Date(filteredAnalyses[0].createdAt).toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "long",
        year: "numeric"
      })
    : null;

  // Libellé discret quand une source NON-fec est active : on liste quand même
  // les analyses du dossier, mais on signale qu'elles viennent du connecteur.
  const nonFecSourceLabel =
    activeAccountingSource && activeAccountingSource !== "fec"
      ? ACCOUNTING_SOURCE_LABELS[activeAccountingSource]
      : null;

  function toggleSidebar() {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      writeSidebarCollapsedPreference(next);
      return next;
    });
  }

  async function handleCreateFolder(name: string) {
    if (!user) return;
    await createUserFolder(user.uid, name, activeCompanyId);
    setDialog({ isOpen: false, mode: "create", targetName: "" });
    setActiveFolder(name);
    void loadData();
  }

  async function handleRenameFolder(newName: string) {
    if (!user) return;
    const oldName = dialog.targetName;
    await renameUserFolder(user.uid, oldName, newName);
    await renameUserFoldersByName(user.uid, oldName, newName, activeCompanyId);
    setDialog({ isOpen: false, mode: "create", targetName: "" });
    if (activeFolder.toLowerCase() === oldName.toLowerCase()) {
      setActiveFolder(newName);
    }
    // Correctif 3 — si la source Documents pointait sur l'ancien nom de dossier,
    // on réaligne activeFecFolderName vers le nouveau nom. Sans ça, le pointeur
    // persisté reste périmé (le garde-fou du filtre rattrape le cas, mais on
    // évite ici le mismatch durable à la source).
    if (
      activeAccountingSource === "fec" &&
      (activeFolderName ?? "").toLowerCase() === oldName.toLowerCase()
    ) {
      void setActiveAccountingSource("fec", newName);
    }
    void loadData();
  }

  function requestDeleteFolder(name: string) {
    const count = analyses.filter((a) => a.folderName.toLowerCase() === name.toLowerCase()).length;
    setDeleteConfirm({ isOpen: true, folderName: name, analysisCount: count });
  }

  async function confirmDeleteFolder() {
    if (!user) return;
    const name = deleteConfirm.folderName;
    setDeleteConfirm({ isOpen: false, folderName: "", analysisCount: 0 });
    await deleteUserFolderAnalyses(user.uid, name);
    await deleteUserFoldersByName(user.uid, name, activeCompanyId);
    if (activeFolder.toLowerCase() === name.toLowerCase()) {
      setActiveFolder(DEFAULT_FOLDER_NAME);
    }
    void loadData();
  }

  async function handleDeleteAnalysis(id: string) {
    if (!user) return;
    // La source active étant désormais une "kind" (pennylane/myunisoft/odoo/fec),
    // pas un id, on n'a pas de pointeur à nettoyer ici. Si l'utilisateur
    // supprime sa dernière liasse d'une source active, le dashboard affichera
    // un état vide jusqu'à ce qu'il bascule via le toggle binaire.
    await deleteUserAnalysisById(user.uid, id);
    void loadData();
  }

  async function handleMoveAnalysis(id: string, targetFolder: string) {
    if (!user) return;
    await moveAnalysisToFolder(user.uid, id, targetFolder);
    void loadData();
  }

  // Sélection d'un dossier dans la liste Documents → filtrage strict sur CE
  // dossier. On NE réaligne la sous-sélection FEC que si la source active est
  // déjà FEC : cliquer un dossier dans un contexte Pennylane/autre ne doit pas
  // forcer un switch de source (cela changerait la synthèse).
  function handleSelectFolder(name: string) {
    setActiveFolder(name);
    if (activeAccountingSource === "fec") {
      void setActiveAccountingSource("fec", name);
    }
  }

  // ─── Mapping provider → state de tuile ────────────────────────────────
  function tileStateForAccounting(target: AccountingSource): SourceTileState {
    if (activeAccountingSource === target) return "active";
    if (target === "fec") {
      // FEC est "connecté" dès qu'au moins une analyse FEC/upload existe.
      const hasFec = analyses.some((a) => {
        const provider = a.sourceMetadata?.provider ?? null;
        return provider === "fec" || provider === "upload";
      });
      return hasFec ? "connected" : "disconnected";
    }
    const hasConnection = connections.some(
      (c) => c.provider === target && c.status === "active"
    );
    return hasConnection ? "connected" : "disconnected";
  }

  function tileStateForBanking(): SourceTileState {
    if (activeBankingSource === "bridge") return "active";
    return bridgeStatus.status?.connected ? "connected" : "disconnected";
  }

  // ─── Click handlers — tuiles ──────────────────────────────────────────
  function providerToWizard(target: AccountingSource): ProviderId | null {
    if (target === "pennylane" || target === "myunisoft" || target === "odoo") return target;
    if (target === "fec") return "other"; // wizard "Autre logiciel" gère l'upload manuel
    return null;
  }

  function handleAccountingTileClick(target: AccountingSource | "tiime") {
    // Cas spécial : Tiime (TIIME_VISIBLE=true). Pas une source comptable
    // active — on ouvre simplement le step "Bientôt disponible" du wizard
    // (cf. brief 14/05/2026 — la tuile sert juste à recueillir des
    // emails d'attente).
    if (target === "tiime") {
      setConnectModalProvider("tiime");
      return;
    }
    const state = tileStateForAccounting(target);
    if (state === "active") {
      // Toggle off : désactive la source.
      void setActiveAccountingSource(null);
      return;
    }
    if (state === "disconnected") {
      // Pas connectée → ouvrir le wizard (modal).
      const wizardId = providerToWizard(target);
      if (wizardId) setConnectModalProvider(wizardId);
      return;
    }
    // Connectée mais inactive → activer.
    // Cas spécial : si l'utilisateur quitte FEC pour aller sur Pennylane /
    // MyUnisoft / Odoo, on demande confirmation.
    if (activeAccountingSource === "fec" && target !== "fec") {
      const labels: Record<AccountingSource, string> = {
        pennylane: "Pennylane",
        myunisoft: "MyUnisoft",
        odoo: "Odoo",
        fec: "Documents",
      };
      setPendingSwitch({ target, targetLabel: labels[target] });
      return;
    }
    // Pour FEC : on lie la source à un dossier qui contient EFFECTIVEMENT des
    // analyses Documents (sinon la synthèse serait vide — cf. bug
    // activeFecFolderName périmé). On ne pose plus aveuglément activeFolder
    // (état UI au défaut « Dossier principal »).
    void setActiveAccountingSource(
      target,
      target === "fec" ? resolveFecFolderToActivate() : null
    );
  }

  // Choisit le dossier à associer à la source « Documents » lors de sa
  // (ré)activation, en privilégiant le dossier sélectionné dans la sidebar
  // (`activeFolder`) s'il contient des analyses. Helper PARTAGÉ avec le
  // sélecteur de source du header (lib/source) → même garantie anti-bug
  // synthèse vide partout.
  function resolveFecFolderToActivate(): string | null {
    return resolveDocumentsFolderToActivate(analyses, activeFolder);
  }

  async function confirmPendingSwitch() {
    if (!pendingSwitch) return;
    const { target } = pendingSwitch;
    setPendingSwitch(null);
    await setActiveAccountingSource(target, null);
  }

  function handleBankingTileClick() {
    const state = tileStateForBanking();
    if (state === "active") {
      void setActiveBankingSource(null);
      return;
    }
    if (state === "disconnected") {
      void handleBridgeConnect();
      return;
    }
    // connected → activate
    void setActiveBankingSource("bridge");
  }

  // ─── Bridge actions (utilise les endpoints existants) ─────────────────
  async function handleBridgeConnect() {
    setSyncToast(null);
    // On ouvre l'onglet IMMÉDIATEMENT (avant tout `await`) pour rester dans
    // le périmètre du "user activation" du navigateur — sinon les popups
    // bloqueurs nous arrêtent. On y poussera l'URL Bridge dès qu'on l'aura.
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setSyncToast({
        type: "error",
        message:
          "Le navigateur a bloqué l'ouverture de l'onglet Bridge. Autorisez les popups pour Vyzor et réessayez.",
      });
      return;
    }
    const idToken = await firebaseAuthGateway.getIdToken();
    if (!idToken) {
      popup.close();
      setSyncToast({
        type: "error",
        message: "Session expirée — reconnectez-vous pour connecter Bridge.",
      });
      return;
    }
    const userEmail = user?.email ?? "";
    if (!userEmail) {
      popup.close();
      setSyncToast({
        type: "error",
        message:
          "Aucun email associé à votre compte — impossible d'initier la connexion Bridge.",
      });
      return;
    }
    try {
      const res = await fetch("/api/integrations/bridge/connect", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ userEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        connectUrl?: string;
        error?: string;
        detail?: string;
      };
      if (!res.ok || !data.connectUrl) {
        popup.close();
        setSyncToast({
          type: "error",
          message:
            data.error ??
            data.detail ??
            `Impossible de démarrer la connexion Bridge (HTTP ${res.status}).`,
        });
        return;
      }
      // Coupe le lien `opener` pour éviter le reverse tabnabbing (sécurité)
      // puis pousse l'URL Bridge dans le nouvel onglet. La page de callback
      // (/integrations/bridge/callback) déclenche le sync et se ferme
      // toute seule à la fin pour ramener l'utilisateur ici.
      if (!popup.closed) {
        try {
          popup.opener = null;
        } catch {
          /* certains navigateurs interdisent l'écriture cross-origin — ok */
        }
        popup.location.href = data.connectUrl;
      }
    } catch (err) {
      popup.close();
      setSyncToast({
        type: "error",
        message:
          err instanceof Error
            ? `Erreur réseau Bridge : ${err.message}`
            : "Erreur réseau lors de la connexion Bridge.",
      });
    }
  }

  async function handleBridgeSync() {
    const idToken = await firebaseAuthGateway.getIdToken();
    if (!idToken) return;
    setBridgeBusy((s) => ({ ...s, syncing: true }));
    try {
      await fetch("/api/integrations/bridge/sync", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      await bridgeStatus.refresh();
    } finally {
      setBridgeBusy((s) => ({ ...s, syncing: false }));
    }
  }

  // Ouvre la modale de confirmation. La déconnexion réelle se passe dans
  // `confirmBridgeDisconnect` (appelée par ConfirmDialog → onConfirm).
  function handleBridgeDisconnect() {
    setBridgeDisconnectOpen(true);
  }

  async function confirmBridgeDisconnect() {
    setBridgeDisconnectOpen(false);
    const idToken = await firebaseAuthGateway.getIdToken();
    if (!idToken) return;
    setBridgeBusy((s) => ({ ...s, disconnecting: true }));
    try {
      await fetch("/api/integrations/bridge/disconnect", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      await bridgeStatus.refresh();
      await setActiveBankingSource(null);
    } finally {
      setBridgeBusy((s) => ({ ...s, disconnecting: false }));
    }
  }

  // ─── Accounting actions (sync / disconnect via la connexion active) ───
  function activeAccountingConnection(): ConnectionDto | null {
    if (!activeAccountingSource || activeAccountingSource === "fec") return null;
    return (
      connections.find(
        (c) => c.provider === activeAccountingSource && c.status === "active"
      ) ?? null
    );
  }

  async function handleAccountingSync() {
    const conn = activeAccountingConnection();
    if (!conn) return;
    if (actionBusy.syncing) return;
    setSyncToast(null);
    setActionBusy((s) => ({ ...s, syncing: true }));
    try {
      // Brief 09/06/2026 BATCH_SYNC_LOADER_QUALITY §1 :
      //   - on appelle /api/sync/trigger (route unifiée, idem SyncTriggerButton)
      //     au lieu de /api/integrations/{provider}/sync qui est l'ancienne
      //     route et n'est plus celle qui pilote les KPIs ;
      //   - on inspecte response.ok pour distinguer succès / 429 / erreur et
      //     remonter un toast — sinon la sync échouait silencieusement.
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) {
        setSyncToast({
          type: "error",
          message: "Session expirée — reconnectez-vous pour synchroniser.",
        });
        return;
      }
      const response = await fetch("/api/sync/trigger", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(
          activeCompanyId
            ? { connectionId: conn.id, companyId: activeCompanyId }
            : { connectionId: conn.id },
        ),
      });
      if (response.status === 429) {
        setSyncToast({
          type: "info",
          message: "Synchronisation déjà effectuée récemment, réessayez dans quelques minutes.",
        });
        return;
      }
      if (!response.ok) {
        setSyncToast({
          type: "error",
          message: "La synchronisation a échoué — contactez le support si le problème persiste.",
        });
        return;
      }
      setSyncToast({
        type: "success",
        message: "Synchronisation lancée — les données vont apparaître dans quelques instants.",
      });
      await loadData();
    } catch {
      setSyncToast({
        type: "error",
        message: "La synchronisation a échoué — contactez le support si le problème persiste.",
      });
    } finally {
      setActionBusy((s) => ({ ...s, syncing: false }));
      // Auto-dismiss du toast après 4 s (même pattern que SyncTriggerButton).
      window.setTimeout(() => setSyncToast(null), 4000);
    }
  }

  async function handleAccountingDisconnect() {
    const conn = activeAccountingConnection();
    if (!conn) return;
    if (!confirm(`Déconnecter ${conn.provider} ? Les données synchronisées seront supprimées.`))
      return;
    const idToken = await firebaseAuthGateway.getIdToken();
    if (!idToken) return;
    setActionBusy((s) => ({ ...s, disconnecting: true }));
    try {
      await fetch(`/api/integrations/${conn.provider}/disconnect`, {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId: conn.id }),
      });
      await setActiveAccountingSource(null);
      await loadData();
    } finally {
      setActionBusy((s) => ({ ...s, disconnecting: false }));
    }
  }

  if (!user) {
    return (
      <section className="precision-card mx-auto max-w-5xl rounded-2xl p-8 text-center">
        <p className="text-sm text-white/70">Connectez-vous pour accéder à vos documents.</p>
      </section>
    );
  }

  return (
    <section className="w-full space-y-4">
      {syncToast ? <FeedbackToast type={syncToast.type} message={syncToast.message} /> : null}
      {/* Header global unifié — variante simple (pas de filtre temporel) */}
      <AppHeader
        variant="simple"
        companyName="Documents"
        subtitle="Gestion de vos documents"
        actionSlot={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => router.push("/budget/import")}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors"
              style={{
                minHeight: 36,
                color: "var(--app-brand-gold-deep)",
                backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 10%)",
                border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 35%)",
              }}
              aria-label="Importer un budget prévisionnel"
            >
              <Target className="h-3.5 w-3.5" />
              Importer un budget
            </button>
            <button
              type="button"
              onClick={() => router.push(buildUploadHref(activeFolder))}
              className="btn-gold-premium inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              Nouvelle analyse
            </button>
          </div>
        }
      />

      {/* Grille sidebar navigation + contenu */}
      <div className="relative grid gap-6 grid-cols-1 lg:grid-cols-[auto_minmax(0,1fr)]">
        <AppSidebar activeRoute="documents" accountFirstName={greetingName} />

        {/* ===== ZONE CONTENU =====
            space-y-8 (32 px) pour bien marquer la séparation des phases
            d'onboarding entre Source comptable, Source bancaire (phase 2)
            et Dossiers & fichiers (phase 3 conditionnelle FEC). */}
        <div className="space-y-8">
          {/* ─── BLOC 1 — Source comptable ────────────────────────────
              2 modes :
              - Pas de source active → grille pleine vue (5 tuiles).
              - Source active → panneau de détails uniquement. La grille
                des 4 autres sources est dépliable via le bouton "Changer
                de source ▾" du panneau (cf. AccountingDetailsPanel). */}
          <SourceBlock
            title="Source comptable"
            subtitle={
              activeAccountingSource
                ? undefined
                : "Choisissez votre source de données comptables. Une seule peut être active à la fois."
            }
          >
            {!activeAccountingSource ? (
              <AccountingTilesGrid
                excludeSource={null}
                tileStateFor={tileStateForAccounting}
                onTileClick={handleAccountingTileClick}
              />
            ) : (
              <>
                <AccountingDetailsPanel
                  source={activeAccountingSource}
                  connection={activeAccountingConnection()}
                  companyId={activeCompanyId}
                  fecFolderName={activeFolderName}
                  fecAnalysisCount={
                    activeAccountingSource === "fec"
                      ? analyses.filter((a) => {
                          const provider = a.sourceMetadata?.provider ?? null;
                          if (provider !== "fec" && provider !== "upload") return false;
                          if (!activeFolderName) return true;
                          return (a.folderName ?? "").trim().toLowerCase() ===
                            activeFolderName.toLowerCase();
                        }).length
                      : 0
                  }
                  onSync={handleAccountingSync}
                  onDeactivate={() => setActiveAccountingSource(null)}
                  onDisconnect={handleAccountingDisconnect}
                  syncing={actionBusy.syncing}
                  disconnecting={actionBusy.disconnecting}
                  switcherOpen={accountingSwitcherOpen}
                  onToggleSwitcher={() => setAccountingSwitcherOpen((v) => !v)}
                />
                {accountingSwitcherOpen ? (
                  <div className="vyzor-section-reveal">
                    <AccountingTilesGrid
                      excludeSource={activeAccountingSource}
                      tileStateFor={tileStateForAccounting}
                      onTileClick={handleAccountingTileClick}
                    />
                  </div>
                ) : null}
              </>
            )}
          </SourceBlock>

          {/* ─── BLOC 2 — Source bancaire (phase 2 onboarding) ──────────
              Visible UNIQUEMENT si :
                - une source comptable est active (réduit le bruit visuel
                  au premier lancement)
                - Bridge est exposé (BRIDGE_VISIBLE=true) — brief 14/05/2026
                  qui sort Bridge du périmètre MVP Phase 1.
              Le bloc apparaît avec une animation 200 ms à l'activation
              de la 1re source comptable, et disparaît du DOM quand
              l'utilisateur la désactive (la connexion Bridge persiste
              néanmoins en Firestore — toggle ≠ disconnect). */}
          {activeAccountingSource !== null && isConnectorVisible("bridge") ? (
            <SourceBlock
              key="banking-block"
              revealOnMount
              title={
                bridgeStatus.status?.connected ? (
                  "Source bancaire"
                ) : (
                  <>
                    Source bancaire{" "}
                    <span
                      style={{
                        color: "var(--app-text-tertiary)",
                        fontWeight: 500,
                        letterSpacing: "0.06em",
                      }}
                    >
                      (optionnelle)
                    </span>
                  </>
                )
              }
              subtitle={
                bridgeStatus.status?.connected
                  ? "Indépendante de la source comptable. Bridge agrège vos comptes bancaires en temps réel via Open Banking PSD2."
                  : "Connectez vos comptes bancaires pour enrichir vos analyses avec les flux en temps réel."
              }
            >
              {/* Symétrie avec le bloc comptable :
                  - Bridge non connecté → tuile unique "Connecter" (onboarding).
                  - Bridge connecté (actif OU désactivé) → panneau de détails
                    unifié uniquement, pas de tuile en doublon.
                  Pas de bouton "Changer de source ▾" car Bridge est le seul
                  provider bancaire pour l'instant. */}
              {!bridgeStatus.status?.connected ? (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                  <SourceTile
                    name="Bridge"
                    subtitle="Open Banking PSD2"
                    logo={<TileLogo src="/images/Logo/bridgeapi_io_logo.jpg" alt="Bridge" fallback={<Landmark className="h-5 w-5" style={{ color: "var(--app-brand-gold-deep)" }} aria-hidden />} />}
                    state="disconnected"
                    onClick={handleBankingTileClick}
                  />
                </div>
              ) : (
                <BankingDetailsPanel
                  status={bridgeStatus.status ?? null}
                  isActive={activeBankingSource === "bridge"}
                  onSync={handleBridgeSync}
                  onActivate={() => setActiveBankingSource("bridge")}
                  onDeactivate={() => setActiveBankingSource(null)}
                  onDisconnect={handleBridgeDisconnect}
                  syncing={bridgeBusy.syncing}
                  disconnecting={bridgeBusy.disconnecting}
                />
              )}
            </SourceBlock>
          ) : null}

          {/* ─── BLOC 3 — Dossiers & fichiers ─────────────────────────
              Fix A : ce bloc s'affiche TOUJOURS (plus de gate sur
              activeAccountingSource === "fec"). Documents liste les analyses du
              périmètre (companyId) quelle que soit la source active. Quand la
              source active n'est pas « Documents » (ex. Pennylane), un bandeau
              discret le signale, mais les analyses du dossier restent visibles. */}
          <SourceBlock
            title="Dossiers & fichiers"
            subtitle={
              nonFecSourceLabel
                ? `Source active : ${nonFecSourceLabel}. Les analyses ci-dessous sont celles du dossier (gérées via la source comptable).`
                : undefined
            }
          >
            <div className="precision-card rounded-2xl">
              <FolderTabs
                folders={folderItems}
                activeFolder={activeFolder}
                onSelect={handleSelectFolder}
                onRename={(name) => setDialog({ isOpen: true, mode: "rename", targetName: name })}
                onDelete={(name) => requestDeleteFolder(name)}
                onCreate={() => setDialog({ isOpen: true, mode: "create", targetName: "" })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-1">
              <div className="flex flex-wrap items-center gap-3">
                <Folder className="h-4 w-4 text-quantis-gold/70" />
                <p className="text-xs text-white/45">
                  {filteredAnalyses.length} analyse{filteredAnalyses.length !== 1 ? "s" : ""}
                  {` · dossier « ${activeFolder} »`}
                  {lastUpdated ? ` · Dernière mise à jour le ${lastUpdated}` : ""}
                </p>
              </div>
              {/* Fix 2 — bouton d'ajout adossé à la liste : la destination
                  est le dossier actuellement ouvert (activeFolder). Le scope
                  companyId reste celui de l'entité active (cf. UploadPageView). */}
              <button
                type="button"
                onClick={() => router.push(buildUploadHref(activeFolder))}
                aria-label={`Ajouter un document dans le dossier ${activeFolder}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-quantis-gold/40 bg-quantis-gold/10 px-3 py-2 text-xs font-semibold text-quantis-gold transition-colors hover:bg-quantis-gold/20"
                style={{ minHeight: 44 }}
              >
                <Plus className="h-3.5 w-3.5" />
                Ajouter un document
              </button>
            </div>

            {loading && showSlowLoader ? (
              <div className="py-20 text-center">
                <p className="text-sm text-white/50">Chargement des analyses...</p>
              </div>
            ) : filteredAnalyses.length === 0 && !loading ? (
              <EmptyFolderState
                folderName={activeFolder}
                onUpload={() => router.push(buildUploadHref(activeFolder))}
              />
            ) : (
              <AnalysisCardGrid
                analyses={filteredAnalyses}
                folders={folderNames}
                onDelete={(id) => void handleDeleteAnalysis(id)}
                onMove={(id, target) => void handleMoveAnalysis(id, target)}
                activeFolderName={activeFolderName}
              />
            )}
          </SourceBlock>

          {/* ─── BLOC 4 — Budgets prévisionnels (FEAT_BUDGET_VS_ACTUAL) ─
              Visible UNIQUEMENT si l'entreprise active a au moins un budget
              importé. Distinct des analyses comptables (icône Target +
              badge "Budget" en or). Actions : voir/modifier (→ /budget/import)
              et supprimer. */}
          {budgets.length > 0 ? (
            <SourceBlock
              title="Budgets prévisionnels"
              subtitle="Budgets importés pour cette entreprise — un par exercice. Cliquez pour modifier ou supprimer."
            >
              <BudgetCardGrid
                budgets={budgets}
                onDelete={(year) => void handleDeleteBudget(year)}
              />
            </SourceBlock>
          ) : null}
        </div>
      </div>

      <FolderDialog
        isOpen={dialog.isOpen}
        mode={dialog.mode}
        initialName={dialog.mode === "rename" ? dialog.targetName : ""}
        onSubmit={(name) => {
          if (dialog.mode === "create") void handleCreateFolder(name);
          else void handleRenameFolder(name);
        }}
        onClose={() => setDialog({ isOpen: false, mode: "create", targetName: "" })}
      />

      <ConfirmDialog
        isOpen={deleteConfirm.isOpen}
        title="Supprimer le dossier"
        message={
          deleteConfirm.analysisCount > 0
            ? `Le dossier "${deleteConfirm.folderName}" et ses ${deleteConfirm.analysisCount} analyse(s) seront supprimés définitivement.`
            : `Le dossier "${deleteConfirm.folderName}" sera supprimé définitivement.`
        }
        confirmLabel="Supprimer"
        destructive
        onConfirm={() => void confirmDeleteFolder()}
        onCancel={() => setDeleteConfirm({ isOpen: false, folderName: "", analysisCount: 0 })}
      />

      <ConfirmDialog
        isOpen={bridgeDisconnectOpen}
        title="Déconnecter Bridge ?"
        message="Vos comptes et transactions synchronisés via Bridge seront supprimés de Vyzor. La connexion à votre banque sera révoquée — vous devrez relancer la connexion Open Banking pour les retrouver."
        confirmLabel="Déconnecter"
        cancelLabel="Annuler"
        destructive
        onConfirm={() => void confirmBridgeDisconnect()}
        onCancel={() => setBridgeDisconnectOpen(false)}
      />

      {/* Modal wizard de connexion (ouverte au clic sur tuile non connectée).
          À la fin d'un sync réussi, on auto-active la source comptable
          correspondante : l'utilisateur a explicitement parcouru le
          wizard, l'attente UX est de voir ses données immédiatement. */}
      <ConnectSourceModal
        open={connectModalProvider !== null}
        provider={connectModalProvider}
        companyId={activeCompanyId}
        onClose={() => setConnectModalProvider(null)}
        onConnected={async () => {
          // Map ProviderId (wizard) → AccountingSource (Firestore).
          // "other" déclenche une redirection vers /upload qui gère lui-même
          // l'activation FEC (cf. UploadPageView).
          const providerToSource: Record<ProviderId, AccountingSource | null> = {
            pennylane: "pennylane",
            myunisoft: "myunisoft",
            odoo: "odoo",
            tiime: null,
            other: null,
          };
          const source = connectModalProvider
            ? providerToSource[connectModalProvider]
            : null;
          setConnectModalProvider(null);
          if (source) {
            await setActiveAccountingSource(source);
          }
          await loadData();
        }}
      />

      {/* Modal de confirmation lors du switch FEC → autre source. */}
      <SourceSwitchConfirmModal
        open={pendingSwitch !== null}
        targetName={pendingSwitch?.targetLabel ?? ""}
        onConfirm={() => void confirmPendingSwitch()}
        onCancel={() => setPendingSwitch(null)}
      />
    </section>
  );
}

// Construit l'URL d'upload en pré-sélectionnant le dossier courant. Sans
// folder explicite, le « Dossier principal » resterait écrasé par le
// dossier auto au nom de l'entreprise (cf. UploadPageView).
function buildUploadHref(folderName: string): string {
  const name = (folderName ?? "").trim();
  if (!name) return "/upload";
  return `/upload?folder=${encodeURIComponent(name)}`;
}

// ─── Sous-composants utilitaires ────────────────────────────────────────

/**
 * Bandeau d'un bloc (titre uppercase + sous-titre + contenu).
 * Pose la hiérarchie typo demandée par la spec : titre en uppercase petit
 * text-tertiary, contenu en dessous.
 *
 * `title` accepte un ReactNode pour permettre au caller de styler une
 * portion différemment (ex. "(optionnelle)" en text-tertiary).
 *
 * `revealOnMount` déclenche une animation fade-in + slide-down ~200 ms
 * — utilisée pour la phase 2 d'onboarding (apparition du bloc bancaire
 * quand une source comptable devient active).
 */
function SourceBlock({
  title,
  subtitle,
  children,
  revealOnMount = false,
}: {
  title: React.ReactNode;
  subtitle?: string;
  children: React.ReactNode;
  revealOnMount?: boolean;
}) {
  return (
    <section className={`space-y-3 ${revealOnMount ? "vyzor-section-reveal" : ""}`}>
      <header className="px-1">
        <p
          style={{
            color: "var(--app-text-secondary)",
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          {title}
        </p>
        {subtitle ? (
          <p className="mt-1" style={{ color: "#9CA3AF", fontSize: 13, lineHeight: 1.5, maxWidth: 720 }}>
            {subtitle}
          </p>
        ) : null}
      </header>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/**
 * Grille des tuiles de source comptable — réutilisée à 2 endroits :
 *   - état "rien d'actif" (5 tuiles complètes)
 *   - dépliage "Changer de source" (4 tuiles, source active exclue)
 *
 * Définit la liste canonique des sources et délègue le rendu au parent
 * via `tileStateFor` + `onTileClick`. Garde un seul endroit qui sait que
 * "Pennylane" est une tuile, "Tiime" est unavailable, etc.
 */
/**
 * Type union des sources rendues dans la grille. Tiime n'est pas une
 * `AccountingSource` active (pas câblée côté Firestore / sync) — on la
 * traite comme une option d'UI qui ouvre directement le step "Bientôt"
 * du wizard quand sa visibilité est activée via TIIME_VISIBLE=true.
 */
type GridTileSource = AccountingSource | "tiime";

function AccountingTilesGrid({
  excludeSource,
  tileStateFor,
  onTileClick,
}: {
  /** Si fourni, cette source n'apparaît pas dans la grille (mode switcher). */
  excludeSource: AccountingSource | null;
  tileStateFor: (target: AccountingSource) => SourceTileState;
  onTileClick: (target: GridTileSource) => void;
}) {
  // Brief 14/05/2026 — visibilité MVP Phase 1 : la grille n'affiche que
  // les connecteurs marqués `visible: true` par
  // /api/integrations/connectors/visibility. Pas de tuiles grisées
  // "Bientôt disponible" — soit visible et cliquable, soit pas du tout.
  const { isVisible } = useConnectorVisibility();
  const tiles: Array<{
    source: AccountingSource | "tiime";
    name: string;
    subtitle: string;
    logo: React.ReactNode;
    available: boolean;
  }> = [
    {
      source: "pennylane",
      name: "Pennylane",
      subtitle: "Connexion automatique",
      logo: <TileLogo src="/images/integrations/pennylane.png" alt="Pennylane" />,
      available: true,
    },
    {
      source: "myunisoft",
      name: "MyUnisoft",
      subtitle: "Connexion automatique",
      logo: <TileLogo src="/images/integrations/myunisoft.png" alt="MyUnisoft" />,
      available: true,
    },
    {
      source: "odoo",
      name: "Odoo",
      subtitle: "API key + URL",
      logo: <TileLogo src="/images/integrations/odoo.svg" alt="Odoo" />,
      available: true,
    },
    {
      source: "tiime",
      name: "Tiime",
      // Brief 14/05/2026 — tuile masquée par défaut en MVP. Si activée
      // via TIIME_VISIBLE=true (test interne preview), on la rend
      // cliquable comme une tuile normale (le step Tiime lui-même
      // affiche "Bientôt disponible — laissez votre email"). Pas de
      // mode grisé sur la grille.
      subtitle: "Connexion automatique",
      logo: <TileLogo src="/images/integrations/tiime.svg" alt="Tiime" />,
      available: true,
    },
    {
      source: "fec",
      name: "Documents",
      subtitle: "Upload Excel / FEC",
      logo: <FileText className="h-5 w-5 text-quantis-gold" />,
      available: true,
    },
  ];

  // Map source → ConnectorId pour la résolution de visibilité.
  // pennylane → pennylane_manual (le seul mode exposé en MVP — OAuth Firm/
  // Company a son propre gating à l'intérieur du PennylaneStep du wizard).
  // myunisoft → myu_manual (idem). fec → fec_upload. Bridge n'est PAS dans
  // cette grille (rendu dans son propre bloc). Tiime / Odoo : gatés par
  // leur flag dédié.
  const connectorIdFor: Record<string, ConnectorId> = {
    pennylane: "pennylane_manual",
    myunisoft: "myu_manual",
    odoo: "odoo",
    tiime: "tiime",
    fec: "fec_upload",
  };

  const visible = tiles.filter((t) => {
    if (t.source === excludeSource) return false;
    const connectorId = connectorIdFor[t.source as string];
    return connectorId ? isVisible(connectorId) : false;
  });

  // Si aucune tuile n'est visible (cas extrême : tous les flags off et
  // exclusion = active source), on évite un grid vide silencieux.
  if (visible.length === 0) return null;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
      {visible.map((tile) => (
        <SourceTile
          key={tile.source}
          name={tile.name}
          subtitle={tile.subtitle}
          logo={tile.logo}
          // Brief 14/05/2026 : pas de state "unavailable" — toute tuile
          // visible est cliquable. Tiime (cas spécial, pas AccountingSource)
          // ouvre directement son step wizard sans toucher au state Firestore.
          state={
            tile.source === "tiime"
              ? "disconnected"
              : tileStateFor(tile.source as AccountingSource)
          }
          onClick={() => onTileClick(tile.source)}
        />
      ))}
    </div>
  );
}

/**
 * Vignette logo dans une tuile — gère le fallback (emoji ou icône) si
 * l'image n'est pas chargée.
 */
function TileLogo({
  src,
  alt,
  fallback,
}: {
  src: string;
  alt: string;
  fallback?: React.ReactNode;
}) {
  const [errored, setErrored] = useState(false);
  if (errored && fallback) {
    return <span className="flex h-6 w-6 items-center justify-center">{fallback}</span>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- logos hostés en static, pas besoin de next/image
    <img
      src={src}
      alt={alt}
      className="h-6 w-6 object-contain"
      onError={() => setErrored(true)}
    />
  );
}

// NavRow — identique à celui de SyntheseView/AnalysisDetailView : texte hérite
// du `text-sm` du parent <nav>, pas d'override de taille, mêmes couleurs/gaps.
function NavRow({
  children,
  icon,
  active,
  collapsed,
  disabled,
  onClick
}: {
  children: React.ReactNode;
  icon: React.ReactNode;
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
