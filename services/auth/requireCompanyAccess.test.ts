// File: services/auth/requireCompanyAccess.test.ts
// Role: tests unitaires sur le middleware d'autorisation Company.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CompanyAccessError,
  requireCompanyAccess,
} from "@/services/auth/requireCompanyAccess";

vi.mock("@/services/companies/companyStore", () => ({
  getCompany: vi.fn(),
}));

// D2 (Phase 2 hardening) : le second chemin d'accès s'appuie sur
// l'appartenance à la Firm propriétaire (réutilise le pattern
// firm.memberUserIds déjà utilisé par /api/cabinet/portefeuille &
// companies-list). On mocke donc aussi getFirm.
vi.mock("@/services/companies/firmStore", () => ({
  getFirm: vi.fn(),
}));

import { getCompany } from "@/services/companies/companyStore";
import { getFirm } from "@/services/companies/firmStore";

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(getCompany).mockReset();
  vi.mocked(getFirm).mockReset();
});

// Helpers de seed pour les cas multi-tenant.
function company(over: Record<string, unknown>) {
  return {
    id: "co-X",
    ownerUserId: "owner",
    name: "Dossier",
    source: "manual",
    status: "active",
    createdAt: { seconds: 1, nanoseconds: 0 } as never,
    updatedAt: { seconds: 1, nanoseconds: 0 } as never,
    ...over,
  };
}
function firm(memberUserIds: string[]) {
  return {
    firmId: "firm-1",
    name: "Cabinet",
    ownerUserId: memberUserIds[0] ?? "owner-firm",
    memberUserIds,
    createdAt: { seconds: 1, nanoseconds: 0 } as never,
    updatedAt: { seconds: 1, nanoseconds: 0 } as never,
  };
}

describe("requireCompanyAccess", () => {
  it("retourne la Company si ownerUserId === userId", async () => {
    vi.mocked(getCompany).mockResolvedValue({
      id: "co-1",
      ownerUserId: "user-1",
      name: "Acme",
      source: "manual",
      status: "active",
      createdAt: { seconds: 1, nanoseconds: 0 } as never,
      updatedAt: { seconds: 1, nanoseconds: 0 } as never,
    });
    const result = await requireCompanyAccess("user-1", "co-1");
    expect(result.company.id).toBe("co-1");
  });

  it("throw 404 si la Company n'existe pas", async () => {
    vi.mocked(getCompany).mockResolvedValue(null);
    await expect(requireCompanyAccess("user-1", "ghost")).rejects.toMatchObject({
      name: "CompanyAccessError",
      status: 404,
    });
  });

  it("throw 403 si ownerUserId !== userId", async () => {
    vi.mocked(getCompany).mockResolvedValue({
      id: "co-1",
      ownerUserId: "owner-user",
      name: "Acme",
      source: "manual",
      status: "active",
      createdAt: { seconds: 1, nanoseconds: 0 } as never,
      updatedAt: { seconds: 1, nanoseconds: 0 } as never,
    });
    await expect(requireCompanyAccess("attacker-user", "co-1")).rejects.toMatchObject({
      name: "CompanyAccessError",
      status: 403,
    });
  });

  it("autorise la lecture même si status === 'archived' (Sprint A : pas de blocage)", async () => {
    vi.mocked(getCompany).mockResolvedValue({
      id: "co-1",
      ownerUserId: "user-1",
      name: "Old co",
      source: "manual",
      status: "archived",
      createdAt: { seconds: 1, nanoseconds: 0 } as never,
      updatedAt: { seconds: 1, nanoseconds: 0 } as never,
    });
    const result = await requireCompanyAccess("user-1", "co-1");
    expect(result.company.status).toBe("archived");
  });

  it("CompanyAccessError porte le status, companyId, userId pour le caller", async () => {
    vi.mocked(getCompany).mockResolvedValue(null);
    try {
      await requireCompanyAccess("user-1", "ghost-co");
    } catch (e) {
      expect(e).toBeInstanceOf(CompanyAccessError);
      const err = e as CompanyAccessError;
      expect(err.status).toBe(404);
      expect(err.companyId).toBe("ghost-co");
      expect(err.userId).toBe("user-1");
    }
  });
});

// ─── D2 : deux chemins d'accès sur un seul document Company ──────────────
describe("requireCompanyAccess — D2 : accès cabinet via appartenance Firm", () => {
  it("D2.1 (ROUGE) — un membre du cabinet propriétaire accède à la Company même si ownerUserId ≠ uid", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      company({ ownerUserId: "someone-else", firmId: "firm-1" }) as never,
    );
    vi.mocked(getFirm).mockResolvedValue(firm(["collab-cabinet"]) as never);

    const result = await requireCompanyAccess("collab-cabinet", "co-X");
    expect(result.company.id).toBe("co-X");
  });

  it("D2.2 (garde) — un membre d'un AUTRE cabinet est refusé (403)", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      company({ ownerUserId: "someone-else", firmId: "firm-1" }) as never,
    );
    // L'attaquant n'est pas dans memberUserIds de la firm propriétaire.
    vi.mocked(getFirm).mockResolvedValue(firm(["autre-collab"]) as never);

    await expect(requireCompanyAccess("collab-cabinet", "co-X")).rejects.toMatchObject({
      status: 403,
    });
  });

  it("D2.3 (garde) — un company_owner ne peut pas accéder à la Company d'un autre (pas de firmId)", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      company({ ownerUserId: "dirigeant-A", firmId: undefined }) as never,
    );
    vi.mocked(getFirm).mockResolvedValue(null);

    await expect(requireCompanyAccess("dirigeant-B", "co-X")).rejects.toMatchObject({
      status: 403,
    });
  });
});

// ─── Flow C : co-accès cabinet + entreprise après transfert de propriété ──
describe("requireCompanyAccess — flow C : co-accès post invite/accept", () => {
  // Après acceptation : ownerUserId = dirigeant, firmId conservé = firm-1.
  it("C6.1 (garde) — le dirigeant (nouveau owner) accède au dossier", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      company({ ownerUserId: "dirigeant", firmId: "firm-1" }) as never,
    );
    vi.mocked(getFirm).mockResolvedValue(firm(["collab-cabinet"]) as never);

    const result = await requireCompanyAccess("dirigeant", "co-X");
    expect(result.company.id).toBe("co-X");
  });

  it("C6.2 (ROUGE) — le cabinet conserve l'accès via firmId malgré le transfert (cœur D2/F4)", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      company({ ownerUserId: "dirigeant", firmId: "firm-1" }) as never,
    );
    vi.mocked(getFirm).mockResolvedValue(firm(["collab-cabinet"]) as never);

    const result = await requireCompanyAccess("collab-cabinet", "co-X");
    expect(result.company.id).toBe("co-X");
  });
});
