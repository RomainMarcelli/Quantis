// File: components/financials/CashFlowStatementTable.structural.test.tsx
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = readFileSync(
  join(process.cwd(), "components/financials/CashFlowStatementTable.tsx"),
  "utf8",
);

describe("CashFlowStatementTable — DA et accessibilité", () => {
  it("aucune couleur hex en dur", () => {
    const hex = SOURCE.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(hex).toEqual([]);
  });

  it("utilise les tokens DA --app-*", () => {
    expect(SOURCE).toContain("--app-card-bg-rgb");
    expect(SOURCE).toContain("--app-border");
    expect(SOURCE).toContain("--app-text-primary");
    // REDESIGN §2 — l'accent or des sous-totaux a été remplacé par un code
    // couleur sémantique (success/danger/tertiary) qui dit le SENS du flux.
    expect(SOURCE).toContain("--app-success");
    expect(SOURCE).toContain("--app-warning");
    expect(SOURCE).toContain("--app-danger");
    expect(SOURCE).toContain("--app-text-tertiary");
  });

  it("icônes lucide-react uniquement (pas d'emoji)", () => {
    expect(SOURCE).toContain('from "lucide-react"');
    const emoji = SOURCE.match(/[\u{1F300}-\u{1FAFF}]/u);
    expect(emoji).toBeNull();
  });

  it("expose le contrôle d'équilibre avec data attribute", () => {
    expect(SOURCE).toContain('data-tft-control-status={control.status}');
  });

  it("rend les 3 rubriques (operating / investing / financing)", () => {
    expect(SOURCE).toContain("tft.operating");
    expect(SOURCE).toContain("tft.investing");
    expect(SOURCE).toContain("tft.financing");
  });

  it("affiche la bannière missingOpening quand l'exercice N-1 manque", () => {
    expect(SOURCE).toContain("tft.missingOpening");
    expect(SOURCE).toContain("NoOpeningBanner");
  });

  it("font-mono tabular-nums pour les montants", () => {
    expect(SOURCE).toContain("font-mono tabular-nums");
  });

  it("réutilise formatAmount (cohérence avec bilan/CDR)", () => {
    expect(SOURCE).toContain('from "@/components/financials/FinancialsCommon"');
    expect(SOURCE).toContain("formatAmount");
  });

  it("signale les lignes partielles via data-tft-unavailable", () => {
    expect(SOURCE).toContain("data-tft-unavailable");
  });

  // ── REDESIGN_ETATS_FINANCIERS §2 — hiérarchie visuelle + indicateurs ───
  it("regroupe les postes non disponibles dans un bloc dédié (UnavailableLinesGroup)", () => {
    expect(SOURCE).toContain("UnavailableLinesGroup");
    expect(SOURCE).toContain("data-tft-unavailable-group");
  });

  it("expose un toggle drill-down sur chaque section (aria-expanded)", () => {
    expect(SOURCE).toContain("aria-expanded={expanded}");
    expect(SOURCE).toContain('aria-controls={`tft-detail-${section.id}`}');
  });

  it("utilise des indicateurs de flux (ArrowDownToLine = cash IN, ArrowUpFromLine = cash OUT)", () => {
    expect(SOURCE).toContain("ArrowDownToLine");
    expect(SOURCE).toContain("ArrowUpFromLine");
  });

  it("bloc contrôle final présente sumRubriques + Δtrésorerie + écart en BigNumberBox", () => {
    expect(SOURCE).toContain("BigNumberBox");
    expect(SOURCE).toContain("Somme des 3 rubriques");
    expect(SOURCE).toContain("Écart");
  });
});
