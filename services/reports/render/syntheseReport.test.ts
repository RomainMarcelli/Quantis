// File: services/reports/render/syntheseReport.test.ts
// Génération RÉELLE (pas structurelle) du rapport synthèse en PDF + DOCX, 100 %
// JS/TS. Vérifie les magic bytes (%PDF- / PK zip) → fichiers valides, sans
// dépendance Python. C'est le test de non-régression du fix Vercel serverless.

import { describe, expect, it } from "vitest";
import { renderSynthesePdf } from "@/services/reports/render/syntheseReportPdf";
import { renderSyntheseDocx } from "@/services/reports/render/syntheseReportDocx";
import { renderStatementPdf } from "@/services/reports/render/statementReportPdf";
import { renderStatementDocx } from "@/services/reports/render/statementReportDocx";
import { renderDashboardPdf } from "@/services/reports/render/dashboardReportPdf";
import { renderDashboardDocx } from "@/services/reports/render/dashboardReportDocx";
import type { SyntheseReportPayload } from "@/services/reports/buildSyntheseReportPayload";
import type { StatementReportPayload } from "@/services/reports/buildStatementReportPayload";
import type { DashboardReportPayload } from "@/services/reports/buildDashboardReportPayload";

function makePayload(overrides: Partial<SyntheseReportPayload> = {}): SyntheseReportPayload {
  return {
    mode: "synthese",
    companyName: "ACME SAS",
    reportDate: "29/05/2026",
    reportTitle: "Rapport d'analyse financière",
    periodLabel: "Exercice 2025",
    periodEndLabel: "31/12/2025",
    logoPath: "",
    source: { kind: "static", providerLabel: "Import FEC" },
    companyInfo: { legalForm: "SAS", capital: "10 000 €", city: "Paris", nafCode: "62.01Z", nafLabel: "Programmation", effectif: 12 },
    toc: [
      { num: 1, title: "Synthèse Vyzor", description: "Score et résumé", page: 3 },
      { num: 2, title: "Bilan — Actif", description: "Emplois", page: 4 },
    ],
    tocGroups: [{ title: "Synthèse", description: "Page 3" }],
    score: {
      value: 72,
      label: "Bon",
      verdict: "Vyzor évalue la santé financière de ACME SAS à 72/100 — situation qualifiée de Bon.",
      piliers: [
        { label: "Rentabilité", value: 70, valueLabel: "70" },
        { label: "Solvabilité", value: 80, valueLabel: "80" },
        { label: "Liquidité", value: 65, valueLabel: "65" },
        { label: "Efficacité", value: 60, valueLabel: "60" },
      ],
      variation: { text: "Premier exercice analysé — pas de comparaison disponible.", severity: "neutral" },
    },
    breakeven: { ca: 1_000_000, pointMort: 800_000, ratio: 1.25, caLabel: "1 000 000 €", pointMortLabel: "800 000 €", ecartLabel: "200 000 €" },
    executiveSummary: "ACME SAS affiche un chiffre d'affaires de 1 000 000 € avec un résultat net de 80 000 €.",
    keyKpis: [
      { label: "CA", valueLabel: "1 000 000 €", signal: "positive" },
      { label: "EBE", valueLabel: "150 000 €", signal: "positive" },
      { label: "Résultat net", valueLabel: "80 000 €", signal: "positive" },
    ],
    constats: [
      { severity: "positive", message: "Marge EBITDA à 15,00 % — performance opérationnelle au-dessus du seuil de santé." },
      { severity: "warning", message: "DSO à 55 jours — au-dessus de la norme PME." },
    ],
    constatsValueCreation: [{ severity: "risk", message: "BFR en hausse." }],
    constatsFinancing: [{ severity: "positive", message: "CAF positive." }],
    bilanActif: [
      { label: "Actif immobilisé", kind: "section" },
      { label: "Immobilisations corporelles", indent: 1, net: "300 000 €" },
      { label: "Total actif immobilisé (I)", kind: "total", net: "300 000 €" },
      { label: "TOTAL ACTIF (I + II)", kind: "grand_total", net: "900 000 €" },
    ],
    bilanPassif: [
      { label: "Capitaux propres", kind: "section" },
      { label: "Capital social", indent: 1, net: "10 000 €" },
      { label: "TOTAL PASSIF (I + II + III)", kind: "grand_total", net: "900 000 €" },
    ],
    compteResultat: [
      { label: "Chiffre d'affaires net", kind: "total", montant: "1 000 000 €", pctCa: "100,0 %" },
      { label: "RÉSULTAT NET", kind: "grand_total", montant: "80 000 €", pctCa: "8,0 %" },
    ],
    valueCreationItems: [{ label: "EBITDA", valueLabel: "150 000 €", description: "Excédent brut.", signal: "positive" }],
    investmentItems: [{ label: "BFR", valueLabel: "120 000 €", description: "Besoin en fonds de roulement.", signal: "neutral" }],
    financingItems: [{ label: "CAF", valueLabel: "100 000 €", description: "Capacité d'autofinancement.", signal: "positive" }],
    profitabilityItems: [{ label: "ROE", valueLabel: "18,00 %", description: "Rentabilité des capitaux propres.", signal: "positive" }],
    ...overrides,
  };
}

describe("renderSynthesePdf — PDF JS/TS (Vercel-safe, sans Python)", () => {
  it("produit un PDF valide (magic %PDF-) non trivial", async () => {
    const buf = await renderSynthesePdf(makePayload());
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("ne plante pas avec des sections vides (données manquantes)", async () => {
    const buf = await renderSynthesePdf(makePayload({
      keyKpis: [], constats: [], constatsValueCreation: [], constatsFinancing: [],
      valueCreationItems: [], investmentItems: [], financingItems: [], profitabilityItems: [],
      bilanActif: [], bilanPassif: [], compteResultat: [],
      score: { value: null, label: "N/D", verdict: "", piliers: [], variation: { text: "", severity: "neutral" } },
      executiveSummary: "",
    }));
    expect(buf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
});

describe("renderSyntheseDocx — Word JS/TS (Vercel-safe, sans Python)", () => {
  it("produit un DOCX valide (magic PK zip) non trivial", async () => {
    const buf = await renderSyntheseDocx(makePayload());
    expect(buf.length).toBeGreaterThan(1000);
    // .docx = archive zip → signature PK\x03\x04
    expect(buf.subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
  });

  it("ne plante pas avec des sections vides (données manquantes)", async () => {
    const buf = await renderSyntheseDocx(makePayload({
      keyKpis: [], constats: [], constatsValueCreation: [], constatsFinancing: [],
      valueCreationItems: [], investmentItems: [], financingItems: [], profitabilityItems: [],
      bilanActif: [], bilanPassif: [], compteResultat: [],
      score: { value: null, label: "N/D", verdict: "", piliers: [], variation: { text: "", severity: "neutral" } },
      executiveSummary: "",
    }));
    expect(buf.subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
  });
});

// ─── STATEMENT (bilan + cdr) ────────────────────────────────────────────────

function makeStatementPayload(kind: "bilan" | "cdr"): StatementReportPayload {
  return {
    mode: "statement",
    statementKind: kind,
    companyName: "ACME SAS",
    reportDate: "30/05/2026",
    reportTitle: kind === "bilan" ? "Bilan financier" : "Compte de résultat",
    periodLabel: "Exercice 2025",
    periodEndLabel: "31/12/2025",
    logoPath: "",
    source: { kind: "static", providerLabel: "Import FEC" },
    companyInfo: { legalForm: "SAS", capital: "10 000 €" },
    toc: kind === "bilan"
      ? [
          { num: 1, title: "Bilan — Actif", description: "Emplois", page: 3 },
          { num: 2, title: "Bilan — Passif", description: "Ressources", page: 4 },
        ]
      : [{ num: 1, title: "Compte de résultat", description: "Formation du résultat", page: 3 }],
    tocGroups: [],
    bilanActif: [
      { label: "Actif immobilisé", kind: "section" },
      { label: "Immobilisations corporelles", indent: 1, net: "300 000 €" },
      { label: "TOTAL ACTIF", kind: "grand_total", net: "900 000 €" },
    ],
    bilanPassif: [
      { label: "Capitaux propres", kind: "section" },
      { label: "Capital social", indent: 1, net: "10 000 €" },
      { label: "TOTAL PASSIF", kind: "grand_total", net: "900 000 €" },
    ],
    compteResultat: [
      { label: "Chiffre d'affaires net", kind: "total", montant: "1 000 000 €", pctCa: "100,0 %" },
      { label: "RÉSULTAT NET", kind: "grand_total", montant: "80 000 €", pctCa: "8,0 %" },
    ],
  };
}

describe("renderStatementPdf — PDF JS/TS (Vercel-safe)", () => {
  it("produit un PDF valide pour le mode bilan", async () => {
    const buf = await renderStatementPdf(makeStatementPayload("bilan"));
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
  it("produit un PDF valide pour le mode cdr", async () => {
    const buf = await renderStatementPdf(makeStatementPayload("cdr"));
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
});

describe("renderStatementDocx — Word JS/TS (Vercel-safe)", () => {
  it("produit un DOCX valide pour le mode bilan", async () => {
    const buf = await renderStatementDocx(makeStatementPayload("bilan"));
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf.subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
  });
  it("produit un DOCX valide pour le mode cdr", async () => {
    const buf = await renderStatementDocx(makeStatementPayload("cdr"));
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf.subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
  });
});

// ─── DASHBOARD ──────────────────────────────────────────────────────────────

function makeDashboardPayload(): DashboardReportPayload {
  return {
    mode: "dashboard",
    companyName: "ACME SAS",
    reportDate: "30/05/2026",
    reportTitle: "Rapport tableau de bord",
    periodLabel: "Exercice 2025",
    periodEndLabel: "31/12/2025",
    logoPath: "",
    source: { kind: "static", providerLabel: "Import FEC" },
    companyInfo: { legalForm: "SAS", capital: "10 000 €" },
    toc: [
      { num: 1, title: "Création de valeur", description: "Richesse créée", page: 3 },
      { num: 2, title: "Financement", description: "Structure", page: 4 },
    ],
    tocGroups: [],
    dashboards: [
      {
        title: "Création de valeur",
        description: "Indicateurs de richesse créée",
        widgets: [
          { vizType: "kpiCard", label: "EBITDA", valueLabel: "150 000 €", description: "Excédent brut." },
          { vizType: "quantisScore", label: "Score Vyzor", score: 72, scoreLabel: "Bon" },
          { vizType: "aiInsight", label: "Recommandation Vyzor", items: ["Surveiller le BFR", "Renégocier les délais fournisseurs"] },
        ],
      },
      {
        title: "Financement",
        description: "Structure financière",
        widgets: [
          { vizType: "kpiCard", label: "CAF", valueLabel: "100 000 €", description: "Capacité d'autofinancement." },
          { vizType: "lineChart", label: "Évolution CAF", placeholderNote: "Graphique disponible dans l'application." },
        ],
      },
      {
        title: "Tableau vide",
        description: undefined,
        widgets: [],
      },
    ],
  };
}

describe("renderDashboardPdf — PDF JS/TS (Vercel-safe)", () => {
  it("produit un PDF valide multi-sections (avec section vide)", async () => {
    const buf = await renderDashboardPdf(makeDashboardPayload());
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
  it("ne plante pas si aucun dashboard", async () => {
    const p = makeDashboardPayload();
    p.dashboards = [];
    p.toc = [];
    const buf = await renderDashboardPdf(p);
    expect(buf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
});

describe("renderDashboardDocx — Word JS/TS (Vercel-safe)", () => {
  it("produit un DOCX valide multi-sections", async () => {
    const buf = await renderDashboardDocx(makeDashboardPayload());
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf.subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
  });
  it("ne plante pas si aucun dashboard", async () => {
    const p = makeDashboardPayload();
    p.dashboards = [];
    p.toc = [];
    const buf = await renderDashboardDocx(p);
    expect(buf.subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
  });
});
