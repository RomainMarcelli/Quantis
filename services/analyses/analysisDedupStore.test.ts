// File: services/analyses/analysisDedupStore.test.ts
import { describe, expect, it, vi, beforeEach } from "vitest";

// Mock de l'Admin Firestore : on pilote une chaîne collection().where().where().limit().get().
const { getAdminMock, getMock } = vi.hoisted(() => ({
  getAdminMock: vi.fn(),
  getMock: vi.fn(),
}));

vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminFirestore: getAdminMock,
}));

import { computeUploadHash, findDuplicateAnalysis } from "@/services/analyses/analysisDedupStore";

function makeFakeDb() {
  const where = vi.fn();
  const chain = {
    where: (...args: unknown[]) => {
      where(...args);
      return chain;
    },
    limit: () => chain,
    get: getMock,
  };
  return {
    db: { collection: () => chain },
    where,
  };
}

beforeEach(() => {
  getAdminMock.mockReset();
  getMock.mockReset();
});

describe("computeUploadHash", () => {
  it("est déterministe : même contenu → même hash", () => {
    const a = computeUploadHash([Buffer.from("hello world")]);
    const b = computeUploadHash([Buffer.from("hello world")]);
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });

  it("contenus différents → hash différents", () => {
    const a = computeUploadHash([Buffer.from("contenu A")]);
    const b = computeUploadHash([Buffer.from("contenu B")]);
    expect(a).not.toBe(b);
  });

  it("indépendant de l'ordre des fichiers (même lot → même hash)", () => {
    const a = computeUploadHash([Buffer.from("f1"), Buffer.from("f2")]);
    const b = computeUploadHash([Buffer.from("f2"), Buffer.from("f1")]);
    expect(a).toBe(b);
  });
});

describe("findDuplicateAnalysis", () => {
  it("renvoie la correspondance quand une analyse au même hash existe (scope Company)", async () => {
    const { db, where } = makeFakeDb();
    getAdminMock.mockReturnValue(db);
    getMock.mockResolvedValue({
      empty: false,
      docs: [
        {
          id: "analysis-1",
          data: () => ({ folderName: "Dossier 2024", createdAt: "2026-05-01T10:00:00.000Z" }),
        },
      ],
    });

    const match = await findDuplicateAnalysis({ userId: "u1", companyId: "c1", fileHash: "abc" });
    expect(match).toEqual({ id: "analysis-1", name: "Dossier 2024", date: "2026-05-01T10:00:00.000Z" });
    // Scope par companyId quand fourni.
    expect(where).toHaveBeenCalledWith("fileHash", "==", "abc");
    expect(where).toHaveBeenCalledWith("companyId", "==", "c1");
  });

  it("scope par userId quand aucune Company n'est fournie", async () => {
    const { db, where } = makeFakeDb();
    getAdminMock.mockReturnValue(db);
    getMock.mockResolvedValue({ empty: true, docs: [] });

    const match = await findDuplicateAnalysis({ userId: "u1", companyId: null, fileHash: "abc" });
    expect(match).toBeNull();
    expect(where).toHaveBeenCalledWith("userId", "==", "u1");
  });

  it("renvoie null (pas de doublon) quand rien ne correspond", async () => {
    const { db } = makeFakeDb();
    getAdminMock.mockReturnValue(db);
    getMock.mockResolvedValue({ empty: true, docs: [] });

    const match = await findDuplicateAnalysis({ userId: "u1", companyId: "c1", fileHash: "zzz" });
    expect(match).toBeNull();
  });

  it("FAIL-OPEN : renvoie null si l'Admin Firestore est indisponible", async () => {
    getAdminMock.mockImplementation(() => {
      throw new Error("Firebase Admin env missing");
    });
    const match = await findDuplicateAnalysis({ userId: "u1", companyId: "c1", fileHash: "abc" });
    expect(match).toBeNull();
  });

  it("renvoie null si le hash est vide", async () => {
    const match = await findDuplicateAnalysis({ userId: "u1", companyId: "c1", fileHash: "" });
    expect(match).toBeNull();
    expect(getAdminMock).not.toHaveBeenCalled();
  });
});
