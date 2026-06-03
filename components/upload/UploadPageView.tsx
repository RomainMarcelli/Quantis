"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  FileSpreadsheet,
  FileText,
  Plus,
  RefreshCcw,
  Upload,
  X
} from "lucide-react";
import { useProductTour } from "@/hooks/useProductTour";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useEntityName } from "@/hooks/useEntityName";
import { useAccountType } from "@/hooks/useAccountType";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import { ROUTES } from "@/lib/config/routes";
import { VyzorSelect } from "@/components/ui/VyzorSelect";
import { VyzorLogo } from "@/components/ui/VyzorLogo";
import { UploadProcessingOverlay } from "@/components/upload/UploadProcessingOverlay";
import {
  ONBOARDING_UPLOAD_CONTEXT_COMPLETED_EVENT,
  ONBOARDING_UPLOAD_FILE_ADDED_EVENT
} from "@/lib/onboarding/events";
import {
  COMPANY_SIZE_OPTIONS,
  OTHER_SECTOR_OPTION_VALUE,
  SECTOR_OPTIONS
} from "@/lib/onboarding/options";
import type { CompanySizeValue } from "@/lib/onboarding/options";
import { DEFAULT_FOLDER_NAME, registerKnownFolderName } from "@/lib/folders/folderRegistry";
import { writeActiveAccountingSource } from "@/services/dataSourcesStore";
import { validateUploadInput } from "@/lib/upload/uploadValidation";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { firebaseStorage } from "@/lib/firebase";
import { setLocalAnalysisHint } from "@/lib/analysis/analysisAvailability";
import { getPendingAnalysisDraft, savePendingAnalysisDraft } from "@/lib/analysis/pendingAnalysis";
import { saveAnalysisDraft, deleteUserAnalysisById } from "@/services/analysisStore";
import { firebaseAuthGateway } from "@/services/auth";
import type { AnalysisDraft } from "@/types/analysis";
import type { AuthenticatedUser } from "@/types/auth";

/** Erreur client levée quand l'API renvoie 422 document_not_conform — porte le
 *  message + le type détecté pour afficher le blocage + le bouton de forçage. */
class DocumentNotConformClientError extends Error {
  detectedType?: string;
  constructor(reason: string, detectedType?: string) {
    super(reason);
    this.name = "DocumentNotConformClientError";
    this.detectedType = detectedType;
  }
}

/** Erreur client levée quand l'API renvoie 409 duplicate_document — porte les
 *  infos de l'analyse existante pour proposer "Remplacer" / "Annuler". */
class DuplicateDocumentClientError extends Error {
  existingAnalysisId: string;
  existingAnalysisName: string;
  existingAnalysisDate: string;
  constructor(id: string, name: string, date: string) {
    super("duplicate_document");
    this.name = "DuplicateDocumentClientError";
    this.existingAnalysisId = id;
    this.existingAnalysisName = name;
    this.existingAnalysisDate = date;
  }
}

export function UploadPageView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Fix 1 — dossier de destination explicite via ?folder=<name>. La page
  // Documents passe le dossier actuellement ouvert, pour que le fichier
  // atterrisse là où l'utilisateur l'a déclenché (pas forcément le dossier
  // au nom de l'entreprise). Sans ce paramètre, on retombe sur l'ancien
  // comportement (dossier auto au nom de l'entreprise active).
  const requestedFolder = (searchParams?.get("folder") ?? "").trim();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedFilesRef = useRef<File[]>([]);
  const hasDispatchedContextStepRef = useRef(false);
  const { currentStep } = useProductTour();
  // Dossier actif — l'analyse doit être scopée dessus (D3 : la Synthèse lit par
  // companyId). Sans ça, l'analyse est créée sans companyId → invisible dans le
  // dossier (cabinet) qui filtre par companyId.
  const activeCompanyId = useEffectiveCompanyId();
  // Fix 3 — l'import doit atterrir dans le dossier de l'entité ACTIVE (au nom
  // de l'entreprise, créé automatiquement à sa création), pas dans le
  // « Dossier principal » générique. On résout le nom de l'entreprise active ;
  // fallback DEFAULT_FOLDER_NAME (invité, ou nom non encore résolu).
  const activeCompanyName = useEntityName("companies", activeCompanyId);
  // Fix 1 — priorité : dossier explicite (?folder=) > dossier au nom de
  // l'entreprise active > « Dossier principal ». Le scope companyId reste
  // imposé par l'entité active (isolation préservée).
  const targetFolderName =
    requestedFolder || (activeCompanyName ?? "").trim() || DEFAULT_FOLDER_NAME;
  // Fix B3 — un cabinet (firm_member) doit avoir une entreprise active avant
  // d'importer : sinon l'analyse serait créée SANS companyId (orpheline,
  // invisible dans le dossier). Un company_owner a toujours sa propre companyId.
  const { accountType, loading: accountLoading } = useAccountType();
  const cabinetNeedsCompany =
    !accountLoading && accountType === ACCOUNT_TYPES.FIRM_MEMBER && !activeCompanyId;

  const [user, setUser] = useState<AuthenticatedUser | null>(() => firebaseAuthGateway.getCurrentUser());
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [companySize, setCompanySize] = useState<CompanySizeValue | "">("");
  const [sector, setSector] = useState("");
  const [customSector, setCustomSector] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ files?: string; companySize?: string; sector?: string; general?: string }>(
    {}
  );
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isAnalysisComplete, setIsAnalysisComplete] = useState(false);
  // Blocage de conformité (document non conforme) — porte le message + le type
  // détecté ; quand non-null, on affiche l'encart + le bouton "Analyser quand même".
  const [conformityBlock, setConformityBlock] = useState<{ reason: string; detectedType?: string } | null>(null);
  // Blocage de doublon (contenu déjà analysé) — porte les infos de l'analyse
  // existante ; quand non-null, on affiche l'encart "Remplacer / Annuler".
  const [duplicateBlock, setDuplicateBlock] = useState<{
    existingAnalysisId: string;
    existingAnalysisName: string;
    existingAnalysisDate: string;
  } | null>(null);
  const shouldShowContextFields = !user;

  useEffect(() => {
    const unsubscribe = firebaseAuthGateway.subscribe((nextUser) => {
      setUser(nextUser);
    });
    return unsubscribe;
  }, []);

  const selectedFilesLabel = useMemo(() => {
    if (!selectedFiles.length) {
      return "Aucun fichier sélectionné";
    }
    if (selectedFiles.length === 1) {
      return selectedFiles[0]?.name ?? "1 fichier sélectionné";
    }
    return `${selectedFiles.length} fichiers sélectionnés`;
  }, [selectedFiles]);

  useEffect(() => {
    selectedFilesRef.current = selectedFiles;
  }, [selectedFiles]);

  useEffect(() => {
    const resolvedSector =
      sector === OTHER_SECTOR_OPTION_VALUE ? customSector.trim() : sector.trim();
    const isContextComplete = Boolean(companySize) && resolvedSector.length >= 2;
    const isContextStepActive = currentStep?.id === "tour-upload-context";

    if (!isContextComplete || !isContextStepActive || !shouldShowContextFields) {
      hasDispatchedContextStepRef.current = false;
      return;
    }

    if (hasDispatchedContextStepRef.current) {
      return;
    }

    hasDispatchedContextStepRef.current = true;
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent(ONBOARDING_UPLOAD_CONTEXT_COMPLETED_EVENT));
    }, 0);
  }, [companySize, currentStep?.id, customSector, sector, shouldShowContextFields]);

  function onDragOver(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setIsDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setIsDragging(false);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setIsDragging(false);
    appendFiles(Array.from(event.dataTransfer.files));
  }

  function onFileInput(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? Array.from(event.target.files) : [];
    appendFiles(files);
    event.target.value = "";
  }

  function appendFiles(files: File[]) {
    if (!files.length) {
      return;
    }

    const currentFiles = selectedFilesRef.current;
    const deduped = files.filter(
      (nextFile) =>
        !currentFiles.some(
          (currentFile) =>
            currentFile.name === nextFile.name &&
            currentFile.size === nextFile.size &&
            currentFile.lastModified === nextFile.lastModified
        )
    );

    if (!deduped.length) {
      return;
    }

    const nextFiles = [...currentFiles, ...deduped];
    selectedFilesRef.current = nextFiles;
    setSelectedFiles(nextFiles);

    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent(ONBOARDING_UPLOAD_FILE_ADDED_EVENT));
      }, 0);
    }

    setSuccessMessage(null);
    setErrors((current) => ({ ...current, files: undefined, general: undefined }));
  }

  function resetUploadForm() {
    selectedFilesRef.current = [];
    setSelectedFiles([]);
    setCompanySize("");
    setSector("");
    setCustomSector("");
    setErrors({});
    setSuccessMessage(null);
  }

  async function uploadFileToStorage(file: File, userId: string): Promise<{ pdfUrl: string; fileName: string; fileSize: number }> {
    const storagePath = `pdfs/${userId}/${Date.now()}_${file.name}`;
    const storageRef = ref(firebaseStorage, storagePath);
    await uploadBytes(storageRef, file);
    const pdfUrl = await getDownloadURL(storageRef);
    return { pdfUrl, fileName: file.name, fileSize: file.size };
  }

  async function requestAnalysisDraft(
    targetUserId: string,
    sectorValue: string,
    filesToSubmit: File[],
    force = false,
    replace = false
  ): Promise<AnalysisDraft> {
    const folderName = targetFolderName;
    registerKnownFolderName(folderName);

    // D1 — /api/analyses exige le Bearer token (userId dérivé du token serveur,
    // jamais du body). Sans ce header : « Authentification manquante ».
    const idToken = await firebaseAuthGateway.getIdToken();
    const authHeader: Record<string, string> = idToken
      ? { Authorization: `Bearer ${idToken}` }
      : {};

    const uploadedFiles: { pdfUrl: string; fileName: string; fileSize: number }[] = [];
    const nonPdfFiles: File[] = [];

    for (const file of filesToSubmit) {
      if (file.name.toLowerCase().endsWith(".pdf")) {
        uploadedFiles.push(await uploadFileToStorage(file, targetUserId));
      } else {
        nonPdfFiles.push(file);
      }
    }

    let response: Response;

    if (nonPdfFiles.length > 0) {
      const formData = new FormData();
      formData.append("userId", targetUserId);
      formData.append("folderName", folderName);
      if (activeCompanyId) formData.append("companyId", activeCompanyId);
      formData.append("companySize", companySize);
      formData.append("sector", sectorValue);
      formData.append("source", "upload");
      if (force) formData.append("force", "true");
      if (replace) formData.append("replace", "true");
      if (uploadedFiles.length > 0) {
        formData.append("storageFiles", JSON.stringify(uploadedFiles));
      }
      nonPdfFiles.forEach((file) => formData.append("files", file));
      // Pas de Content-Type manuel sur le FormData (le navigateur pose le
      // boundary multipart) — uniquement le header d'auth.
      response = await fetch("/api/analyses", { method: "POST", headers: authHeader, body: formData });
    } else {
      response = await fetch("/api/analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader },
        body: JSON.stringify({
          userId: targetUserId,
          folderName,
          ...(activeCompanyId ? { companyId: activeCompanyId } : {}),
          companySize,
          sector: sectorValue,
          source: "upload",
          ...(force ? { force: true } : {}),
          ...(replace ? { replace: true } : {}),
          storageFiles: uploadedFiles
        })
      });
    }

    const payload = (await response.json()) as {
      analysisDraft?: AnalysisDraft;
      error?: string;
      reason?: string;
      detectedType?: string;
      canForce?: boolean;
      detail?: string;
      existingAnalysisId?: string;
      existingAnalysisName?: string;
      existingAnalysisDate?: string;
    };

    // 409 = doublon (contenu déjà analysé) → erreur typée pour proposer le
    // remplacement de l'analyse existante (jamais de conservation en double).
    if (response.status === 409 && payload.error === "duplicate_document") {
      throw new DuplicateDocumentClientError(
        payload.existingAnalysisId ?? "",
        payload.existingAnalysisName ?? "Analyse",
        payload.existingAnalysisDate ?? new Date().toISOString()
      );
    }

    // 422 = document non conforme → erreur typée pour proposer le forçage.
    if (response.status === 422 && payload.error === "document_not_conform") {
      throw new DocumentNotConformClientError(
        payload.reason ?? "Ce document ne semble pas être des comptes sociaux réels.",
        payload.detectedType
      );
    }

    if (!response.ok || !payload.analysisDraft) {
      throw new Error(payload.detail ?? payload.error ?? "Le traitement du fichier a échoué.");
    }

    return payload.analysisDraft;
  }

  async function onSubmit(force = false, replace = false) {
    const filesToSubmit = selectedFilesRef.current;
    const resolvedSector =
      sector === OTHER_SECTOR_OPTION_VALUE ? customSector.trim() : sector.trim();

    const validation = validateUploadInput(
      filesToSubmit,
      { companySize, sector: resolvedSector },
      { requireContext: false }
    );
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    // Fix B3 — garde-fou cabinet : pas d'entreprise active → on REFUSE l'import
    // (créerait une analyse orpheline sans companyId, invisible dans le dossier).
    if (cabinetNeedsCompany) {
      setErrors({
        general:
          "Ouvrez d'abord le dossier d'une entreprise depuis votre portefeuille, puis relancez l'import : sans entreprise active, le fichier ne serait rattaché à aucun dossier.",
      });
      return;
    }

    setIsSubmitting(true);
    setErrors({});
    setSuccessMessage(null);
    if (!force) setConformityBlock(null);
    if (!replace) setDuplicateBlock(null);

    try {
      if (!user) {
        // Flow invité: on calcule l'analyse tout de suite, puis on la garde localement
        // pour la rattacher au vrai userId juste après inscription/connexion.
        const temporaryUserId = `guest-${Date.now()}`;
        const pendingDraft = await requestAnalysisDraft(
          temporaryUserId,
          resolvedSector,
          filesToSubmit,
          force,
          replace
        );
        savePendingAnalysisDraft(pendingDraft);
        if (!getPendingAnalysisDraft()) {
          throw new Error(
            "Impossible de sauvegarder temporairement l'analyse sur cet appareil. Connectez-vous puis réessayez l'import."
          );
        }
        setLocalAnalysisHint(true);

        const params = new URLSearchParams();
        if (companySize) {
          params.set("companySize", companySize);
        }
        if (resolvedSector) {
          params.set("sector", resolvedSector);
        }
        params.set("next", "/synthese");
        router.push(`/register?${params.toString()}`);
        return;
      }

      const persistedDraft = await requestAnalysisDraft(
        user.uid,
        resolvedSector,
        filesToSubmit,
        force,
        replace
      );
      await saveAnalysisDraft(persistedDraft);
      registerKnownFolderName(persistedDraft.folderName);
      // L'utilisateur a explicitement uploadé un fichier → on active la
      // source FEC avec le folder courant. Sans ça, /synthese affiche
      // "Aucune synthèse" parce que activeAccountingSource reste null.
      // L'auto-activation par sync (Pennylane/MyUnisoft/Odoo) a la même
      // sémantique : choix explicite de l'user = source active.
      // Si l'écriture Firestore échoue (rules manquantes, quota), on log
      // mais on n'empêche PAS la redirection — la liste des analyses est
      // sauvée, l'utilisateur pourra activer manuellement plus tard.
      try {
        await writeActiveAccountingSource(user.uid, "fec", persistedDraft.folderName, activeCompanyId);
      } catch (err) {
        console.warn("[upload] auto-activate FEC source failed", err);
      }
      setLocalAnalysisHint(true);
      setIsAnalysisComplete(true);
      setSuccessMessage("Analyse créée avec succès. Redirection vers la synthèse...");
      await new Promise((r) => setTimeout(r, 1200));
      router.push("/synthese");
    } catch (error) {
      if (error instanceof DuplicateDocumentClientError) {
        // Doublon → encart "Remplacer / Annuler" (jamais de conservation double).
        setDuplicateBlock({
          existingAnalysisId: error.existingAnalysisId,
          existingAnalysisName: error.existingAnalysisName,
          existingAnalysisDate: error.existingAnalysisDate
        });
      } else if (error instanceof DocumentNotConformClientError) {
        // Document non conforme → on n'affiche PAS une erreur technique, mais
        // l'encart pédagogique + le bouton "Analyser quand même".
        setConformityBlock({ reason: error.message, detectedType: error.detectedType });
      } else {
        setErrors({
          general: error instanceof Error ? error.message : "Erreur inattendue pendant la création de l'analyse."
        });
      }
    } finally {
      setIsSubmitting(false);
      if (!isAnalysisComplete) setIsAnalysisComplete(false);
    }
  }

  /** "Choisir un autre fichier" / "Changer de fichier" : on vide le fichier
   *  courant (retour à l'étape 1) et on ouvre directement le sélecteur. */
  function onChooseAnotherFile() {
    setConformityBlock(null);
    setDuplicateBlock(null);
    selectedFilesRef.current = [];
    setSelectedFiles([]);
    setErrors((current) => ({ ...current, files: undefined, general: undefined }));
    setSuccessMessage(null);
    fileInputRef.current?.click();
  }

  /** "Annuler" (doublon) : on enlève le fichier de la sélection pour repartir de
   *  zéro, sans rouvrir le sélecteur. */
  function onCancelDuplicate() {
    setDuplicateBlock(null);
    selectedFilesRef.current = [];
    setSelectedFiles([]);
    setErrors((current) => ({ ...current, files: undefined, general: undefined }));
    setSuccessMessage(null);
  }

  /** "Remplacer" : supprime l'analyse existante (le doublon) puis relance
   *  l'analyse en mode remplacement → une seule analyse au final, pas de double. */
  async function onReplaceExisting() {
    const block = duplicateBlock;
    if (!block) return;
    setDuplicateBlock(null);
    try {
      if (user && block.existingAnalysisId) {
        await deleteUserAnalysisById(user.uid, block.existingAnalysisId);
      }
    } catch (err) {
      console.warn("[upload] suppression de l'analyse existante (remplacement) échouée", err);
    }
    void onSubmit(false, true);
  }

  function onForceAnalyze() {
    const confirmed = window.confirm(
      "Êtes-vous sûr ? Ce document ne semble pas être des comptes sociaux réels — " +
        "les KPI calculés pourraient être faussés."
    );
    if (!confirmed) return;
    setConformityBlock(null);
    void onSubmit(true);
  }

  return (
    <section className="relative z-10 mx-auto w-full max-w-5xl space-y-5">
      <header className="precision-card rounded-2xl p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-white/10 bg-transparent p-1.5">
              <VyzorLogo withText={false} size={34} imageClassName="h-8 w-8 object-contain" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-quantis-gold">Analyse financière</p>
              <h1 className="mt-1 text-2xl font-semibold text-white md:text-3xl">
                Lancez votre <span className="text-quantis-gold">analyse financière</span>
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/documents"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white/85 transition-colors hover:bg-white/10"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Documents
            </Link>
            {user ? (
              <Link
                href="/synthese"
                className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white/85 transition-colors hover:bg-white/10"
              >
                Synthèse
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      <section className="precision-card rounded-2xl p-5 md:p-6">
        {cabinetNeedsCompany ? (
          <div
            className="mb-5 flex items-start gap-3 rounded-xl border p-4"
            role="alert"
            style={{
              borderColor: "rgb(var(--app-brand-gold-deep-rgb) / 40%)",
              backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 10%)",
            }}
          >
            <Building2 className="mt-0.5 h-5 w-5 flex-shrink-0" style={{ color: "var(--app-brand-gold-deep)" }} aria-hidden />
            <div className="min-w-0">
              <p className="text-sm font-semibold" style={{ color: "var(--app-text-primary)" }}>
                Aucune entreprise active
              </p>
              <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--app-text-secondary)" }}>
                Ouvrez d&apos;abord le dossier d&apos;une entreprise depuis votre portefeuille.
                Sans entreprise active, le fichier importé ne serait rattaché à aucun dossier.
              </p>
              <Link
                href={ROUTES.CABINET_PORTFOLIO}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition"
                style={{
                  minHeight: 44,
                  border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                  color: "var(--app-brand-gold-deep)",
                  backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                }}
              >
                Aller au portefeuille
              </Link>
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 md:grid-cols-3">
          <StepCard step="1" title="Ajoutez vos fichiers" active={selectedFiles.length === 0} />
          <StepCard
            step="2"
            title={shouldShowContextFields ? "Contexte entreprise (optionnel)" : "Contexte déjà enregistré"}
            active={selectedFiles.length > 0 && !isSubmitting}
          />
          <StepCard step="3" title="Lancez l'analyse" active={isSubmitting} />
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.xlsx,.xls,.csv"
          className="hidden"
          onChange={onFileInput}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          data-tour-id="upload-dropzone"
          className={`mt-5 flex w-full flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors min-h-[200px] ${
            isDragging
              ? "border-quantis-gold/80 bg-quantis-gold/10"
              : "border-white/20 bg-white/5 hover:border-quantis-gold/50 hover:bg-white/10"
          }`}
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full border border-quantis-gold/30 bg-quantis-gold/10">
            <Upload className="h-6 w-6 text-quantis-gold" />
          </span>
          <span className="text-sm font-semibold text-white">Déposez votre fichier ici</span>
          <span className="flex items-center gap-4 text-xs text-white/55">
            <span className="inline-flex items-center gap-1">
              <FileText className="h-3.5 w-3.5" />
              PDF
            </span>
            <span className="inline-flex items-center gap-1">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </span>
          </span>
          <span className="text-[11px] text-white/40">Formats : .pdf, .xlsx, .xls, .csv — Max 20 Mo</span>
        </button>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-white/80">
          <span className="inline-flex items-center gap-1.5">
            <FileSpreadsheet className="h-3.5 w-3.5 text-quantis-gold" />
            {selectedFilesLabel}
          </span>
          {selectedFiles.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                selectedFilesRef.current = [];
                setSelectedFiles([]);
              }}
              className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-white/80 transition-colors hover:bg-white/10"
            >
              Vider
            </button>
          ) : null}
        </div>
        {errors.files ? <InlineError message={errors.files} /> : null}

        {shouldShowContextFields ? (
          <div className="mt-5 grid gap-4 md:grid-cols-2" data-tour-id="upload-context">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-white">Nombre d&apos;employés (optionnel)</span>
              <VyzorSelect
                value={companySize}
                onChange={(value) => setCompanySize(value as CompanySizeValue | "")}
                placeholder="Sélectionner une tranche"
                options={COMPANY_SIZE_OPTIONS.map((option) => ({
                  value: option.value,
                  label: `${option.label} - ${option.range}`
                }))}
              />
              {errors.companySize ? <InlineError message={errors.companySize} /> : null}
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-white">Secteur d&apos;activité (optionnel)</span>
              <VyzorSelect
                value={sector}
                onChange={(value) => {
                  setSector(value);
                  if (value !== OTHER_SECTOR_OPTION_VALUE) {
                    setCustomSector("");
                  }
                }}
                placeholder="Sélectionner un secteur"
                options={[
                  ...SECTOR_OPTIONS.map((option) => ({ value: option, label: option })),
                  { value: OTHER_SECTOR_OPTION_VALUE, label: OTHER_SECTOR_OPTION_VALUE }
                ]}
              />
              {sector === OTHER_SECTOR_OPTION_VALUE ? (
                <div className="quantis-input relative mt-2 bg-white/5 px-3 py-2">
                  <input
                    type="text"
                    value={customSector}
                    onChange={(event) => setCustomSector(event.target.value)}
                    placeholder="Précisez votre secteur d'activité"
                    className="w-full border-0 bg-transparent pr-8 text-sm text-white placeholder:text-white/35 outline-none"
                  />
                  {customSector ? (
                    <button
                      type="button"
                      onClick={() => setCustomSector("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-white/60 transition hover:bg-white/10 hover:text-white"
                      aria-label="Effacer le secteur"
                      title="Effacer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              ) : null}
              {errors.sector ? <InlineError message={errors.sector} /> : null}
            </label>
          </div>
        ) : (
          <div className="mt-5 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-white/65">
            Votre profil entreprise est déjà enregistré. Vous pouvez lancer l&apos;analyse directement.
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onSubmit()}
            disabled={isSubmitting || selectedFiles.length === 0}
            data-tour-id="upload-submit"
            className="btn-gold-premium rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "Analyse en cours..." : "Lancer l'analyse"}
          </button>

          <button
            type="button"
            onClick={() => router.push("/upload/manual")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white/85 transition-colors hover:bg-white/10"
          >
            <Plus className="h-4 w-4" />
            Saisie manuelle
          </button>

          <button
            type="button"
            onClick={resetUploadForm}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white/85 transition-colors hover:bg-white/10"
          >
            <RefreshCcw className="h-4 w-4" />
            Recommencer
          </button>
        </div>

        {!user ? (
          <p className="mt-4 text-xs text-white/55">
            Créez un compte après validation pour sauvegarder l&apos;analyse et l&apos;historique.
          </p>
        ) : null}

        <UploadProcessingOverlay
          isActive={isSubmitting}
          isComplete={isAnalysisComplete}
          hasError={Boolean(errors.general)}
        />

        {errors.general ? <InlineError message={errors.general} /> : null}

        {conformityBlock ? (
          <div
            className="mt-4 rounded-xl border p-4"
            style={{
              borderColor: "var(--app-border-strong)",
              backgroundColor: "var(--app-card-bg)",
            }}
            role="alert"
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-amber-400/40 bg-amber-500/15">
                <FileText className="h-4 w-4 text-amber-300" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">Document probablement non conforme</p>
                <p className="mt-1 text-sm text-white/75">{conformityBlock.reason}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onForceAnalyze}
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Analyser quand même
                  </button>
                  <button
                    type="button"
                    onClick={onChooseAnotherFile}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs text-white/85 transition hover:bg-white/10"
                  >
                    Choisir un autre fichier
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {duplicateBlock ? (
          <div
            className="mt-4 rounded-xl border p-4"
            style={{
              borderColor: "var(--app-border-strong)",
              backgroundColor: "var(--app-card-bg)",
            }}
            role="alert"
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-sky-400/40 bg-sky-500/15">
                <RefreshCcw className="h-4 w-4 text-sky-300" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">Ce fichier a déjà été analysé</p>
                <p className="mt-1 text-sm text-white/75">
                  Un fichier au contenu identique a déjà été analysé le{" "}
                  {formatDuplicateDate(duplicateBlock.existingAnalysisDate)} sous le nom{" "}
                  «&nbsp;{duplicateBlock.existingAnalysisName}&nbsp;». Vous pouvez remplacer
                  l&apos;analyse existante (elle sera recalculée et écrasée) ou annuler.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onReplaceExisting()}
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Remplacer
                  </button>
                  <button
                    type="button"
                    onClick={onChooseAnotherFile}
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs text-white/85 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Changer de fichier
                  </button>
                  <button
                    type="button"
                    onClick={onCancelDuplicate}
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs text-white/85 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {successMessage ? (
          <p className="mt-3 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-sm text-emerald-200">
            {successMessage}
          </p>
        ) : null}
      </section>
    </section>
  );
}

/** Formate une date ISO en date lisible (fr-FR), avec repli si non parsable. */
function formatDuplicateDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "une date inconnue";
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
}

function StepCard({ step, title, active = false }: { step: string; title: string; active?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 transition-colors ${active ? "border-quantis-gold/40 bg-quantis-gold/5" : "border-white/10 bg-white/[0.04]"}`}>
      <div className="flex items-center gap-2">
        <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${active ? "bg-quantis-gold text-black" : "border border-white/20 text-white/50"}`}>{step}</span>
        <p className="text-[11px] uppercase tracking-[0.16em] text-white/45">Étape {step}</p>
      </div>
      <p className="mt-1 text-sm font-medium text-white">{title}</p>
    </div>
  );
}

function InlineError({ message }: { message: string }) {
  return <p className="mt-2 text-sm text-rose-300">{message}</p>;
}
