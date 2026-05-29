// File: lib/synthese/synthesePeriod.test.ts
// Role: valide le filtrage des analyses par année et la génération des options de période UI.
import { describe, expect, it } from "vitest";
import type {
  AnalysisRecord,
  CalculatedKpis,
  FinancialFacts,
  MappedFinancialData,
  ParsedFileData,
  RawAnalysisData
} from "@/types/analysis";
import {
  buildSyntheseYearOptions,
  buildSyntheseYearOptionsForSource,
  filterAnalysesByYear,
  reconcileSelectedYear,
  resolveAnalysisYear,
  resolveYearForSource,
  SYNTHESIS_CURRENT_YEAR_KEY
} from "@/lib/synthese/synthesePeriod";

function opts(...years: number[]) {
  return years.map((y) => ({ value: String(y), label: String(y) }));
}

function makeAnalysis(id: string, createdAt: string, fiscalYear: number | null): AnalysisRecord {
  return {
    id,
    userId: "u1",
    folderName: "Dossier principal",
    createdAt,
    fiscalYear,
    sourceFiles: [],
    parsedData: [] as ParsedFileData[],
    rawData: {} as RawAnalysisData,
    mappedData: {} as MappedFinancialData,
    financialFacts: {} as FinancialFacts,
    kpis: {} as CalculatedKpis,
    quantisScore: null,
    uploadContext: null
  };
}

// Variante avec provider + dossier pour tester le filtrage PAR SOURCE.
function withSource(
  id: string,
  fiscalYear: number | null,
  provider: "upload" | "fec" | "pennylane" | null,
  folderName = "Dossier principal"
): AnalysisRecord {
  const base = makeAnalysis(id, `${fiscalYear ?? 2026}-01-10T00:00:00.000Z`, fiscalYear);
  return {
    ...base,
    folderName,
    sourceMetadata: provider ? ({ provider } as never) : undefined
  } as AnalysisRecord;
}

describe("resolveAnalysisYear", () => {
  it("priorise fiscalYear quand il est disponible", () => {
    const analysis = makeAnalysis("a1", "2026-01-10T00:00:00.000Z", 2025);
    expect(resolveAnalysisYear(analysis)).toBe(2025);
  });

  it("utilise createdAt si fiscalYear est absent", () => {
    const analysis = makeAnalysis("a1", "2026-01-10T00:00:00.000Z", null);
    expect(resolveAnalysisYear(analysis)).toBe(2026);
  });
});

describe("buildSyntheseYearOptions", () => {
  it("retourne uniquement les années réelles des analyses, triées desc", () => {
    const analyses = [
      makeAnalysis("a1", "2026-01-10T00:00:00.000Z", null),
      makeAnalysis("a2", "2025-02-10T00:00:00.000Z", null),
      makeAnalysis("a3", "2024-03-10T00:00:00.000Z", 2024)
    ];

    const options = buildSyntheseYearOptions(analyses, 2026);
    expect(options[0]).toEqual({ value: "2026", label: "2026" });
    expect(options[1]).toEqual({ value: "2025", label: "2025" });
    expect(options[2]).toEqual({ value: "2024", label: "2024" });
    expect(options.length).toBe(3);
  });

  it("retourne un tableau vide si aucune analyse", () => {
    const options = buildSyntheseYearOptions([], 2026);
    expect(options).toEqual([]);
  });
});

describe("buildSyntheseYearOptionsForSource (Règle 1 — années propres à la source)", () => {
  // Jeu mixte : Documents (2025 + 2052), Pennylane (2024 + 2026).
  const docs2025 = withSource("d25", 2025, "upload");
  const docs2052 = withSource("d52", 2052, "fec");
  const penny2024 = withSource("p24", 2024, "pennylane");
  const penny2026 = withSource("p26", 2026, "pennylane");
  const all = [docs2025, docs2052, penny2024, penny2026];

  it("source Documents (fec) → [2052, 2025] uniquement (pas 2026 Pennylane)", () => {
    const options = buildSyntheseYearOptionsForSource(all, "fec", null, 2026);
    expect(options.map((o) => o.value)).toEqual(["2052", "2025"]);
  });

  it("source Pennylane → [2026, 2024] uniquement (pas 2025/2052 Documents)", () => {
    const options = buildSyntheseYearOptionsForSource(all, "pennylane", null, 2026);
    expect(options.map((o) => o.value)).toEqual(["2026", "2024"]);
  });

  it("source filtrée par dossier → uniquement les années de ce dossier", () => {
    const a = withSource("a", 2023, "upload", "Cabinet A");
    const b = withSource("b", 2025, "upload", "Cabinet B");
    const options = buildSyntheseYearOptionsForSource([a, b], "fec", "Cabinet A", 2026);
    expect(options.map((o) => o.value)).toEqual(["2023"]);
  });

  it("source = null → aucune option", () => {
    expect(buildSyntheseYearOptionsForSource(all, null, null, 2026)).toEqual([]);
  });

  it("source réellement vide → aucune option (état 'aucune donnée' légitime)", () => {
    const onlyPenny = [penny2024, penny2026];
    expect(buildSyntheseYearOptionsForSource(onlyPenny, "fec", null, 2026)).toEqual([]);
  });
});

describe("reconcileSelectedYear (Règle 2 — recalage au changement de source)", () => {
  const docOptions = buildSyntheseYearOptions(
    [withSource("d25", 2025, "upload"), withSource("d52", 2052, "fec")],
    2026
  ); // [2052, 2025]
  const pennyOptions = buildSyntheseYearOptions(
    [withSource("p24", 2024, "pennylane"), withSource("p26", 2026, "pennylane")],
    2026
  ); // [2026, 2024]

  it("année absente de la nouvelle source → bascule sur la plus récente", () => {
    // Sélection 2025 (Documents) puis bascule Pennylane (qui n'a pas 2025).
    expect(reconcileSelectedYear(pennyOptions, "2025")).toBe("2026");
  });

  it("Pennylane → Documents : recale sur une année Documents valide", () => {
    expect(reconcileSelectedYear(docOptions, "2026")).toBe("2052");
  });

  it("année présente dans la nouvelle source → conservée", () => {
    const bothHave2024 = buildSyntheseYearOptions(
      [withSource("x", 2024, "pennylane"), withSource("y", 2026, "pennylane")],
      2026
    );
    expect(reconcileSelectedYear(bothHave2024, "2024")).toBe("2024");
  });

  it("état initial vide → bascule sur la plus récente", () => {
    expect(reconcileSelectedYear(docOptions, "")).toBe("2052");
  });

  it("aucune option (source vide) → ne change rien (état 'aucune donnée')", () => {
    expect(reconcileSelectedYear([], "2025")).toBe("2025");
  });
});

describe("resolveYearForSource (restauration vs recalage — anti-race)", () => {
  const documentsOptions = opts(2052, 2025); // [2052, 2025]

  it("année mémorisée présente dans les options → restaurée (prime sur le recalage)", () => {
    // LE cas du bug : retour sur Documents, mémorisé 2025, courant vide.
    expect(resolveYearForSource("2025", documentsOptions, "")).toBe("2025");
  });

  it("la valeur mémorisée prime même si une valeur courante (autre source) est passée", () => {
    // Au changement de source, `year` provient de l'ancienne source — la
    // mémorisée doit gagner, jamais options[0].
    expect(resolveYearForSource("2025", documentsOptions, "2026")).toBe("2025");
  });

  it("année mémorisée absente des options → recalage sur la plus récente", () => {
    expect(resolveYearForSource("2019", documentsOptions, "")).toBe("2052");
  });

  it("aucune mémoire + sélection courante valide (même source) → conservée", () => {
    expect(resolveYearForSource(null, documentsOptions, "2025")).toBe("2025");
  });

  it("aucune mémoire + aucune sélection valide → plus récente", () => {
    expect(resolveYearForSource(null, documentsOptions, "")).toBe("2052");
    expect(resolveYearForSource(null, documentsOptions, "1999")).toBe("2052");
  });

  it("aucune option (analyses pas encore chargées) → ne perd pas la mémoire", () => {
    expect(resolveYearForSource("2025", [], "")).toBe("2025");
    expect(resolveYearForSource(null, [], "2030")).toBe("2030");
    expect(resolveYearForSource(null, [], "")).toBe("");
  });

  it("scénario complet du bug : Documents 2025 → Pennylane → retour Documents = 2025", () => {
    const pennylaneOptions = opts(2026);
    const docs = opts(2052, 2025);
    // 1) sur Documents, mémorisé 2025 (currentSelected même source) → 2025
    expect(resolveYearForSource(null, docs, "2025")).toBe("2025");
    // 2) bascule Pennylane (changement de source) : mémorisé pennylane vide,
    //    currentSelected="" → plus récente Pennylane = 2026
    expect(resolveYearForSource(null, pennylaneOptions, "")).toBe("2026");
    // 3) retour Documents (changement de source) : mémorisé Documents = 2025,
    //    currentSelected="" → 2025 RESTAURÉ (et NON 2052)
    expect(resolveYearForSource("2025", docs, "")).toBe("2025");
  });
});

describe("filterAnalysesByYear", () => {
  it("filtre sur SYNTHESIS_CURRENT_YEAR_KEY avec l'année courante", () => {
    const analyses = [
      makeAnalysis("a1", "2026-01-10T00:00:00.000Z", null),
      makeAnalysis("a2", "2025-01-10T00:00:00.000Z", null)
    ];

    const filtered = filterAnalysesByYear(analyses, SYNTHESIS_CURRENT_YEAR_KEY, 2026);
    expect(filtered.map((analysis) => analysis.id)).toEqual(["a1"]);
  });

  it("filtre sur une année explicite", () => {
    const analyses = [
      makeAnalysis("a1", "2026-01-10T00:00:00.000Z", null),
      makeAnalysis("a2", "2025-01-10T00:00:00.000Z", null)
    ];

    const filtered = filterAnalysesByYear(analyses, "2025", 2026);
    expect(filtered.map((analysis) => analysis.id)).toEqual(["a2"]);
  });
});
