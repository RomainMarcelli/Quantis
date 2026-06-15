// File: components/ui/ExportLoadingModal.tsx
// Role: overlay de chargement affiché pendant la génération d'un export
// PDF / Word (/api/reports/financial | statement | dashboard). Ces appels
// prennent plusieurs secondes sans feedback auparavant ; cette modale donne
// un signal d'attente crédible (barre eased, messages tournants, timer) puis
// un état de succès (auto-close) ou d'erreur (réessayer / fermer).
//
// Piloté par useExportLoading (phase: idle | running | success | error).
// DA : tokens --app-* uniquement, lucide-react, portail + fixed + z-[9999],
// prefers-reduced-motion respecté (spinner simple + message statique).
"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, CheckCircle, Loader2, X } from "lucide-react";

import { VyzorLogo } from "@/components/ui/VyzorLogo";
import type { ExportLoadingPhase } from "@/hooks/useExportLoading";

export type ExportKind = "financial" | "statement" | "dashboard";

type Props = {
  phase: ExportLoadingPhase;
  /** Adapte le titre selon le type d'export. */
  type?: ExportKind;
  errorMessage?: string | null;
  /** Fermeture (succès auto-close, bouton Fermer, ou Échap). */
  onClose: () => void;
  /** Rejoue l'export après une erreur. Sans handler, le bouton est masqué. */
  onRetry?: () => void;
};

const TITLES: Record<ExportKind, string> = {
  financial: "Génération de la synthèse",
  statement: "Génération de l'état financier",
  dashboard: "Génération du rapport",
};

const ROTATING_MESSAGES = [
  "Compilation des données financières...",
  "Calcul des indicateurs clés...",
  "Mise en forme du rapport...",
  "Vérification de la cohérence des chiffres...",
  "Génération du document...",
  "Finalisation en cours...",
];

// Easing crédible de la barre indéterminée (cf. brief) :
//   0 → 40 % en 1 s, 40 → 80 % en 3 s, puis hold à 80 % jusqu'à complétion.
function easedProgress(elapsedMs: number): number {
  if (elapsedMs <= 1000) return (elapsedMs / 1000) * 40;
  if (elapsedMs <= 4000) return 40 + ((elapsedMs - 1000) / 3000) * 40;
  return 80;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export function ExportLoadingModal({
  phase,
  type = "financial",
  errorMessage,
  onClose,
  onRetry,
}: Props) {
  const reducedMotion = usePrefersReducedMotion();
  const [progress, setProgress] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [messageIndex, setMessageIndex] = useState(0);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number | null>(null);

  const isOpen = phase !== "idle";

  // Animation de la barre + timer (uniquement pendant "running" et hors
  // reduced-motion). performance.now() est dispo côté navigateur.
  useEffect(() => {
    if (phase !== "running" || reducedMotion) return;
    startRef.current = performance.now();
    setProgress(0);
    setSeconds(0);

    const tick = () => {
      const start = startRef.current ?? performance.now();
      const elapsed = performance.now() - start;
      setProgress(easedProgress(elapsed));
      setSeconds(Math.floor(elapsed / 1000));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [phase, reducedMotion]);

  // Timer en reduced-motion : pas de RAF (1 setInterval/s suffit).
  useEffect(() => {
    if (phase !== "running" || !reducedMotion) return;
    setSeconds(0);
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [phase, reducedMotion]);

  // Messages tournants (toutes les 2 s), hors reduced-motion.
  useEffect(() => {
    if (phase !== "running" || reducedMotion) {
      setMessageIndex(0);
      return;
    }
    const id = setInterval(
      () => setMessageIndex((i) => (i + 1) % ROTATING_MESSAGES.length),
      2000,
    );
    return () => clearInterval(id);
  }, [phase, reducedMotion]);

  // Succès : barre à 100 % puis auto-close après 1,5 s.
  useEffect(() => {
    if (phase !== "success") return;
    setProgress(100);
    const id = setTimeout(onClose, 1500);
    return () => clearTimeout(id);
  }, [phase, onClose]);

  // Fermeture clavier (Échap) — désactivée pendant la génération pour ne pas
  // laisser croire que l'export est annulé (le fetch continue côté réseau).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && phase !== "running") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, phase, onClose]);

  if (!isOpen) return null;
  if (typeof document === "undefined") return null;

  const title = TITLES[type];

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      aria-busy={phase === "running"}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 80%)",
        backdropFilter: "blur(6px)",
      }}
    >
      <div
        className="precision-card relative flex w-full max-w-sm flex-col items-center rounded-2xl px-6 py-8 text-center"
        style={{ border: "1px solid var(--app-border-strong)" }}
      >
        {/* Bouton fermer — visible uniquement quand l'export n'est plus en cours. */}
        {phase !== "running" ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-md transition"
            style={{ color: "var(--app-text-tertiary)" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}

        {/* Visuel d'état */}
        {phase === "success" ? (
          <span
            className="mb-4 flex h-16 w-16 items-center justify-center rounded-full"
            style={{
              backgroundColor: "color-mix(in srgb, var(--app-success) 12%, transparent)",
              border: "1px solid color-mix(in srgb, var(--app-success) 35%, transparent)",
            }}
          >
            <CheckCircle className="h-8 w-8" style={{ color: "var(--app-success)" }} aria-hidden />
          </span>
        ) : phase === "error" ? (
          <span
            className="mb-4 flex h-16 w-16 items-center justify-center rounded-full"
            style={{
              backgroundColor: "color-mix(in srgb, var(--app-danger) 12%, transparent)",
              border: "1px solid color-mix(in srgb, var(--app-danger) 35%, transparent)",
            }}
          >
            <AlertCircle className="h-8 w-8" style={{ color: "var(--app-danger)" }} aria-hidden />
          </span>
        ) : reducedMotion ? (
          <span className="mb-4 flex h-16 w-16 items-center justify-center">
            <Loader2
              className="h-9 w-9 animate-spin"
              style={{ color: "var(--app-brand-gold-deep)" }}
              aria-hidden
            />
          </span>
        ) : (
          // Marque animée : logo Vyzor + anneau or rotatif + halo pulsé.
          <span className="relative mb-4 flex h-20 w-20 items-center justify-center">
            <span
              className="absolute inset-0 animate-spin rounded-full"
              style={{
                background:
                  "conic-gradient(from 0deg, transparent 0deg, rgb(var(--app-brand-gold-deep-rgb) / 70%) 300deg, transparent 360deg)",
                mask: "radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 3px))",
                WebkitMask:
                  "radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 3px))",
                animationDuration: "1.4s",
              }}
              aria-hidden
            />
            <span
              className="absolute inset-2 animate-pulse rounded-full"
              style={{ backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 10%)" }}
              aria-hidden
            />
            <VyzorLogo size={34} withText={false} href={null} />
          </span>
        )}

        {/* Titre */}
        <h2
          className="text-base font-semibold"
          style={{ color: "var(--app-text-primary)" }}
        >
          {phase === "success"
            ? "Rapport prêt !"
            : phase === "error"
            ? "Export impossible"
            : title}
        </h2>

        {/* Corps selon l'état */}
        {phase === "running" ? (
          <>
            <p
              className="mt-2 min-h-[1.25rem] text-sm"
              style={{ color: "var(--app-text-secondary)" }}
              aria-live="polite"
            >
              {reducedMotion ? "Export en cours..." : ROTATING_MESSAGES[messageIndex]}
            </p>

            {/* Barre de progression (masquée en reduced-motion) */}
            {!reducedMotion ? (
              <div
                className="mt-5 h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--app-surface-soft)" }}
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress)}
              >
                <div
                  className="h-full rounded-full transition-[width] duration-200 ease-out motion-reduce:transition-none"
                  style={{
                    width: `${progress}%`,
                    backgroundColor: "var(--app-brand-gold-deep)",
                  }}
                />
              </div>
            ) : null}

            {/* Timer */}
            <p
              className="mt-3 font-mono text-xs tabular-nums"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              {seconds}s
            </p>
          </>
        ) : phase === "success" ? (
          <>
            <p className="mt-2 text-sm" style={{ color: "var(--app-text-secondary)" }}>
              Le téléchargement démarre automatiquement.
            </p>
            <div
              className="mt-5 h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--app-surface-soft)" }}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={100}
            >
              <div
                className="h-full w-full rounded-full"
                style={{ backgroundColor: "var(--app-success)" }}
              />
            </div>
          </>
        ) : (
          // error
          <>
            <p className="mt-2 text-sm" style={{ color: "var(--app-text-secondary)" }}>
              {errorMessage?.trim() || "Une erreur est survenue lors de l'export."}
            </p>
            <div className="mt-5 flex w-full flex-col gap-2 sm:flex-row">
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex flex-1 items-center justify-center rounded-xl px-4 text-sm font-semibold transition"
                  style={{
                    minHeight: 44,
                    border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                    color: "var(--app-brand-gold-deep)",
                    backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                  }}
                >
                  Réessayer
                </button>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex flex-1 items-center justify-center rounded-xl px-4 text-sm font-medium transition"
                style={{
                  minHeight: 44,
                  border: "1px solid var(--app-border-strong)",
                  color: "var(--app-text-primary)",
                  backgroundColor: "var(--app-card-bg)",
                }}
              >
                Fermer
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return createPortal(node, document.body);
}
