// File: lib/kpi/comparisonModeStore.tsx
// Role: state global "mode d'affichage de la comparaison période précédente".
// Deux valeurs :
//   - "percent" : variation en %  (legacy — comportement historique de
//                 l'app, ex. "+5,2 %"). Reste la valeur par défaut pour
//                 ne pas surprendre les utilisateurs existants.
//   - "volume"  : variation en valeur absolue avec l'unité du KPI
//                 (ex. "-2 000 €"). Nouveau choix d'affichage.
//
// Persistance localStorage pour conserver la préférence d'une page à
// l'autre et au refresh. Pattern identique à `selectedYearStore` /
// `useSidebarCollapsedPreference`.
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type ComparisonMode = "percent" | "volume";

const STORAGE_KEY = "vyzor.comparisonMode.v1";
const DEFAULT_MODE: ComparisonMode = "percent";

type ComparisonModeContextValue = {
  mode: ComparisonMode;
  setMode: (mode: ComparisonMode) => void;
  toggle: () => void;
};

const ComparisonModeContext = createContext<ComparisonModeContextValue | null>(null);

function readPersisted(): ComparisonMode {
  if (typeof window === "undefined") return DEFAULT_MODE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "percent" || raw === "volume") return raw;
  } catch {
    /* best-effort */
  }
  return DEFAULT_MODE;
}

function writePersisted(mode: ComparisonMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* best-effort */
  }
}

export function ComparisonModeProvider({ children }: { children: ReactNode }) {
  // Hydratation depuis localStorage au mount (évite mismatch SSR/CSR : on
  // initialise au défaut, puis on relit côté client dans l'effet).
  const [mode, setModeState] = useState<ComparisonMode>(DEFAULT_MODE);

  useEffect(() => {
    const persisted = readPersisted();
    if (persisted !== mode) setModeState(persisted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setMode = useCallback((next: ComparisonMode) => {
    setModeState(next);
    writePersisted(next);
  }, []);

  const toggle = useCallback(() => {
    setModeState((prev) => {
      const next: ComparisonMode = prev === "percent" ? "volume" : "percent";
      writePersisted(next);
      return next;
    });
  }, []);

  const value = useMemo(() => ({ mode, setMode, toggle }), [mode, setMode, toggle]);

  return (
    <ComparisonModeContext.Provider value={value}>
      {children}
    </ComparisonModeContext.Provider>
  );
}

/**
 * Lit le mode courant. Hors `ComparisonModeProvider`, retourne un fallback
 * `{mode: "percent", setMode: noop, toggle: noop}` — permet aux composants
 * partagés (KpiCardLayout) de consommer le mode SANS dépendre du fait que
 * la page parente ait monté le provider. Aucun crash, comportement par
 * défaut = ancien (% uniquement).
 */
export function useComparisonMode(): ComparisonModeContextValue {
  const ctx = useContext(ComparisonModeContext);
  if (ctx) return ctx;
  return {
    mode: DEFAULT_MODE,
    setMode: () => {
      /* no-op hors provider */
    },
    toggle: () => {
      /* no-op hors provider */
    },
  };
}
