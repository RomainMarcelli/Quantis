// File: lib/settings/appPreferences.test.ts
// En env node (sans window), saveAppPreferences/loadAppPreferences passent par
// sanitize sans localStorage → on teste la normalisation via l'API publique.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_APP_PREFERENCES,
  loadAppPreferences,
  saveAppPreferences
} from "@/lib/settings/appPreferences";

describe("appPreferences — sanitize / defaults", () => {
  it("expose des défauts cohérents (export PDF, ouverture auto activée)", () => {
    expect(DEFAULT_APP_PREFERENCES.preferredExportFormat).toBe("pdf");
    expect(DEFAULT_APP_PREFERENCES.autoOpenAnalysisAfterUpload).toBe(true);
    expect(DEFAULT_APP_PREFERENCES.defaultFiscalYear).toBeNull();
    expect(loadAppPreferences()).toEqual(DEFAULT_APP_PREFERENCES);
  });

  it("accepte le format docx et retombe sur pdf pour toute autre valeur (xlsx/csv legacy)", () => {
    expect(saveAppPreferences({ preferredExportFormat: "docx" }).preferredExportFormat).toBe("docx");
    expect(
      saveAppPreferences({ preferredExportFormat: "xlsx" as never }).preferredExportFormat
    ).toBe("pdf");
    expect(
      saveAppPreferences({ preferredExportFormat: "csv" as never }).preferredExportFormat
    ).toBe("pdf");
  });

  it("borne l'exercice fiscal (2000–2100), sinon null", () => {
    expect(saveAppPreferences({ defaultFiscalYear: 2025 }).defaultFiscalYear).toBe(2025);
    expect(saveAppPreferences({ defaultFiscalYear: 1999 }).defaultFiscalYear).toBeNull();
    expect(saveAppPreferences({ defaultFiscalYear: 3000 }).defaultFiscalYear).toBeNull();
  });

  it("ignore les clés obsolètes (confirmDestructiveActions retiré)", () => {
    const saved = saveAppPreferences({ confirmDestructiveActions: true } as never);
    expect(saved).not.toHaveProperty("confirmDestructiveActions");
    expect(Object.keys(saved).sort()).toEqual([
      "autoOpenAnalysisAfterUpload",
      "defaultFiscalYear",
      "preferredExportFormat",
      "showDebugSection"
    ]);
  });
});
