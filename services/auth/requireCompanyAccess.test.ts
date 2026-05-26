// File: services/auth/requireCompanyAccess.test.ts
// Role: tests unitaires sur le middleware d'autorisation Company.
//
// Sprint C : la règle d'accès est désormais (owner OU membre cabinet).
// Tests couvrent les 6 branches : owner, membre cabinet, cabinet A vs B,
// company sans firmId, Firm orpheline, ni-ni.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CompanyAccessError,
  requireCompanyAccess,
} from "@/services/auth/requireCompanyAccess";

vi.mock("@/services/companies/companyStore", () => ({
  getCompany: vi.fn(),
}));

vi.mock("@/services/companies/firmStore", () => ({
  getFirm: vi.fn(),
}));

import { getCompany } from "@/services/companies/companyStore";
import { getFirm } from "@/services/companies/firmStore";

const TS = { seconds: 1, nanoseconds: 0 } as never;

function makeCompany(overrides: Partial<{
  id: string;
  ownerUserId: string;
  firmId: string | undefined;
  name: string;
  status: "active" | "archived";
}> = {}) {
  return {
    id: overrides.id ?? "co-1",
    ownerUserId: overrides.ownerUserId ?? "owner-user",
    firmId: overrides.firmId,
    name: overrides.name ?? "Acme",
    source: "manual" as const,
    status: overrides.status ?? "active",
    createdAt: TS,
    updatedAt: TS,
  };
}

function makeFirm(overrides: Partial<{
  firmId: string;
  memberUserIds: string[];
  ownerUserId: string;
}> = {}) {
  return {
    firmId: overrides.firmId ?? "firm-A",
    name: "Cabinet A",
    ownerUserId: overrides.ownerUserId ?? "firm-owner",
    memberUserIds: overrides.memberUserIds ?? ["firm-owner"],
    createdAt: TS,
    updatedAt: TS,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(getCompany).mockReset();
  vi.mocked(getFirm).mockReset();
});

describe("requireCompanyAccess — owner direct (cas Sprint A inchangé)", () => {
  it("retourne la Company si ownerUserId === userId, SANS lire la Firm", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      makeCompany({ ownerUserId: "user-1", firmId: "firm-A" })
    );
    const result = await requireCompanyAccess("user-1", "co-1");
    expect(result.company.id).toBe("co-1");
    // Court-circuit : la Firm ne doit PAS être chargée si owner.
    expect(getFirm).not.toHaveBeenCalled();
  });

  it("throw 404 si la Company n'existe pas", async () => {
    vi.mocked(getCompany).mockResolvedValue(null);
    await expect(requireCompanyAccess("user-1", "ghost")).rejects.toMatchObject({
      name: "CompanyAccessError",
      status: 404,
    });
  });

  it("autorise la lecture même si status === 'archived'", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      makeCompany({ ownerUserId: "user-1", status: "archived" })
    );
    const result = await requireCompanyAccess("user-1", "co-1");
    expect(result.company.status).toBe("archived");
  });
});

describe("requireCompanyAccess — Sprint C : firm_member access", () => {
  it("ACCÈS accordé : user est membre du cabinet ciblé par firmId", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      makeCompany({ ownerUserId: "owner-1", firmId: "firm-A" })
    );
    vi.mocked(getFirm).mockResolvedValue(
      makeFirm({ firmId: "firm-A", memberUserIds: ["firm-owner", "member-2"] })
    );
    const result = await requireCompanyAccess("member-2", "co-1");
    expect(result.company.id).toBe("co-1");
    expect(getFirm).toHaveBeenCalledWith("firm-A");
  });

  it("REFUS 403 : user membre du cabinet A, Company appartient au cabinet B", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      makeCompany({ ownerUserId: "owner-B", firmId: "firm-B" })
    );
    vi.mocked(getFirm).mockResolvedValue(
      makeFirm({ firmId: "firm-B", memberUserIds: ["firm-owner-B"] })
    );
    await expect(
      requireCompanyAccess("member-of-A", "co-1")
    ).rejects.toMatchObject({ name: "CompanyAccessError", status: 403 });
  });

  it("REFUS 403 : Company SANS firmId, user non-owner", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      makeCompany({ ownerUserId: "owner-X", firmId: undefined })
    );
    await expect(
      requireCompanyAccess("random-user", "co-1")
    ).rejects.toMatchObject({ name: "CompanyAccessError", status: 403 });
    // Pas de Firm à charger.
    expect(getFirm).not.toHaveBeenCalled();
  });

  it("REFUS 403 + log warning : firmId pointe vers une Firm inexistante (orpheline)", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      makeCompany({ ownerUserId: "owner-X", firmId: "firm-orphan" })
    );
    vi.mocked(getFirm).mockResolvedValue(null);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(
      requireCompanyAccess("member-2", "co-1")
    ).rejects.toMatchObject({ name: "CompanyAccessError", status: 403 });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]![0]).toMatch(/firm-orphan|orpheline/i);
  });

  it("REFUS 403 : user ni owner ni membre du cabinet", async () => {
    vi.mocked(getCompany).mockResolvedValue(
      makeCompany({ ownerUserId: "owner-1", firmId: "firm-A" })
    );
    vi.mocked(getFirm).mockResolvedValue(
      makeFirm({ firmId: "firm-A", memberUserIds: ["firm-owner", "member-2"] })
    );
    await expect(
      requireCompanyAccess("not-member", "co-1")
    ).rejects.toMatchObject({ name: "CompanyAccessError", status: 403 });
  });
});

describe("requireCompanyAccess — CompanyAccessError shape", () => {
  it("porte status, companyId, userId pour le caller", async () => {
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
