// File: lib/treasury/parseTreasuryExcel.test.ts
// Sécurité de l'import Excel Trésorerie — validation stricte des en-têtes,
// des types, des bornes, et des erreurs explicites.
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseTreasuryExcel, MAX_ACCOUNTS, MAX_TRANSACTIONS } from "./parseTreasuryExcel";

function makeWorkbook(
  accountsRows: Array<Record<string, unknown>>,
  txRows: Array<Record<string, unknown>>,
  options: { renameAccounts?: string; renameTx?: string; skipAccounts?: boolean } = {},
): Buffer {
  const wb = XLSX.utils.book_new();
  if (!options.skipAccounts) {
    const sheet1 = XLSX.utils.json_to_sheet(accountsRows);
    XLSX.utils.book_append_sheet(wb, sheet1, options.renameAccounts ?? "Comptes");
  }
  const sheet2 = XLSX.utils.json_to_sheet(txRows);
  XLSX.utils.book_append_sheet(wb, sheet2, options.renameTx ?? "Transactions");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

const SAMPLE_ACCOUNTS = [
  {
    nom: "Compte Courant Principal",
    banque: "BNP Paribas",
    iban: "FR7630004000031234567890143",
    solde: 5_000,
    devise: "EUR",
    type: "courant",
  },
  {
    nom: "Livret A",
    banque: "BNP Paribas",
    iban: "FR7630004000031234567890144",
    solde: 12_500,
    devise: "EUR",
    type: "épargne",
  },
];

const SAMPLE_TX = [
  {
    date: "2026-05-01",
    compte: "Compte Courant Principal",
    libelle: "Loyer mai",
    montant: -800,
    categorie: "Loyer",
  },
  {
    date: "2026-05-15",
    compte: "Compte Courant Principal",
    libelle: "Virement salaire",
    montant: 3500,
    categorie: "Salaires",
  },
  {
    date: "2026-04-10",
    compte: "Livret A",
    libelle: "Versement épargne",
    montant: 500,
    categorie: "Épargne",
  },
];

describe("parseTreasuryExcel — chemin nominal", () => {
  it("parse correctement un fichier conforme", () => {
    const buf = makeWorkbook(SAMPLE_ACCOUNTS, SAMPLE_TX);
    const res = parseTreasuryExcel(buf, "treso.xlsx");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.accounts).toHaveLength(2);
    expect(res.transactions).toHaveLength(3);
    expect(res.accounts[0]!.name).toBe("Compte Courant Principal");
    expect(res.accounts[0]!.balance).toBe(5000);
    expect(res.accounts[0]!.type).toBe("checking");
    expect(res.accounts[1]!.type).toBe("savings");
    expect(res.transactions[0]!.amount).toBe(-800);
    // categoryId stable + label conservé
    const loyer = res.transactions[0]!;
    expect(res.categoryLabels.get(loyer.categoryId)).toBe("Loyer");
  });

  it("accepte les en-têtes avec accents/majuscules", () => {
    const accounts = SAMPLE_ACCOUNTS.map((a) => ({
      Nom: a.nom,
      Banque: a.banque,
      Iban: a.iban,
      Solde: a.solde,
      Devise: a.devise,
      Type: a.type,
    }));
    const tx = SAMPLE_TX.map((t) => ({
      Date: t.date,
      Compte: t.compte,
      Libellé: t.libelle,
      Montant: t.montant,
      Catégorie: t.categorie,
    }));
    const buf = makeWorkbook(accounts, tx);
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(true);
  });

  it("accepte les feuilles renommées « COMPTES » / « transactions »", () => {
    const buf = makeWorkbook(SAMPLE_ACCOUNTS, SAMPLE_TX, {
      renameAccounts: "COMPTES",
      renameTx: "transactions",
    });
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(true);
  });
});

describe("parseTreasuryExcel — validation stricte", () => {
  it("refuse si feuille Comptes absente", () => {
    const buf = makeWorkbook(SAMPLE_ACCOUNTS, SAMPLE_TX, {
      renameAccounts: "Wallet",
    });
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/Comptes/);
  });

  it("refuse si feuille Transactions absente", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(SAMPLE_ACCOUNTS), "Comptes");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/Transactions/);
  });

  it("refuse si en-tête solde manquant", () => {
    const broken = SAMPLE_ACCOUNTS.map((a) => {
      const { solde: _solde, ...rest } = a;
      return rest;
    });
    const buf = makeWorkbook(broken, SAMPLE_TX);
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/solde/);
  });

  it("refuse si solde non numérique", () => {
    const broken = [{ ...SAMPLE_ACCOUNTS[0]!, solde: "beaucoup" }];
    const buf = makeWorkbook(broken, SAMPLE_TX);
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/Solde invalide/);
  });

  it("refuse si montant non numérique", () => {
    const broken = [{ ...SAMPLE_TX[0]!, montant: "gros" }];
    const buf = makeWorkbook(SAMPLE_ACCOUNTS, broken);
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/Montant invalide/);
  });

  it("ignore et warning si compte de transaction inconnu", () => {
    const tx = [
      { ...SAMPLE_TX[0]!, compte: "Compte fantôme" },
      SAMPLE_TX[1]!,
    ];
    const buf = makeWorkbook(SAMPLE_ACCOUNTS, tx);
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.transactions).toHaveLength(1);
    expect(res.warnings.some((w) => /compte/i.test(w))).toBe(true);
  });

  it("ignore et warning si date invalide", () => {
    const tx = [{ ...SAMPLE_TX[0]!, date: "n'importe quoi" }, SAMPLE_TX[1]!];
    const buf = makeWorkbook(SAMPLE_ACCOUNTS, tx);
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.transactions).toHaveLength(1);
    expect(res.warnings.some((w) => /date/i.test(w))).toBe(true);
  });

  it("supporte plusieurs formats de date (DD/MM/YYYY)", () => {
    const tx = [{ ...SAMPLE_TX[0]!, date: "15/05/2026" }];
    const buf = makeWorkbook(SAMPLE_ACCOUNTS, tx);
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.transactions[0]!.date).toBe("2026-05-15");
  });

  it("refuse au-delà de MAX_ACCOUNTS", () => {
    const tooMany = Array.from({ length: MAX_ACCOUNTS + 1 }, (_, i) => ({
      ...SAMPLE_ACCOUNTS[0]!,
      nom: `Compte ${i}`,
    }));
    const buf = makeWorkbook(tooMany, SAMPLE_TX);
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/comptes/i);
  });

  it("refuse au-delà de MAX_TRANSACTIONS", () => {
    const tooMany = Array.from({ length: MAX_TRANSACTIONS + 1 }, () => SAMPLE_TX[0]!);
    const buf = makeWorkbook(SAMPLE_ACCOUNTS, tooMany);
    const res = parseTreasuryExcel(buf, "x.xlsx");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/transactions/i);
  });
});
