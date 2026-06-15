// File: lib/treasury/filterPresets.ts
// Filtre transactions Trésorerie + persistance des présets en localStorage,
// scopée par companyId pour éviter qu'un cabinet voit les présets d'un autre
// dossier client.
import type { BankTransaction } from "@/types/banking";

export type TreasuryDirection = "all" | "in" | "out";

export type TreasuryFilter = {
  /** ID des comptes acceptés. Vide = tous. */
  accountIds: string[];
  /** ID des catégories acceptées. Vide = toutes. */
  categoryIds: number[];
  /** Sens du flux. */
  direction: TreasuryDirection;
  /** Recherche libre sur description (case-insensitive). */
  search: string;
  /** Plage de montants en valeur absolue (filtre |amount|). null = pas de borne. */
  amountMin: number | null;
  amountMax: number | null;
  /** Plage de dates (ISO YYYY-MM-DD inclusive). null = pas de borne. */
  dateFrom: string | null;
  dateTo: string | null;
};

export const EMPTY_FILTER: TreasuryFilter = {
  accountIds: [],
  categoryIds: [],
  direction: "all",
  search: "",
  amountMin: null,
  amountMax: null,
  dateFrom: null,
  dateTo: null,
};

export function isEmptyFilter(f: TreasuryFilter): boolean {
  return (
    f.accountIds.length === 0 &&
    f.categoryIds.length === 0 &&
    f.direction === "all" &&
    f.search.trim() === "" &&
    f.amountMin === null &&
    f.amountMax === null &&
    !f.dateFrom &&
    !f.dateTo
  );
}

export type TreasuryPreset = {
  id: string;
  name: string;
  filter: TreasuryFilter;
  createdAt: string;
};

const STORAGE_PREFIX = "vyzor.treasury.presets.v1::";

function key(companyId: string): string {
  return `${STORAGE_PREFIX}${companyId}`;
}

export function loadPresets(companyId: string | null | undefined): TreasuryPreset[] {
  if (!companyId || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key(companyId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TreasuryPreset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePresets(
  companyId: string | null | undefined,
  presets: TreasuryPreset[],
): void {
  if (!companyId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key(companyId), JSON.stringify(presets));
  } catch {
    /* quota / private mode — best-effort */
  }
}

/** Filtre une liste de transactions. Pure. */
export function applyTreasuryFilter(
  transactions: ReadonlyArray<BankTransaction>,
  filter: TreasuryFilter,
): BankTransaction[] {
  const accountSet = filter.accountIds.length ? new Set(filter.accountIds) : null;
  const categorySet = filter.categoryIds.length ? new Set(filter.categoryIds) : null;
  const search = filter.search.trim().toLowerCase();

  return transactions.filter((tx) => {
    if (accountSet && !accountSet.has(tx.accountId)) return false;
    if (categorySet && !categorySet.has(tx.categoryId)) return false;
    if (filter.direction === "in" && tx.amount < 0) return false;
    if (filter.direction === "out" && tx.amount >= 0) return false;
    if (search && !tx.description.toLowerCase().includes(search)) return false;
    const abs = Math.abs(tx.amount);
    if (filter.amountMin !== null && abs < filter.amountMin) return false;
    if (filter.amountMax !== null && abs > filter.amountMax) return false;
    if (filter.dateFrom && tx.date < filter.dateFrom) return false;
    if (filter.dateTo && tx.date > filter.dateTo) return false;
    return true;
  });
}
