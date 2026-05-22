// File: components/ui/VyzorLoader.tsx
// Role: loader "marque" Vyzor — logo doré centré sur fond sombre, animé
// d'un pulse + léger scale. Conçu comme remplacement des spinners
// génériques (Loader2 lucide) sur les écrans d'attente structurels
// (auth, guards, première hydratation de page protégée).
//
// Choix DA :
//   - Logo officiel applicatif `/images/LogoV3.png` (cf. VyzorLogo.tsx).
//   - Fond `var(--app-bg)` (= #09090b en dark, flip auto en light).
//   - Texte tertiaire `var(--app-text-tertiary)` pour le message
//     optionnel — la même couleur que les sous-titres discrets du chat IA.
//
// Animation :
//   - opacité 0.55 → 1.0 + scale 0.96 → 1.04
//   - 1800ms, ease-in-out, infinite
//   - `prefers-reduced-motion: reduce` → animation désactivée, logo
//     reste à pleine opacité (pas de saut).
//
// Accessibilité :
//   - `role="status"` + `aria-live="polite"` + `aria-label` localisé
//     pour les lecteurs d'écran.
//   - Le logo `<Image>` a son `alt` propre via le composant Next/Image.
//
// Le style est inline (balise <style>) pour rester self-contained : pas
// d'ajout au globals.css, le composant est portable.
"use client";

import Image from "next/image";

interface VyzorLoaderProps {
  /** Texte optionnel affiché sous le logo (couleur tertiaire). */
  message?: string;
  /**
   * Plein écran (true, défaut) : remplit la viewport.
   * Inline (false) : remplit son conteneur via min-h-[40vh].
   */
  fullScreen?: boolean;
}

export function VyzorLoader({
  message,
  fullScreen = true,
}: VyzorLoaderProps) {
  const containerClass = fullScreen
    ? "grid min-h-screen w-full place-items-center"
    : "grid min-h-[40vh] w-full place-items-center";

  const ariaLabel = message ?? "Chargement";

  return (
    <div
      className={containerClass}
      style={{ backgroundColor: "var(--app-bg)" }}
      role="status"
      aria-live="polite"
      aria-label={ariaLabel}
    >
      <div className="flex flex-col items-center gap-4">
        <span className="vyzor-loader-pulse inline-flex items-center justify-center">
          <Image
            src="/images/LogoV3.png"
            alt="Logo Vyzor"
            width={72}
            height={72}
            priority
            className="h-[72px] w-[72px] object-contain"
            draggable={false}
          />
        </span>
        {message ? (
          <p
            className="text-xs"
            style={{ color: "var(--app-text-tertiary)" }}
          >
            {message}
          </p>
        ) : null}
      </div>

      <style>{`
        .vyzor-loader-pulse {
          animation: vyzor-loader-pulse 1.8s ease-in-out infinite;
          will-change: opacity, transform;
          filter: drop-shadow(0 0 16px rgb(197 160 89 / 18%));
        }
        @keyframes vyzor-loader-pulse {
          0%, 100% { opacity: 0.55; transform: scale(0.96); }
          50%      { opacity: 1;    transform: scale(1.04); }
        }
        @media (prefers-reduced-motion: reduce) {
          .vyzor-loader-pulse {
            animation: none;
            opacity: 1;
            transform: none;
          }
        }
      `}</style>
    </div>
  );
}
