// File: hooks/useBudgetsForCompany.ts
// Liste TOUS les budgets importés pour l'entreprise active (toutes années
// confondues). Utilisé par la page Documents pour afficher les budgets à
// côté des analyses comptables, avec une icône / badge distinctif.
"use client";

import { useCallback, useEffect, useState } from "react";
import { listBudgetsForCompany } from "@/services/budget/budgetStore";
import type { BudgetRecord } from "@/types/budget";

type State = {
  budgets: BudgetRecord[];
  loading: boolean;
  reload: () => Promise<void>;
};

export function useBudgetsForCompany(companyId: string | null | undefined): State {
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!companyId) {
      setBudgets([]);
      return;
    }
    setLoading(true);
    try {
      const list = await listBudgetsForCompany(companyId);
      setBudgets(list);
    } catch {
      setBudgets([]);
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { budgets, loading, reload };
}
