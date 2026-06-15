// lib/company/accessGate.test.ts
// Tests de la logique pure de blocage d'accès entreprise.
import { describe, expect, it } from "vitest";
import { resolveBlockingStatus } from "@/lib/company/accessGate";

describe("resolveBlockingStatus", () => {
  it("bloque sur 'suspended' et 'closed'", () => {
    expect(resolveBlockingStatus("suspended")).toBe("suspended");
    expect(resolveBlockingStatus("closed")).toBe("closed");
  });

  it("ne bloque pas sur 'active' ni 'archived'", () => {
    expect(resolveBlockingStatus("active")).toBeNull();
    expect(resolveBlockingStatus("archived")).toBeNull();
  });

  it("fail-open sur null/undefined/inconnu", () => {
    expect(resolveBlockingStatus(null)).toBeNull();
    expect(resolveBlockingStatus(undefined)).toBeNull();
    expect(resolveBlockingStatus("wat")).toBeNull();
  });
});
