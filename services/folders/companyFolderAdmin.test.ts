// File: services/folders/companyFolderAdmin.test.ts
// Tests unitaires du helper de création auto du dossier d'entreprise.
// Fake Firestore in-memory (Admin SDK mocké) — même approche que
// services/companies/companyStore.test.ts.

import { beforeEach, describe, expect, it, vi } from "vitest";

function makeFakeFirestore() {
  const collections = new Map<string, Map<string, Record<string, unknown>>>();
  let nextId = 0;

  function getCol(name: string) {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name)!;
  }

  function makeQuery(name: string, filters: Array<{ field: string; value: unknown }>) {
    return {
      async get() {
        const col = getCol(name);
        const docs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
        for (const [id, data] of col.entries()) {
          if (filters.every((f) => data[f.field] === f.value)) {
            docs.push({ id, data: () => data });
          }
        }
        return { docs, size: docs.length };
      },
    };
  }

  return {
    collection(name: string) {
      return {
        doc(id?: string) {
          const docId = id ?? `auto-${++nextId}`;
          return {
            id: docId,
            async set(payload: Record<string, unknown>) {
              getCol(name).set(docId, payload);
            },
          };
        },
        where(field: string, _op: string, value: unknown) {
          return makeQuery(name, [{ field, value }]);
        },
      };
    },
    _col(name: string) {
      return getCol(name);
    },
    _reset() {
      collections.clear();
      nextId = 0;
    },
  };
}

const fakeDb = makeFakeFirestore();

vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminFirestore: () => fakeDb,
}));

vi.mock("firebase-admin/firestore", () => ({
  Timestamp: {
    now: () => ({ seconds: 1_700_000_000, nanoseconds: 0, _isTimestamp: true }),
  },
}));

import { ensureCompanyFolder } from "@/services/folders/companyFolderAdmin";

beforeEach(() => {
  fakeDb._reset();
});

describe("ensureCompanyFolder", () => {
  it("crée un dossier au nom de l'entreprise, scopé sur le companyId", async () => {
    const res = await ensureCompanyFolder({ userId: "u1", companyId: "co-A", companyName: "ACME" });
    expect(res.created).toBe(true);
    expect(res.folderId).toBeTruthy();

    const folders = [...fakeDb._col("folders").values()];
    expect(folders).toHaveLength(1);
    expect(folders[0]).toMatchObject({
      userId: "u1",
      companyId: "co-A",
      name: "ACME",
      nameLower: "acme",
    });
  });

  it("est idempotent : un 2e appel ne crée pas de doublon", async () => {
    const first = await ensureCompanyFolder({ userId: "u1", companyId: "co-A", companyName: "ACME" });
    const second = await ensureCompanyFolder({ userId: "u1", companyId: "co-A", companyName: "ACME" });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.folderId).toBe(first.folderId);
    expect([...fakeDb._col("folders").values()]).toHaveLength(1);
  });

  it("idempotence insensible à la casse / aux espaces", async () => {
    await ensureCompanyFolder({ userId: "u1", companyId: "co-A", companyName: "ACME" });
    const dup = await ensureCompanyFolder({ userId: "u1", companyId: "co-A", companyName: "  acme  " });
    expect(dup.created).toBe(false);
    expect([...fakeDb._col("folders").values()]).toHaveLength(1);
  });

  it("crée des dossiers distincts pour des companyId différents (cloisonnement)", async () => {
    await ensureCompanyFolder({ userId: "u1", companyId: "co-A", companyName: "ACME" });
    await ensureCompanyFolder({ userId: "u1", companyId: "co-B", companyName: "Beta" });
    const folders = [...fakeDb._col("folders").values()];
    expect(folders).toHaveLength(2);
    expect(folders.map((f) => f.companyId).sort()).toEqual(["co-A", "co-B"]);
  });

  it("ne crée rien si le nom est vide ou le companyId absent", async () => {
    const noName = await ensureCompanyFolder({ userId: "u1", companyId: "co-A", companyName: "   " });
    const noCompany = await ensureCompanyFolder({ userId: "u1", companyId: "", companyName: "ACME" });
    expect(noName.created).toBe(false);
    expect(noCompany.created).toBe(false);
    expect([...fakeDb._col("folders").values()]).toHaveLength(0);
  });
});
