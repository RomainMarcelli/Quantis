// File: components/auth/AuthBackground.tsx
// Fond partagé de TOUTES les pages hors-cockpit (login, signup, invitation,
// activation, reset, etc.) : fond dark, grid animée, halos dorés pulsants,
// vignette. Les pages n'enveloppent que leur carte avec ce composant — elles
// ne gèrent plus le fond elles-mêmes (design system unifié).
"use client";

import type { ReactNode } from "react";

export function AuthBackground({ children }: { children: ReactNode }) {
  return (
    <div className="vy-outer">
      <div className="vy-grid" aria-hidden />
      <div className="vy-glow vy-glow-1" aria-hidden />
      <div className="vy-glow vy-glow-2" aria-hidden />
      <div className="vy-vignette" aria-hidden />
      <div className="vy-content">{children}</div>

      <style jsx>{`
        .vy-outer {
          position: relative;
          min-height: 100vh;
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 32px 24px;
          background: #09090b;
          overflow: hidden;
          font-family: "Inter", system-ui, -apple-system, sans-serif;
        }
        .vy-grid {
          position: absolute;
          inset: -2px;
          background-image: linear-gradient(rgba(255, 255, 255, 0.028) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255, 255, 255, 0.028) 1px, transparent 1px);
          background-size: 48px 48px;
          mask-image: radial-gradient(circle at 50% 45%, #000 0%, #000 30%, transparent 75%);
          -webkit-mask-image: radial-gradient(circle at 50% 45%, #000 0%, #000 30%, transparent 75%);
          animation: vy-grid-drift 32s linear infinite;
        }
        @keyframes vy-grid-drift {
          to {
            background-position: 48px 48px, 48px 48px;
          }
        }
        .vy-glow {
          position: absolute;
          border-radius: 50%;
          filter: blur(48px);
          pointer-events: none;
        }
        .vy-glow-1 {
          top: -120px;
          right: -80px;
          width: 460px;
          height: 460px;
          background: radial-gradient(circle, rgba(197, 160, 89, 0.18), rgba(197, 160, 89, 0) 70%);
          animation: vy-pulse 7s ease-in-out infinite;
        }
        .vy-glow-2 {
          bottom: -140px;
          left: -70px;
          width: 420px;
          height: 420px;
          background: radial-gradient(circle, rgba(197, 160, 89, 0.1), rgba(197, 160, 89, 0) 70%);
          animation: vy-pulse 10s ease-in-out infinite 2s;
        }
        @keyframes vy-pulse {
          0%,
          100% {
            opacity: 0.5;
            transform: scale(1);
          }
          50% {
            opacity: 1;
            transform: scale(1.08);
          }
        }
        .vy-vignette {
          position: absolute;
          inset: 0;
          pointer-events: none;
          background: radial-gradient(ellipse at center, transparent 45%, rgba(0, 0, 0, 0.6) 100%);
        }
        .vy-content {
          position: relative;
          z-index: 1;
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        @media (prefers-reduced-motion: reduce) {
          .vy-grid,
          .vy-glow-1,
          .vy-glow-2 {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}
