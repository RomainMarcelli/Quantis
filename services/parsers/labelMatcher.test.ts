// File: services/parsers/labelMatcher.test.ts
// Couvre le matching strict (frontières de mots), la politique longest-wins,
// les exclusions, et parseStrictAmount (anti-bug "sous-titre géant").
import { describe, expect, it } from "vitest";
import {
  findBestKeywordMatch,
  labelContainsKeyword,
  normalizeLabelForMatch,
  parseStrictAmount,
  type KeywordEntry,
} from "./labelMatcher";

describe("normalizeLabelForMatch", () => {
  it("retire les diacritiques et met en lowercase", () => {
    expect(normalizeLabelForMatch("Résultat d'EXPLOITATION")).toBe("resultat d'exploitation");
    expect(normalizeLabelForMatch("  Capitaux propres  ")).toBe("capitaux propres");
  });
});

describe("labelContainsKeyword — frontières de mots", () => {
  it("'capitaux propres' NE matche PAS le keyword 'ca' (frontière échouée)", () => {
    expect(labelContainsKeyword("capitaux propres", "ca")).toBe(false);
  });

  it("'fiscale 2050' NE matche PAS 'ca' (le 'ca' de fiscale n'est pas un mot)", () => {
    expect(labelContainsKeyword("fiscale 2050", "ca")).toBe(false);
  });

  it("'chiffre d'affaires' matche le keyword 'chiffre d'affaires'", () => {
    expect(labelContainsKeyword("chiffre d'affaires", "chiffre d'affaires")).toBe(true);
  });

  it("'charges de personnel' matche 'charges' (mot entier)", () => {
    expect(labelContainsKeyword("charges de personnel", "charges")).toBe(true);
  });

  it("'capitaux propres' matche 'capitaux propres' (exact)", () => {
    expect(labelContainsKeyword("capitaux propres", "capitaux propres")).toBe(true);
  });

  it("'ca' (label seul) matche 'ca' (exact)", () => {
    expect(labelContainsKeyword("ca", "ca")).toBe(true);
  });
});

describe("findBestKeywordMatch — politique longest-wins", () => {
  const entries: ReadonlyArray<KeywordEntry<"revenue" | "expenses" | "payroll">> = [
    {
      key: "revenue",
      keywords: ["chiffre d'affaires", "ventes"],
      exclude: ["capitaux", "passif"],
    },
    {
      key: "expenses",
      keywords: ["charges d'exploitation", "charges"],
    },
    {
      key: "payroll",
      keywords: ["charges de personnel", "salaires"],
    },
  ];

  it("'Chiffre d'affaires' → revenue", () => {
    expect(findBestKeywordMatch("Chiffre d'affaires", entries)?.key).toBe("revenue");
  });

  it("'Capitaux propres' → null (exclu par 'capitaux' sur revenue, pas matché ailleurs)", () => {
    expect(findBestKeywordMatch("Capitaux propres", entries)).toBeNull();
  });

  it("'Charges' → expenses (seul 'charges' matche)", () => {
    expect(findBestKeywordMatch("Charges", entries)?.key).toBe("expenses");
  });

  it("'Charges de personnel' → payroll (longest keyword wins sur 'charges')", () => {
    const result = findBestKeywordMatch("Charges de personnel", entries);
    expect(result?.key).toBe("payroll");
    expect(result?.matchedKeyword).toBe("charges de personnel");
  });

  it("'Charges d'exploitation' → expenses (\"charges d'exploitation\" plus long que \"charges\")", () => {
    const result = findBestKeywordMatch("Charges d'exploitation", entries);
    expect(result?.key).toBe("expenses");
    expect(result?.matchedKeyword).toBe("charges d'exploitation");
  });

  it("exclusion 'fiscale' protège revenue d'un libellé liasse fiscale", () => {
    const e: KeywordEntry<"revenue">[] = [
      { key: "revenue", keywords: ["ca"], exclude: ["fiscale"] },
    ];
    expect(findBestKeywordMatch("Liasse fiscale 2050 ca rapport", e)).toBeNull();
  });
});

describe("parseStrictAmount — anti sous-titre géant", () => {
  it("nombre brut → renvoyé tel quel", () => {
    expect(parseStrictAmount(1850000)).toBe(1850000);
    expect(parseStrictAmount(-12345.67)).toBe(-12345.67);
  });

  it("'1 850 000' (espaces milliers) → 1850000", () => {
    expect(parseStrictAmount("1 850 000")).toBe(1850000);
  });

  it("'1 234,56' (virgule décimale FR) → 1234.56", () => {
    expect(parseStrictAmount("1 234,56")).toBe(1234.56);
  });

  it("'1.234.567,89' (FR points milliers + virgule décimale) → 1234567.89", () => {
    expect(parseStrictAmount("1.234.567,89")).toBe(1234567.89);
  });

  it("REFUSE 'Exercice clos le 31/12/2025 — SIREN 123 456 789 — liasse fiscale 2050'", () => {
    // Le bug initial produisait ~3.11e20 — désormais null car la chaîne contient des lettres.
    expect(parseStrictAmount("Exercice clos le 31/12/2025 — SIREN 123 456 789 — liasse fiscale 2050")).toBeNull();
  });

  it("REFUSE un titre 'TECHNOFROID SARL — Comptes annuels 2025'", () => {
    expect(parseStrictAmount("TECHNOFROID SARL — Comptes annuels 2025")).toBeNull();
  });

  it("REFUSE null/undefined/objet", () => {
    expect(parseStrictAmount(null)).toBeNull();
    expect(parseStrictAmount(undefined)).toBeNull();
    expect(parseStrictAmount({})).toBeNull();
  });

  it("REFUSE une chaîne avec plusieurs '-' (formats date)", () => {
    expect(parseStrictAmount("31-12-2025")).toBeNull();
  });
});
