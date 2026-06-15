// File: hooks/useExportLoading.ts
// Role: contrôleur d'état partagé pour la modale d'export (ExportLoadingModal).
// Branche n'importe quel déclencheur d'export (/api/reports/*) sur la modale :
// `run(task)` passe en phase "running", attend la tâche, puis bascule en
// "success" ou "error". `retry` rejoue la dernière tâche, `close` réinitialise.
"use client";

import { useCallback, useRef, useState } from "react";

export type ExportLoadingPhase = "idle" | "running" | "success" | "error";

export type ExportRunResult = { ok: true } | { ok: false; error: Error };

export type ExportLoadingController = {
  phase: ExportLoadingPhase;
  errorMessage: string | null;
  /** Exécute la tâche d'export ; gère running → success/error. */
  run: (task: () => Promise<void>) => Promise<ExportRunResult>;
  /** Rejoue la dernière tâche passée à `run`. */
  retry: () => void;
  /** Ferme la modale (retour en "idle"). */
  close: () => void;
};

export function useExportLoading(): ExportLoadingController {
  const [phase, setPhase] = useState<ExportLoadingPhase>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const lastTaskRef = useRef<(() => Promise<void>) | null>(null);

  const run = useCallback(async (task: () => Promise<void>): Promise<ExportRunResult> => {
    lastTaskRef.current = task;
    setErrorMessage(null);
    setPhase("running");
    try {
      await task();
      setPhase("success");
      return { ok: true };
    } catch (err) {
      const error =
        err instanceof Error ? err : new Error("Une erreur est survenue lors de l'export.");
      setErrorMessage(error.message);
      setPhase("error");
      return { ok: false, error };
    }
  }, []);

  const retry = useCallback(() => {
    const task = lastTaskRef.current;
    if (task) void run(task);
  }, [run]);

  const close = useCallback(() => {
    setPhase("idle");
    setErrorMessage(null);
  }, []);

  return { phase, errorMessage, run, retry, close };
}
