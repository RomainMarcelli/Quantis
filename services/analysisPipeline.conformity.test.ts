// File: services/analysisPipeline.conformity.test.ts
// Vérifie le CÂBLAGE de la validation de conformité dans runAnalysisPipeline :
//   - throw DocumentNotConformError quand le verdict est négatif (force=false)
//   - bypass (pas de throw) quand force=true
//   - passe normalement quand le verdict est positif
//
// On utilise la branche FEC (auto-contenue : parseFec + agrégateurs purs, sans
// Anthropic/Document AI/Firebase) et on MOCKE validateDocumentConformity pour
// piloter le verdict de façon déterministe.

import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/services/documentConformity", () => ({
  validateDocumentConformity: vi.fn(),
}));

import { runAnalysisPipeline, DocumentNotConformError } from "@/services/analysisPipeline";
import { validateDocumentConformity } from "@/services/documentConformity";
import type { UploadedBinaryFile } from "@/services/parsers/fileParser";

const mockValidate = vi.mocked(validateDocumentConformity);

// FEC minimal valide (18 colonnes, séparateur `|`), une écriture de vente
// équilibrée (client 411 / ventes 707).
const FEC_HEADER =
  "JournalCode|JournalLib|EcritureNum|EcritureDate|CompteNum|CompteLib|CompAuxNum|CompAuxLib|PieceRef|PieceDate|EcritureLib|Debit|Credit|EcritureLet|DateLet|ValidDate|Montantdevise|Idevise";
const FEC_ROWS = [
  "VT|Ventes|1|20230115|411000|Clients|||F1|20230115|Vente|1200,00|0,00|||20230115||",
  "VT|Ventes|1|20230115|707000|Ventes de marchandises|||F1|20230115|Vente|0,00|1200,00|||20230115||",
];
const FEC_CONTENT = [FEC_HEADER, ...FEC_ROWS].join("\n");

function fecFile(): UploadedBinaryFile {
  const buffer = Buffer.from(FEC_CONTENT, "utf8");
  return {
    name: "export.fec.txt",
    mimeType: "text/plain",
    size: buffer.byteLength,
    type: "fec",
    buffer,
  };
}

function baseParams(force?: boolean) {
  return {
    userId: "user-test",
    folderName: "Dossier test",
    files: [fecFile()],
    ...(force !== undefined ? { force } : {}),
  };
}

beforeEach(() => {
  mockValidate.mockReset();
});

describe("runAnalysisPipeline — validation de conformité (branche FEC)", () => {
  it("throw DocumentNotConformError quand le document est non conforme (force=false)", async () => {
    mockValidate.mockReturnValue({
      ok: false,
      detectedType: "previsionnel",
      reason: "Document prévisionnel détecté.",
      signals: ["claude:previsionnel(0.9)"],
      confidence: 0.9,
    });

    await expect(runAnalysisPipeline(baseParams())).rejects.toBeInstanceOf(DocumentNotConformError);
  });

  it("expose le verdict dans l'erreur (reason + detectedType)", async () => {
    mockValidate.mockReturnValue({
      ok: false,
      detectedType: "previsionnel",
      reason: "Document prévisionnel détecté.",
      signals: ["keywords:hypothese"],
      confidence: 0.8,
    });

    await runAnalysisPipeline(baseParams()).then(
      () => {
        throw new Error("aurait dû throw");
      },
      (err: unknown) => {
        expect(err).toBeInstanceOf(DocumentNotConformError);
        const e = err as DocumentNotConformError;
        expect(e.verdict.detectedType).toBe("previsionnel");
        expect(e.verdict.reason).toMatch(/prévisionnel/i);
      },
    );
  });

  it("force=true BYPASS le blocage (résout malgré un verdict négatif)", async () => {
    mockValidate.mockReturnValue({
      ok: false,
      detectedType: "previsionnel",
      reason: "Document prévisionnel détecté.",
      signals: [],
      confidence: 0.9,
    });

    const draft = await runAnalysisPipeline(baseParams(true));
    expect(draft).toBeTruthy();
    expect(draft.kpis).toBeTruthy(); // computeKpis a bien été atteint
  });

  it("passe normalement quand le verdict est positif (compte conforme)", async () => {
    mockValidate.mockReturnValue({ ok: true, signals: [], confidence: 0 });

    const draft = await runAnalysisPipeline(baseParams());
    expect(draft).toBeTruthy();
    expect(draft.sourceMetadata.provider).toBe("fec");
  });
});
