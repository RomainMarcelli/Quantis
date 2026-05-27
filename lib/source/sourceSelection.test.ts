// File: lib/source/sourceSelection.test.ts
// Tests des helpers PURS du sélecteur de source du header (ActiveSourceBadge).
import { describe, expect, it } from "vitest";
import {
  accountingSourceHasData,
  buildAccountingSourceMenu,
  resolveFolderForActivation,
} from "@/lib/source/sourceSelection";
import { resolveDocumentsFolderToActivate } from "@/lib/source/resolveSourceAnalyses";
import type { AnalysisRecord } from "@/types/analysis";

function make(
  id: string,
  provider: "upload" | "fec" | "pennylane" | "myunisoft" | "odoo" | null,
  folderName = "Dossier principal",
  createdAt = "2026-01-01T00:00:00.000Z"
): AnalysisRecord {
  return {
    id,
    userId: "u",
    folderName,
    createdAt,
    fiscalYear: 2025,
    sourceFiles: [],
    parsedData: [],
    rawData: { byVariableCode: {}, byLineCode: {}, byLabel: {} },
    mappedData: {} as never,
    financialFacts: {} as never,
    kpis: {} as never,
    sourceMetadata: provider ? ({ provider } as never) : undefined,
  } as AnalysisRecord;
}

const penny = make("p1", "pennylane");
const uploadA = make("u1", "upload", "Cabinet A", "2026-04-10T00:00:00.000Z");
const fecA = make("f1", "fec", "Cabinet A", "2026-03-10T00:00:00.000Z");
const fecB = make("f2", "fec", "Cabinet B", "2026-05-01T00:00:00.000Z");
const legacy = make("l1", null, "Cabinet A"); // sans provider → Documents

describe("accountingSourceHasData", () => {
  it("fec : true dès qu'une analyse Documents (fec/upload/null) existe", () => {
    expect(accountingSourceHasData([uploadA], "fec")).toBe(true);
    expect(accountingSourceHasData([legacy], "fec")).toBe(true);
    expect(accountingSourceHasData([penny], "fec")).toBe(false);
  });

  it("source dynamique : true seulement si le provider correspond exactement", () => {
    expect(accountingSourceHasData([penny], "pennylane")).toBe(true);
    expect(accountingSourceHasData([penny], "myunisoft")).toBe(false);
    expect(accountingSourceHasData([uploadA, legacy], "pennylane")).toBe(false);
  });
});

describe("buildAccountingSourceMenu", () => {
  it("liste les 4 sources dans l'ordre ACCOUNTING_SOURCES", () => {
    const menu = buildAccountingSourceMenu([], null);
    expect(menu.map((m) => m.source)).toEqual(["pennylane", "myunisoft", "odoo", "fec"]);
    expect(menu.map((m) => m.label)).toEqual(["Pennylane", "MyUnisoft", "Odoo", "Documents"]);
  });

  it("marque la source active", () => {
    const menu = buildAccountingSourceMenu([penny, uploadA], "fec");
    expect(menu.find((m) => m.source === "fec")?.isActive).toBe(true);
    expect(menu.find((m) => m.source === "pennylane")?.isActive).toBe(false);
  });

  it("calcule hasData par source", () => {
    const menu = buildAccountingSourceMenu([penny, uploadA], "pennylane");
    expect(menu.find((m) => m.source === "pennylane")?.hasData).toBe(true);
    expect(menu.find((m) => m.source === "fec")?.hasData).toBe(true);
    expect(menu.find((m) => m.source === "myunisoft")?.hasData).toBe(false);
    expect(menu.find((m) => m.source === "odoo")?.hasData).toBe(false);
  });
});

describe("resolveFolderForActivation (anti-bug synthèse vide)", () => {
  it("source non-fec → toujours null", () => {
    expect(resolveFolderForActivation("pennylane", [uploadA], "Cabinet A")).toBeNull();
  });

  it("fec : conserve le dossier préféré s'il contient des analyses Documents", () => {
    expect(resolveFolderForActivation("fec", [uploadA, fecB], "Cabinet A")).toBe("Cabinet A");
  });

  it("fec : dossier préféré sans analyse → bascule sur le dossier de la plus récente", () => {
    // préféré "Cabinet Z" inexistant → fecB (2026-05-01) est la plus récente.
    expect(resolveFolderForActivation("fec", [uploadA, fecB], "Cabinet Z")).toBe("Cabinet B");
  });

  it("fec : aucune analyse Documents → null (pas de sous-sélection orpheline)", () => {
    expect(resolveFolderForActivation("fec", [penny], "Cabinet A")).toBeNull();
  });
});

describe("resolveDocumentsFolderToActivate (helper partagé)", () => {
  it("préfère le dossier fourni s'il a des analyses, sinon la plus récente", () => {
    expect(resolveDocumentsFolderToActivate([uploadA, fecA, fecB], "Cabinet A")).toBe("Cabinet A");
    expect(resolveDocumentsFolderToActivate([uploadA, fecB], "Inconnu")).toBe("Cabinet B");
  });

  it("sans dossier préféré → dossier de l'analyse Documents la plus récente", () => {
    expect(resolveDocumentsFolderToActivate([uploadA, fecB])).toBe("Cabinet B");
  });

  it("rattache les analyses sans provider (Documents) et ignore les sources dynamiques", () => {
    expect(resolveDocumentsFolderToActivate([legacy])).toBe("Cabinet A");
    expect(resolveDocumentsFolderToActivate([penny])).toBeNull();
  });
});
