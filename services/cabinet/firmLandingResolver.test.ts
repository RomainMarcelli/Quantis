// File: services/cabinet/firmLandingResolver.test.ts
import { describe, expect, it } from "vitest";
import { resolveFirmLandingTarget } from "./firmLandingResolver";

/**
 * Mini-fake Firestore admin : juste ce dont a besoin le resolver
 * (collection().where().where().get() + collection().where("companyId","in",[...]).get()).
 * Volontairement minimal — pas besoin de tirer firebase-admin réel.
 */
function makeFakeDb(opts: {
  companies: Array<{ id: string; firmId: string; status: string }>;
  analyses: Array<{ companyId: string; createdAt: string }>;
}) {
  const collection = (name: string) => {
    if (name === "companies") {
      const filters: Array<{ field: string; op: string; value: unknown }> = [];
      const builder = {
        where(field: string, op: string, value: unknown) {
          filters.push({ field, op, value });
          return builder;
        },
        async get() {
          const matched = opts.companies.filter((c) =>
            filters.every((f) => {
              if (f.field === "firmId" && f.op === "==") return c.firmId === f.value;
              if (f.field === "status" && f.op === "==") return c.status === f.value;
              return true;
            })
          );
          return { docs: matched.map((c) => ({ id: c.id, data: () => c })) };
        },
      };
      return builder;
    }
    if (name === "analyses") {
      const filters: Array<{ field: string; op: string; value: unknown }> = [];
      const builder = {
        where(field: string, op: string, value: unknown) {
          filters.push({ field, op, value });
          return builder;
        },
        async get() {
          const matched = opts.analyses.filter((a) =>
            filters.every((f) => {
              if (f.field === "companyId" && f.op === "in" && Array.isArray(f.value)) {
                return (f.value as string[]).includes(a.companyId);
              }
              return true;
            })
          );
          return {
            empty: matched.length === 0,
            docs: matched.map((a) => ({ data: () => a })),
          };
        },
      };
      return builder;
    }
    throw new Error(`unexpected collection ${name}`);
  };
  return { collection } as unknown as Parameters<typeof resolveFirmLandingTarget>[0];
}

describe("resolveFirmLandingTarget", () => {
  it("renvoie null/false quand le cabinet n'a aucune Company", async () => {
    const db = makeFakeDb({ companies: [], analyses: [] });
    const res = await resolveFirmLandingTarget(db, "firm-1");
    expect(res).toEqual({
      totalCompanies: 0,
      hasAnyAnalysis: false,
      recentCompanyId: null,
    });
  });

  it("renvoie null quand le cabinet a des Companies mais ZÉRO analyse", async () => {
    const db = makeFakeDb({
      companies: [
        { id: "co-1", firmId: "firm-1", status: "active" },
        { id: "co-2", firmId: "firm-1", status: "active" },
      ],
      analyses: [],
    });
    const res = await resolveFirmLandingTarget(db, "firm-1");
    expect(res.hasAnyAnalysis).toBe(false);
    expect(res.recentCompanyId).toBeNull();
    expect(res.totalCompanies).toBe(2);
  });

  it("renvoie le companyId de l'analyse la plus récente (createdAt desc)", async () => {
    const db = makeFakeDb({
      companies: [
        { id: "co-1", firmId: "firm-1", status: "active" },
        { id: "co-2", firmId: "firm-1", status: "active" },
        { id: "co-3", firmId: "firm-1", status: "active" },
      ],
      analyses: [
        { companyId: "co-1", createdAt: "2025-01-15T10:00:00.000Z" },
        { companyId: "co-2", createdAt: "2026-03-20T10:00:00.000Z" }, // gagnant
        { companyId: "co-3", createdAt: "2025-12-01T10:00:00.000Z" },
      ],
    });
    const res = await resolveFirmLandingTarget(db, "firm-1");
    expect(res.hasAnyAnalysis).toBe(true);
    expect(res.recentCompanyId).toBe("co-2");
  });

  it("ignore les Companies d'autres firms (isolation multi-tenant)", async () => {
    const db = makeFakeDb({
      companies: [
        { id: "co-mine", firmId: "firm-1", status: "active" },
        { id: "co-other", firmId: "firm-OTHER", status: "active" },
      ],
      analyses: [
        // L'analyse "récente" appartient à l'autre cabinet — doit être ignorée.
        { companyId: "co-other", createdAt: "2026-06-01T00:00:00.000Z" },
        { companyId: "co-mine", createdAt: "2024-12-31T00:00:00.000Z" },
      ],
    });
    const res = await resolveFirmLandingTarget(db, "firm-1");
    expect(res.recentCompanyId).toBe("co-mine");
  });

  it("ignore les Companies inactives (status != active)", async () => {
    const db = makeFakeDb({
      companies: [
        { id: "co-archived", firmId: "firm-1", status: "archived" },
        { id: "co-active", firmId: "firm-1", status: "active" },
      ],
      analyses: [
        { companyId: "co-archived", createdAt: "2026-06-01T00:00:00.000Z" },
        { companyId: "co-active", createdAt: "2025-01-01T00:00:00.000Z" },
      ],
    });
    const res = await resolveFirmLandingTarget(db, "firm-1");
    expect(res.recentCompanyId).toBe("co-active");
    expect(res.totalCompanies).toBe(1);
  });

  it("retourne null si firmId vide (garde-fou)", async () => {
    const db = makeFakeDb({ companies: [], analyses: [] });
    const res = await resolveFirmLandingTarget(db, "");
    expect(res.recentCompanyId).toBeNull();
    expect(res.totalCompanies).toBe(0);
  });

  it("gère >30 Companies (batch where..in) et trouve toujours le max global", async () => {
    const companies = Array.from({ length: 45 }, (_, i) => ({
      id: `co-${i}`,
      firmId: "firm-1",
      status: "active" as const,
    }));
    // Le max global est sur co-40 (batch 2)
    const analyses = [
      { companyId: "co-3", createdAt: "2024-01-01T00:00:00.000Z" },
      { companyId: "co-40", createdAt: "2026-06-09T00:00:00.000Z" },
      { companyId: "co-12", createdAt: "2025-03-03T00:00:00.000Z" },
    ];
    const db = makeFakeDb({ companies, analyses });
    const res = await resolveFirmLandingTarget(db, "firm-1");
    expect(res.totalCompanies).toBe(45);
    expect(res.recentCompanyId).toBe("co-40");
  });
});
