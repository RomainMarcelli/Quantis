// File: components/ui/VyzorLoader.tsx
// Role: loader réutilisable aux couleurs Vyzor — remplace les "Chargement de
// la session…" bruts et les <Loader2 /> nus disséminés dans les écrans
// d'auth et d'activation (cf. BATCH_SYNC_LOADER_QUALITY §2).
//
// Direction artistique
// --------------------
// - Tokens DA `--app-*` exclusivement (jamais de couleur en dur) → flip
//   dark/light automatique.
// - Anneau or doux qui tourne autour d'un cercle creux : sobre, premium,
//   cohérent avec l'identité ribbon-doré.
// - `prefers-reduced-motion` : on neutralise l'animation et on rend un
//   simple pulse opacity (pas de rotation infinie qui peut gêner).
// - Accessible : role="status" + aria-live="polite" + aria-label.
//
// Variantes
// ---------
// - `variant="fullscreen"` : overlay centré plein écran (cas AuthGate /
//   ActivateView pendant le chargement initial).
// - `variant="inline"`     : bloc inline, taille au choix (cas widgets,
//   tuiles, panneaux qui restent dans le flux).
"use client";

import type { CSSProperties } from "react";

type VyzorLoaderProps = {
  /** Message optionnel affiché sous le loader. Reste discret. */
  message?: string;
  /** "fullscreen" = overlay plein écran centré ; "inline" = bloc dans le flux. */
  variant?: "fullscreen" | "inline";
  /** Taille du cercle (px). Défaut adapté à chaque variante. */
  size?: number;
  /** Classe additionnelle pour le conteneur. */
  className?: string;
};

export function VyzorLoader({
  message,
  variant = "inline",
  size,
  className = "",
}: VyzorLoaderProps) {
  const effectiveSize = size ?? (variant === "fullscreen" ? 56 : 28);
  const ringThickness = Math.max(2, Math.round(effectiveSize / 14));

  // L'animation est définie inline (keyframes injectés via <style scoped>)
  // pour éviter d'avoir à modifier globals.css. Le motion-reduce coupe la
  // rotation et tombe sur un pulse opacité doux.
  const spinnerStyle: CSSProperties = {
    width: effectiveSize,
    height: effectiveSize,
    borderRadius: "9999px",
    border: `${ringThickness}px solid rgb(var(--app-brand-gold-deep-rgb) / 18%)`,
    borderTopColor: "var(--app-brand-gold-deep)",
    borderRightColor: "var(--app-brand-gold-deep)",
    animation: "vyzor-loader-spin 0.9s linear infinite",
    boxShadow: "0 0 24px rgb(var(--app-brand-gold-deep-rgb) / 12%)",
  };

  const inner = (
    <div
      role="status"
      aria-live="polite"
      aria-label={message ?? "Chargement en cours"}
      className={`inline-flex flex-col items-center justify-center gap-3 motion-reduce:[animation-duration:0ms] ${className}`.trim()}
      data-vyzor-loader={variant}
    >
      <span style={spinnerStyle} className="motion-reduce:animate-pulse" />
      {message ? (
        <p
          className="text-xs"
          style={{ color: "var(--app-text-secondary)" }}
        >
          {message}
        </p>
      ) : null}
      <style>{`
        @keyframes vyzor-loader-spin {
          0%   { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        /* Respect prefers-reduced-motion : on retire la rotation et on
           laisse motion-reduce:animate-pulse prendre la main visuellement. */
        @media (prefers-reduced-motion: reduce) {
          [data-vyzor-loader] > span {
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );

  if (variant === "fullscreen") {
    return (
      <main
        className="grid min-h-screen w-full place-items-center"
        style={{ backgroundColor: "var(--app-bg)" }}
      >
        {inner}
      </main>
    );
  }
  return inner;
}
