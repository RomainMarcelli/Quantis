// File: hooks/useBudget.ts
// Role: hook client qui charge le budget d'une entreprise pour une année
// donnée. Pattern aligné sur les autres hooks de chargement (useActiveDataSource,
// useBridgeStatus) — best-effort, retourne null tant que le fetch n'a pas répondu.
"use client";

import { useEffect, useState } from "react";
import { getBudget } from "@/services/budget/budgetStore";
import { computeKpis } from "@/services/kpiEngine";
import type { BudgetRecord } from "@/types/budget";
import type { CalculatedKpis } from "@/types/analysis";

type UseBudgetState = {
  /** Budget importé pour (companyId, fiscalYear). null = absent OU pas encore chargé. */
  budget: BudgetRecord | null;
  /** KPIs calculés sur le mappedData du budget — alimentent computePeriodComparison. */
  budgetKpis: CalculatedKpis | null;
  /** True tant que le fetch n'a pas répondu. Distinguer "loading" de "absent". */
  loading: boolean;
};

export function useBudget(
  companyId: string | null | undefined,
  fiscalYear: number | null | undefined,
): UseBudgetState {
  const [budget, setBudget] = useState<BudgetRecord | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!companyId || typeof fiscalYear !== "number" || !Number.isInteger(fiscalYear)) {
      setBudget(null);
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    void (async () => {
      try {
        const b = await getBudget(companyId, fiscalYear);
        if (!cancelled) setBudget(b);
      } catch {
        if (!cancelled) setBudget(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [companyId, fiscalYear]);

  const budgetKpis = budget ? computeKpis(budget.mappedData) : null;
  return { budget, budgetKpis, loading };
}
