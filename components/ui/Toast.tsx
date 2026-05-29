// File: components/ui/Toast.tsx
// Role: toast discret bottom-right, fade-in/out, auto-dismiss.
//
// API minimale : le parent contrôle visibilité via `message` (null = hidden).
// Auto-dismiss côté parent — ce composant ne fait que rendre + animer.
"use client";

import { useEffect, useState } from "react";

export type ToastKind = "success" | "error" | "info";

type ToastProps = {
  /** Texte à afficher ; null/undefined → composant invisible. */
  message: string | null;
  kind?: ToastKind;
  /** Auto-dismiss en ms ; passe `null` pour désactiver. Défaut 2500 ms. */
  durationMs?: number | null;
  /** Callback appelé quand le toast a fini sa transition de sortie. */
  onDismiss?: () => void;
};

export function Toast({
  message,
  kind = "info",
  durationMs = 2500,
  onDismiss,
}: ToastProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!message) {
      setVisible(false);
      return;
    }
    // Mount → micro-tick → set visible (déclenche la transition fade-in).
    setVisible(true);
    if (durationMs === null) return;
    const timer = setTimeout(() => setVisible(false), durationMs);
    return () => clearTimeout(timer);
  }, [message, durationMs]);

  // Quand visible passe à false (auto-dismiss ou message effacé), on attend
  // la fin de la transition CSS pour appeler onDismiss.
  useEffect(() => {
    if (visible || !onDismiss) return;
    const t = setTimeout(() => onDismiss(), 220);
    return () => clearTimeout(t);
  }, [visible, onDismiss]);

  if (!message) return null;

  const bgByKind: Record<ToastKind, string> = {
    success: "rgba(34, 197, 94, 0.95)",
    error: "rgba(239, 68, 68, 0.95)",
    info: "rgba(63, 63, 70, 0.95)",
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="toast"
      data-toast-kind={kind}
      style={{
        position: "fixed",
        bottom: 24,
        right: 24,
        zIndex: 50,
        maxWidth: 360,
        padding: "10px 14px",
        borderRadius: 10,
        fontSize: 13,
        color: "#fff",
        backgroundColor: bgByKind[kind],
        boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(8px)",
        transition: "opacity 200ms ease, transform 200ms ease",
        pointerEvents: visible ? "auto" : "none",
      }}
    >
      {message}
    </div>
  );
}
