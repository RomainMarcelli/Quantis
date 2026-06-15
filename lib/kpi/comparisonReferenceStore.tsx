// File: lib/kpi/comparisonReferenceStore.tsx
// Role: state global "référence de comparaison KPI" — N-1 (historique) ou
// Budget prévisionnel (FEAT_BUDGET_VS_ACTUAL).
//
// Pattern strictement identique à `comparisonModeStore` (% vs Vol.) :
//   - context React + localStorage pour persister le choix entre pages ;
//   - fallback noop hors provider → composants partagés continuent de
//     fonctionner même quand la page parente n'a pas monté le provider.
//
// Le store NE SAIT PAS si un budget existe — la décision "budget disponible
// pour cette année / entreprise" est faite par le caller via `useBudget(...)`.
// Le store ne fait que mémoriser la PRÉFÉRENCE utilisateur. La résolution
// effective (`resolveReferenceKpis`) gère le fallback si le budget manque.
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

export type ComparisonReference = "previous" | "budget";

const STORAGE_KEY = "vyzor.comparisonReference.v1";
const DEFAULT_REFERENCE: ComparisonReference = "previous";

type ComparisonReferenceContextValue = {
  reference: ComparisonReference;
  setReference: (next: ComparisonReference) => void;
};

const ComparisonReferenceContext = createContext<ComparisonReferenceContextValue | null>(null);

function readPersisted(): ComparisonReference {
  if (typeof window === "undefined") return DEFAULT_REFERENCE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "previous" || raw === "budget") return raw;
  } catch {
    /* best-effort */
  }
  return DEFAULT_REFERENCE;
}

function writePersisted(value: ComparisonReference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    /* best-effort */
  }
}

export function ComparisonReferenceProvider({ children }: { children: ReactNode }) {
  const [reference, setReferenceState] = useState<ComparisonReference>(DEFAULT_REFERENCE);

  useEffect(() => {
    const persisted = readPersisted();
    if (persisted !== reference) setReferenceState(persisted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setReference = useCallback((next: ComparisonReference) => {
    setReferenceState(next);
    writePersisted(next);
  }, []);

  const value = useMemo(
    () => ({ reference, setReference }),
    [reference, setReference],
  );

  return (
    <ComparisonReferenceContext.Provider value={value}>
      {children}
    </ComparisonReferenceContext.Provider>
  );
}

export function useComparisonReference(): ComparisonReferenceContextValue {
  const ctx = useContext(ComparisonReferenceContext);
  if (ctx) return ctx;
  return {
    reference: DEFAULT_REFERENCE,
    setReference: () => {
      /* no-op hors provider */
    },
  };
}
