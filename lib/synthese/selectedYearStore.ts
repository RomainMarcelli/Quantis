// File: lib/synthese/selectedYearStore.ts
// Role: mémorisation DURABLE (localStorage) de l'exercice sélectionné, PAR
// source comptable. Partagé entre /synthese, /analysis (et toute vue data) pour
// que l'année choisie soit conservée d'une page à l'autre.
//
// Pourquoi PAR source : les années disponibles diffèrent d'une source à l'autre
// (Documents peut avoir 2025/2026, Pennylane seulement 2026). On ne doit jamais
// faire fuiter l'année d'une source vers une autre. La clé est donc indexée par
// `AccountingSource`.
"use client";

import type { AccountingSource } from "@/types/dataSources";

const STORAGE_KEY = "vyzor.selectedFiscalYear.v1";

type YearBySource = Partial<Record<AccountingSource, string>>;

function readMap(): YearBySource {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as YearBySource) : {};
  } catch {
    return {};
  }
}

/** Année mémorisée pour cette source, ou null si aucune. */
export function readStoredYear(source: AccountingSource): string | null {
  return readMap()[source] ?? null;
}

/** Mémorise l'année pour cette source (best-effort, ignore les valeurs vides). */
export function writeStoredYear(source: AccountingSource, year: string): void {
  if (typeof window === "undefined" || !year) return;
  try {
    const map = readMap();
    if (map[source] === year) return;
    map[source] = year;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // best-effort : pas critique si le localStorage est indisponible.
  }
}
