// File: services/parsers/fiscalYearExtractor.test.ts
// Role: garantir que l'extraction d'année prend la date de clôture explicite
// et IGNORE les numéros de formulaires Cerfa de la liasse fiscale française.
import { describe, expect, it } from "vitest";
import {
  extractFiscalYearFromText,
  extractFiscalYearFromValue,
} from "./fiscalYearExtractor";

const MAX_YEAR = 2030;

describe("extractFiscalYearFromText — date de clôture prioritaire", () => {
  it("retourne 2025 pour 'Exercice clos le 31/12/2025 — Liasse fiscale 2050' (le bug initial)", () => {
    const text = "Exercice clos le 31/12/2025\nLiasse fiscale 2050";
    expect(extractFiscalYearFromText(text, { maxYear: MAX_YEAR })).toBe(2025);
  });

  it("retourne 2026 pour 'Exercice clos le 31/12/2026 — formulaire 2050'", () => {
    const text = "Société X — exercice clos le 31/12/2026\nformulaire 2050-SD";
    expect(extractFiscalYearFromText(text, { maxYear: MAX_YEAR })).toBe(2026);
  });

  it("gère l'exercice décalé 'période du 01/04/2023 au 31/03/2024' → 2024", () => {
    const text = "Période du 01/04/2023 au 31/03/2024";
    expect(extractFiscalYearFromText(text, { maxYear: MAX_YEAR })).toBe(2024);
  });

  it("reconnaît 'clôture au 31/12/2025'", () => {
    expect(extractFiscalYearFromText("Date de clôture au 31/12/2025", { maxYear: MAX_YEAR })).toBe(2025);
  });
});

describe("extractFiscalYearFromText — exclusion des n° de formulaires", () => {
  it("ignore 'formulaire 2052' et 'imprimé 2033' quand pas de date de clôture", () => {
    const text = "Voir formulaire 2052 et imprimé 2033 ci-joints. Exercice 2024.";
    expect(extractFiscalYearFromText(text, { maxYear: MAX_YEAR })).toBe(2024);
  });

  it("ignore 'Cerfa n° 2050-SD'", () => {
    const text = "Bilan Cerfa n° 2050-SD\nexercice 2024";
    expect(extractFiscalYearFromText(text, { maxYear: MAX_YEAR })).toBe(2024);
  });

  it("ignore 'tableau 2053' et 'liasse 2065'", () => {
    const text = "tableau 2053 — liasse 2065. Année 2023.";
    expect(extractFiscalYearFromText(text, { maxYear: MAX_YEAR })).toBe(2023);
  });

  it("retourne null si seul un n° de formulaire est présent", () => {
    expect(extractFiscalYearFromText("Liasse fiscale formulaire 2050", { maxYear: MAX_YEAR })).toBeNull();
  });
});

describe("extractFiscalYearFromText — fallback générique", () => {
  it("retient 2024 pour 'exercice 2024' (pas de régression)", () => {
    expect(extractFiscalYearFromText("Exercice 2024", { maxYear: MAX_YEAR })).toBe(2024);
  });

  it("retient l'année la plus récente parmi plusieurs mentions hors formulaire", () => {
    const text = "Comparatif exercice 2023 vs exercice 2024";
    expect(extractFiscalYearFromText(text, { maxYear: MAX_YEAR })).toBe(2024);
  });

  it("retourne null sur texte vide ou non pertinent", () => {
    expect(extractFiscalYearFromText("", { maxYear: MAX_YEAR })).toBeNull();
    expect(extractFiscalYearFromText("Aucune date ici.", { maxYear: MAX_YEAR })).toBeNull();
  });

  it("rejette une année hors plage de plausibilité (ex: 2099)", () => {
    expect(extractFiscalYearFromText("Mention isolée 2099", { maxYear: MAX_YEAR })).toBeNull();
  });
});

describe("extractFiscalYearFromValue", () => {
  it("rejette un nombre brut correspondant à un n° de formulaire (2050)", () => {
    expect(extractFiscalYearFromValue(2050, { maxYear: MAX_YEAR })).toBeNull();
    expect(extractFiscalYearFromValue(2052, { maxYear: MAX_YEAR })).toBeNull();
    expect(extractFiscalYearFromValue(2033, { maxYear: MAX_YEAR })).toBeNull();
  });

  it("accepte un nombre brut plausible (2024)", () => {
    expect(extractFiscalYearFromValue(2024, { maxYear: MAX_YEAR })).toBe(2024);
  });

  it("accepte une Date", () => {
    expect(extractFiscalYearFromValue(new Date(Date.UTC(2025, 11, 31)), { maxYear: MAX_YEAR })).toBe(2025);
  });

  it("rejette null / undefined / objets quelconques", () => {
    expect(extractFiscalYearFromValue(null, { maxYear: MAX_YEAR })).toBeNull();
    expect(extractFiscalYearFromValue(undefined, { maxYear: MAX_YEAR })).toBeNull();
    expect(extractFiscalYearFromValue({}, { maxYear: MAX_YEAR })).toBeNull();
  });

  it("délègue au parseur de texte pour une chaîne", () => {
    expect(
      extractFiscalYearFromValue("Exercice clos le 31/12/2025 — liasse 2050", { maxYear: MAX_YEAR })
    ).toBe(2025);
  });
});
