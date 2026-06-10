// File: components/dataQuality/DataQualityPanel.structural.test.tsx
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = readFileSync(
  join(process.cwd(), "components/dataQuality/DataQualityPanel.tsx"),
  "utf8",
);

describe("DataQualityPanel — DA et accessibilité", () => {
  it("aucune couleur hex en dur", () => {
    const hex = SOURCE.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(hex).toEqual([]);
  });

  it("utilise les tokens DA --app-*", () => {
    expect(SOURCE).toContain("--app-card-bg-rgb");
    expect(SOURCE).toContain("--app-border");
    expect(SOURCE).toContain("--app-text-primary");
    expect(SOURCE).toContain("--app-success");
    expect(SOURCE).toContain("--app-warning");
    expect(SOURCE).toContain("--app-danger");
  });

  it("touch ≥ 44 px sur le badge global", () => {
    expect(SOURCE).toContain("minHeight: 44");
  });

  it("role='region' + aria-label pour la zone principale", () => {
    expect(SOURCE).toContain('role="region"');
    expect(SOURCE).toContain("aria-label={title}");
  });

  it("icônes lucide-react (pas d'emoji)", () => {
    expect(SOURCE).toContain('from "lucide-react"');
    const emoji = SOURCE.match(/[\u{1F300}-\u{1FAFF}]/u);
    expect(emoji).toBeNull();
  });

  it("expose le badge \"Fiabilité : X %\"", () => {
    expect(SOURCE).toContain("Fiabilité :");
  });

  it("liste les anomalies avec data-quality-anomaly + data-anomaly-id", () => {
    expect(SOURCE).toContain("data-quality-anomaly={anomaly.severity}");
    expect(SOURCE).toContain("data-anomaly-id={anomaly.id}");
  });

  it("affiche un état vide propre quand pas d'anomalie", () => {
    expect(SOURCE).toContain("Aucune anomalie détectée");
  });

  it("explicite \"non bloquant\" dans le sous-titre", () => {
    expect(SOURCE).toContain("aucun ne bloque l'affichage");
  });

  // ── REDESIGN_ETATS_FINANCIERS §1 — panneau repliable ───────────────────
  it("expose un bouton repliable avec aria-expanded", () => {
    expect(SOURCE).toContain("aria-expanded={!collapsed}");
    expect(SOURCE).toContain("aria-controls={bodyId}");
  });

  it("persiste l'état replié/déplié en localStorage", () => {
    expect(SOURCE).toContain("vyzor.dataQualityPanel.collapsed.v1");
  });

  it("replié par défaut quand aucune anomalie bloquante (que info/skipped)", () => {
    // La règle : on n'embête pas l'utilisateur si rien de critique.
    expect(SOURCE).toContain("function defaultCollapsed");
    expect(SOURCE).toContain("counts.error > 0");
    expect(SOURCE).toContain("counts.warning > 0");
  });

  it("utilise ChevronDown / ChevronUp pour l'indicateur de repli", () => {
    expect(SOURCE).toContain("ChevronDown");
    expect(SOURCE).toContain("ChevronUp");
  });
});
