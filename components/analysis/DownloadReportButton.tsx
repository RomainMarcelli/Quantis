"use client";

import { Download, Loader2 } from "lucide-react";
import {
  downloadSyntheseReport,
  type DownloadSyntheseReportInput
} from "@/lib/synthese/downloadSyntheseReport";
import { ExportLoadingModal } from "@/components/ui/ExportLoadingModal";
import { useExportLoading } from "@/hooks/useExportLoading";

type Variant = "primary" | "secondary";
type Size = "sm" | "md";

interface DownloadReportButtonProps {
  disabled?: boolean;
  getDownloadInput: () => DownloadSyntheseReportInput;
  variant?: Variant;
  size?: Size;
  className?: string;
  onDownloadStart?: () => void;
  onDownloadComplete?: () => void;
  onDownloadError?: (err: Error) => void;
}

const BASE =
  "inline-flex items-center gap-2 rounded-lg px-3 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-quantis-gold/60 disabled:cursor-not-allowed disabled:opacity-40";

const VARIANT_CLASSES: Record<Variant, string> = {
  secondary:
    "border border-white/25 bg-white/5 text-white/90 hover:bg-white/15 hover:border-white/40 hover:text-white",
  primary:
    "border border-quantis-gold/30 bg-quantis-gold/10 text-quantis-gold hover:bg-quantis-gold/20"
};

const SIZE_CLASSES: Record<Size, string> = {
  sm: "py-1",
  md: "py-1.5"
};

export function DownloadReportButton({
  disabled = false,
  getDownloadInput,
  variant = "secondary",
  size = "md",
  className = "",
  onDownloadStart,
  onDownloadComplete,
  onDownloadError
}: DownloadReportButtonProps) {
  // La génération s'affiche via ExportLoadingModal (overlay z-9999) — running,
  // succès (auto-close) et erreur (Réessayer / Fermer) y sont rendus.
  const exportLoading = useExportLoading();
  const isDownloading = exportLoading.phase === "running";

  const fullLabel = size === "sm" ? "Rapport" : "Télécharger le rapport";
  const ariaLabel = "Télécharger le rapport";

  async function handleClick() {
    if (disabled || isDownloading) return;
    onDownloadStart?.();
    const result = await exportLoading.run(async () => {
      const input = getDownloadInput();
      await downloadSyntheseReport(input); // throw en cas d'échec
    });
    if (result.ok) onDownloadComplete?.();
    else onDownloadError?.(result.error);
  }

  const classes = [
    BASE,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    className
  ]
    .filter(Boolean)
    .join(" ");

  const buttonDisabled = disabled || isDownloading;
  const title = disabled ? "Aucune analyse disponible" : undefined;

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={buttonDisabled}
        aria-label={ariaLabel}
        title={title}
        className={classes}
      >
        {isDownloading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{isDownloading ? "Génération…" : fullLabel}</span>
      </button>
      {/* Erreurs et progression rendues par l'overlay (plus de span inline). */}
      <ExportLoadingModal
        phase={exportLoading.phase}
        type="financial"
        errorMessage={exportLoading.errorMessage}
        onClose={exportLoading.close}
        onRetry={exportLoading.retry}
      />
    </div>
  );
}
