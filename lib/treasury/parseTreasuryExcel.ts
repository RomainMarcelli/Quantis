// File: lib/treasury/parseTreasuryExcel.ts
// Parse un fichier Excel de trésorerie en (accounts, transactions) ré-utilisables
// par le `buildBankingSummary` Bridge. Validation STRICTE des en-têtes pour
// éviter d'importer des données fantaisistes.
//
// TEMPLATE ATTENDU :
//   Feuille « Comptes » (en-têtes obligatoires sur la 1re ligne) :
//     nom | banque | iban | solde | devise | type
//   Feuille « Transactions » :
//     date | compte | libellé | montant | catégorie
//
// Les en-têtes sont normalisés (minuscules, sans accents, trim) avant comparaison
// — donc « Libellé » == « libelle » == « LIBELLÉ ».
//
// LIMITES :
//   - max 50 comptes
//   - max 10 000 transactions
//   - taille fichier ≤ 5 Mo (vérifiée AVANT le parse côté caller)

import * as XLSX from "xlsx";
import type { BankAccount, BankAccountType, BankTransaction } from "@/types/banking";

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_ACCOUNTS = 50;
export const MAX_TRANSACTIONS = 10_000;

const SHEET_ACCOUNTS = "comptes";
const SHEET_TRANSACTIONS = "transactions";

const ACCOUNT_HEADERS = ["nom", "banque", "iban", "solde", "devise", "type"] as const;
const TX_HEADERS = ["date", "compte", "libelle", "montant", "categorie"] as const;

const TYPE_ALIASES: Record<string, BankAccountType> = {
  courant: "checking",
  checking: "checking",
  "compte courant": "checking",
  epargne: "savings",
  "épargne": "savings",
  savings: "savings",
  livret: "savings",
  carte: "card",
  card: "card",
  emprunt: "loan",
  loan: "loan",
  pret: "loan",
  "prêt": "loan",
  autre: "other",
  other: "other",
};

export type ParsedTreasuryAccount = BankAccount;
export type ParsedTreasuryTransaction = BankTransaction;

export type ParseTreasuryResult =
  | {
      ok: true;
      accounts: ParsedTreasuryAccount[];
      transactions: ParsedTreasuryTransaction[];
      categoryLabels: Map<number, string>;
      sourceFileName: string;
      warnings: string[];
    }
  | { ok: false; error: string };

function normalize(s: unknown): string {
  if (s === null || s === undefined) return "";
  return String(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const cleaned = String(v).replace(/\s/g, "").replace(",", ".").replace(/€|\$|£|EUR|USD|GBP/gi, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Excel encode les dates en numéro de série. xlsx avec cellDates:true → Date object. */
function toIsoDate(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === "string") {
    const trimmed = v.trim();
    // YYYY-MM-DD direct
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    // DD/MM/YYYY
    const m = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (m) {
      const [, d, mo, y] = m;
      const yyyy = y.length === 2 ? `20${y}` : y;
      return `${yyyy}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  if (typeof v === "number") {
    // Excel serial number — 1899-12-30 epoch
    const ms = (v - 25569) * 86400 * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return null;
}

function resolveAccountType(raw: unknown): BankAccountType {
  const k = normalize(raw);
  if (TYPE_ALIASES[k]) return TYPE_ALIASES[k]!;
  return "other";
}

function hashLabelToId(label: string): number {
  // Hash stable simple (FNV-1a 32 bits, suffisant pour distinguer ~80 catégories).
  let h = 0x811c9dc5;
  for (let i = 0; i < label.length; i += 1) {
    h ^= label.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return Math.abs(h | 0) || 1;
}

/** Trouve la 1re feuille dont le nom normalisé == `target`. Insensible casse/accents. */
function findSheet(workbook: XLSX.WorkBook, target: string): string | null {
  const t = normalize(target);
  for (const name of workbook.SheetNames) {
    if (normalize(name) === t) return name;
  }
  return null;
}

function rowsAsObjects(sheet: XLSX.WorkSheet): Array<Record<string, unknown>> {
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    raw: true,
    defval: null,
  });
  // Normalize keys.
  return json.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) out[normalize(k)] = v;
    return out;
  });
}

function checkHeaders(
  rows: Array<Record<string, unknown>>,
  required: ReadonlyArray<string>,
  sheetName: string,
): string | null {
  if (rows.length === 0) return `La feuille « ${sheetName} » est vide.`;
  const cols = new Set(Object.keys(rows[0]!));
  for (const h of required) {
    if (!cols.has(h)) {
      return `La feuille « ${sheetName} » doit contenir une colonne « ${h} ». Colonnes trouvées : ${[...cols].join(", ")}.`;
    }
  }
  return null;
}

export function parseTreasuryExcel(
  buffer: Buffer,
  fileName: string,
): ParseTreasuryResult {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Fichier Excel illisible.",
    };
  }

  const accountsSheetName = findSheet(workbook, SHEET_ACCOUNTS);
  if (!accountsSheetName) {
    return {
      ok: false,
      error: `Aucune feuille « Comptes » trouvée. Feuilles présentes : ${workbook.SheetNames.join(", ")}.`,
    };
  }
  const txSheetName = findSheet(workbook, SHEET_TRANSACTIONS);
  if (!txSheetName) {
    return {
      ok: false,
      error: `Aucune feuille « Transactions » trouvée. Feuilles présentes : ${workbook.SheetNames.join(", ")}.`,
    };
  }

  const accountRows = rowsAsObjects(workbook.Sheets[accountsSheetName]!);
  const txRows = rowsAsObjects(workbook.Sheets[txSheetName]!);

  // En-têtes obligatoires
  const accErr = checkHeaders(accountRows, ACCOUNT_HEADERS, "Comptes");
  if (accErr) return { ok: false, error: accErr };
  const txErr = checkHeaders(txRows, TX_HEADERS, "Transactions");
  if (txErr) return { ok: false, error: txErr };

  // Bornes de volume
  if (accountRows.length > MAX_ACCOUNTS) {
    return { ok: false, error: `Trop de comptes (${accountRows.length} > ${MAX_ACCOUNTS}). Scinde ton import.` };
  }
  if (txRows.length > MAX_TRANSACTIONS) {
    return { ok: false, error: `Trop de transactions (${txRows.length} > ${MAX_TRANSACTIONS}). Scinde ton import.` };
  }

  // ─── Parse Comptes ──────────────────────────────────────────────────
  const accounts: ParsedTreasuryAccount[] = [];
  const accountIdByName = new Map<string, string>(); // clé = nom normalisé
  const warnings: string[] = [];

  let accountCounter = 1;
  for (const row of accountRows) {
    const name = String(row.nom ?? "").trim();
    if (!name) {
      warnings.push("Une ligne « Comptes » sans nom a été ignorée.");
      continue;
    }
    const balance = toNumber(row.solde);
    if (balance === null) {
      return {
        ok: false,
        error: `Solde invalide pour le compte « ${name} » : « ${row.solde ?? ""} ». Utilise un nombre.`,
      };
    }
    const id = `manual-acc-${accountCounter++}`;
    const account: ParsedTreasuryAccount = {
      id,
      bridgeAccountId: hashLabelToId(`${name}|${row.banque ?? ""}`),
      name,
      type: resolveAccountType(row.type),
      balance: Math.round(balance * 100) / 100,
      currency: String(row.devise ?? "EUR").toUpperCase().trim() || "EUR",
      providerName: String(row.banque ?? "").trim() || "Inconnu",
      lastRefreshedAt: new Date().toISOString(),
    };
    const iban = String(row.iban ?? "").trim();
    if (iban) account.iban = iban;
    accounts.push(account);
    accountIdByName.set(normalize(name), id);
  }

  if (accounts.length === 0) {
    return { ok: false, error: "Aucun compte valide trouvé dans la feuille « Comptes »." };
  }

  // ─── Parse Transactions ─────────────────────────────────────────────
  const transactions: ParsedTreasuryTransaction[] = [];
  const categoryLabels = new Map<number, string>();
  const today = new Date().toISOString().slice(0, 10);
  let txCounter = 1;
  let invalidDates = 0;
  let unknownAccounts = 0;

  for (const row of txRows) {
    const date = toIsoDate(row.date);
    if (!date) {
      invalidDates += 1;
      continue;
    }
    const amount = toNumber(row.montant);
    if (amount === null) {
      return {
        ok: false,
        error: `Montant invalide pour une transaction du ${date} : « ${row.montant ?? ""} ».`,
      };
    }
    const accountNameKey = normalize(row.compte);
    const accountId = accountIdByName.get(accountNameKey);
    if (!accountId) {
      unknownAccounts += 1;
      continue;
    }
    const catLabelRaw = String(row.categorie ?? "").trim() || "Autres";
    const catId = hashLabelToId(catLabelRaw.toLowerCase());
    categoryLabels.set(catId, catLabelRaw);

    transactions.push({
      id: `manual-tx-${txCounter++}`,
      bridgeTransactionId: hashLabelToId(`${accountId}|${date}|${amount}|${catLabelRaw}|${txCounter}`),
      accountId,
      amount: Math.round(amount * 100) / 100,
      date,
      description: String(row["libelle"] ?? "").trim() || "(sans libellé)",
      operationType: amount >= 0 ? "transfer" : "card",
      categoryId: catId,
      isFuture: date > today,
    });
  }

  if (invalidDates > 0) {
    warnings.push(`${invalidDates} transaction(s) ignorée(s) : date invalide.`);
  }
  if (unknownAccounts > 0) {
    warnings.push(
      `${unknownAccounts} transaction(s) ignorée(s) : le nom du compte ne correspond à aucun compte déclaré.`,
    );
  }

  return {
    ok: true,
    accounts,
    transactions,
    categoryLabels,
    sourceFileName: fileName,
    warnings,
  };
}
