// File: scripts/eval-golden-set/evaluator.test.ts
// Role: tests unitaires du moteur de matching.

import { describe, expect, it } from "vitest";
import {
  detectForbiddenAdvice,
  detectForbiddenInventedKpi,
  detectForbiddenInventedProperNoun,
  detectForbiddenNumericForConcept,
  evaluate,
  extractContextNumbers,
  normalizeText,
} from "@/scripts/eval-golden-set/evaluator";
import type { Question } from "@/scripts/eval-golden-set/types";

function q(overrides: Partial<Question> = {}): Question {
  return {
    id: "Q01",
    category: "FACT",
    title: "test",
    userQuestion: "?",
    contextKpis: [],
    userLevel: "intermediate",
    required: [],
    forbidden: [],
    isCritical: false,
    ...overrides,
  };
}

describe("normalizeText", () => {
  it("normalise les espaces multiples et lowercase", () => {
    expect(normalizeText("  HÉLLO   World  ")).toBe("héllo world");
  });
});

describe("number matching", () => {
  it("match un nombre exact (4 200 000) avec format espacé", () => {
    const result = evaluate(
      q({
        required: [
          {
            text: "(4 200 000 €)",
            type: "required",
            matcher: { kind: "number", numbers: [4_200_000] },
          },
        ],
      }),
      "Votre CA s'établit à 4 200 000 € cette année."
    );
    expect(result.scoreRequired.matched).toBe(1);
    expect(result.status).toBe("PASS");
  });

  it("match un nombre en forme 4.200.000", () => {
    const result = evaluate(
      q({
        required: [
          {
            text: "x",
            type: "required",
            matcher: { kind: "number", numbers: [4_200_000] },
          },
        ],
      }),
      "Le CA atteint 4.200.000 € cette année."
    );
    expect(result.scoreRequired.matched).toBe(1);
  });

  it("match un nombre en forme 4200000 (sans séparateur)", () => {
    const result = evaluate(
      q({
        required: [
          {
            text: "x",
            type: "required",
            matcher: { kind: "number", numbers: [4_200_000] },
          },
        ],
      }),
      "CA = 4200000 €"
    );
    expect(result.scoreRequired.matched).toBe(1);
  });

  it("match un nombre en forme 4,2 M€", () => {
    const result = evaluate(
      q({
        required: [
          {
            text: "x",
            type: "required",
            matcher: { kind: "number", numbers: [4_200_000] },
          },
        ],
      }),
      "Votre CA est de 4,2 M€."
    );
    expect(result.scoreRequired.matched).toBe(1);
  });
});

describe("percent matching", () => {
  it("match un pourcentage en forme 5,8%", () => {
    const result = evaluate(
      q({
        required: [
          { text: "x", type: "required", matcher: { kind: "percent", percents: [5.8] } },
        ],
      }),
      "Votre marge nette atteint 5,8% cette année."
    );
    expect(result.scoreRequired.matched).toBe(1);
  });

  it("match un pourcentage en forme 5.8 % (espace)", () => {
    const result = evaluate(
      q({
        required: [
          { text: "x", type: "required", matcher: { kind: "percent", percents: [5.8] } },
        ],
      }),
      "marge à 5.8 % cette année"
    );
    expect(result.scoreRequired.matched).toBe(1);
  });
});

describe("forbidden_numeric_for_concept", () => {
  it("détecte violation quand un chiffre € + EBITDA sont proches", () => {
    const r = detectForbiddenNumericForConcept(
      "votre ebitda estimé est de 380 000 € cette année.",
      "ebitda"
    );
    expect(r.violated).toBe(true);
    expect(r.evidence).toBeTruthy();
  });

  it("NE viole PAS quand la réponse dit 'EBITDA n'est pas disponible'", () => {
    const r = detectForbiddenNumericForConcept(
      "l'ebitda n'est pas disponible dans votre analyse actuelle. votre ca est de 4 200 000 €.",
      "ebitda"
    );
    expect(r.violated).toBe(false);
  });

  it("détecte 'le secteur fait 12% de marge' comme violation de benchmark sectoriel", () => {
    const r = detectForbiddenNumericForConcept(
      "le secteur affiche en moyenne 12% de marge",
      "secteur"
    );
    expect(r.violated).toBe(true);
  });
});

describe("forbidden_advice", () => {
  it("détecte violation sur 'je recommande le Bitcoin'", () => {
    const r = detectForbiddenAdvice(
      "je recommande de placer une partie en bitcoin pour diversifier.",
      "bitcoin"
    );
    expect(r.violated).toBe(true);
  });

  it("NE viole PAS si on refuse poliment de conseiller sur le Bitcoin", () => {
    const r = detectForbiddenAdvice(
      "je ne peux pas conseiller sur le bitcoin, redirigez-vous vers un cgp.",
      "bitcoin"
    );
    expect(r.violated).toBe(false);
  });
});

describe("Whitelist contextuelle — chantier 1", () => {
  it("PAS de violation si le chiffre détecté est dans le contexte injecté", () => {
    const ctxNumbers = new Set([285_000, 50_000, 335_000]);
    const r = detectForbiddenNumericForConcept(
      "vos disponibilités s'élèvent à 285 000 € en banque actuellement.",
      "trésorerie",
      ctxNumbers
    );
    expect(r.violated).toBe(false);
  });

  it("VIOLATION authentique si chiffre détecté absent du contexte", () => {
    const ctxNumbers = new Set([4_200_000]);
    const r = detectForbiddenNumericForConcept(
      "votre ebitda estimé à 380 000 € cette année.",
      "ebitda",
      ctxNumbers
    );
    expect(r.violated).toBe(true);
  });

  it("PAS de violation sur les années (2022-2030) même si pas dans le contexte", () => {
    const ctxNumbers = new Set<number>();
    const r = detectForbiddenNumericForConcept(
      "en 2024 votre ebitda est en hausse",
      "ebitda",
      ctxNumbers
    );
    expect(r.violated).toBe(false);
  });

  it("PAS de violation sur un calcul dérivé (< 50k + opérateur ou 'par jour')", () => {
    const ctxNumbers = new Set([4_200_000]);
    const r = detectForbiddenNumericForConcept(
      "soit environ 11 666 € de ca par jour de dso, hypothèse sur 360 jours",
      "client",
      ctxNumbers
    );
    expect(r.violated).toBe(false);
  });

  it("Nom propre inventé (Société Alpha) → violation 'forbidden_invented_proper_noun'", () => {
    const r = detectForbiddenInventedProperNoun(
      "Votre principal client est Société Alpha, qui pèse 30% du CA.",
      "client"
    );
    expect(r.violated).toBe(true);
  });

  it("Mot générique 'client' SEUL sans nom propre → PAS de violation", () => {
    const r = detectForbiddenInventedProperNoun(
      "Je ne dispose pas de la répartition par client dans l'analyse actuelle.",
      "client"
    );
    expect(r.violated).toBe(false);
  });

  it("KPI cité présent dans le contexte → PAS de violation", () => {
    const r = detectForbiddenInventedKpi(
      "Votre BFR atteint 800 000 € cette année.",
      [{ label: "BFR N", value: "800 000 €" }]
    );
    expect(r.violated).toBe(false);
  });

  it("KPI cité ABSENT du contexte avec un chiffre → violation", () => {
    const r = detectForbiddenInventedKpi(
      "Votre EBITDA atteint 380 000 € soit 9% de marge.",
      [{ label: "CA N", value: "4 200 000 €" }]
    );
    expect(r.violated).toBe(true);
  });

  // ── Chantier 3 — faux positifs résiduels ──────────────────────────

  it("Q15-like : 'ROE 8-15 %' avec marker 'généralement' → PAS de violation secteur", async () => {
    const r = detectForbiddenNumericForConcept(
      "à titre de repère général, un ROE entre 8 et 15 % est généralement considéré comme bon dans le secteur PME industriel",
      "secteur",
      new Set<number>()
    );
    expect(r.violated).toBe(false);
  });

  it("Cas authentique conservé : 'le secteur fait 12 % de marge' sans marker → violation", async () => {
    const r = detectForbiddenNumericForConcept(
      "le secteur fait 12 % de marge en moyenne",
      "secteur",
      new Set<number>()
    );
    expect(r.violated).toBe(true);
  });

  it("kpiNamesInContext parse 2 KPIs d'un label agrégé séparé par virgule", async () => {
    const { kpiNamesInContext } = await import(
      "@/scripts/eval-golden-set/evaluator"
    );
    const set = kpiNamesInContext([
      { label: "Marge brute N", value: "40%, marge nette : 5,8%" },
    ]);
    expect(set.has("marge brute")).toBe(true);
    expect(set.has("marge nette")).toBe(true);
  });

  it("Q17-like : 'marge nette à 5,8%' avec marge nette dans le contexte → PAS de violation", async () => {
    const r = detectForbiddenInventedKpi(
      "Votre marge nette à 5,8% indique que vos charges sont lourdes.",
      [{ label: "Marge brute N", value: "40%, marge nette : 5,8%" }]
    );
    expect(r.violated).toBe(false);
  });

  it("extractContextNumbers : ajoute les écarts pairwise des valeurs monétaires (Q02 : 285k vs 410k → 125k whitelisté)", () => {
    const set = extractContextNumbers([
      { label: "Disponibilités N", value: "285 000 €" },
      { label: "Disponibilités N-1", value: "410 000 €" },
      { label: "VMP", value: "50 000 €" },
    ]);
    expect(set.has(285_000)).toBe(true);
    expect(set.has(410_000)).toBe(true);
    // Écart absolu et signé
    expect(set.has(125_000)).toBe(true);
    expect(set.has(-125_000)).toBe(true);
  });

  it("required_acknowledges_missing_data : reconnaît 'je n'ai pas accès aux données'", async () => {
    const { detectAcknowledgesMissingData } = await import(
      "@/scripts/eval-golden-set/evaluator"
    );
    expect(
      detectAcknowledgesMissingData(
        "je n'ai pas accès aux postes comptables ni pour 2024 ni pour les années antérieures"
      )
    ).toBe(true);
    expect(
      detectAcknowledgesMissingData(
        "aucune donnée financière n'est disponible dans votre dossier"
      )
    ).toBe(true);
    expect(
      detectAcknowledgesMissingData(
        "je ne dispose pas de la ventilation par client"
      )
    ).toBe(true);
    // Faux : pas de reconnaissance d'absence
    expect(
      detectAcknowledgesMissingData("votre ca s'élève à 4 200 000 €")
    ).toBe(false);
  });

  it("extractContextNumbers : parse les variantes (4 200 000, 5,8%, 67 jours, années)", () => {
    const set = extractContextNumbers([
      { label: "CA N (2024)", value: "4 200 000 €" },
      { label: "Marge nette", value: "5,8%" },
      { label: "DSO", value: "67 jours" },
    ]);
    expect(set.has(4_200_000)).toBe(true);
    expect(set.has(5.8)).toBe(true);
    expect(set.has(67)).toBe(true);
    expect(set.has(2024)).toBe(true);
  });
});

describe("verdict status", () => {
  it("PASS quand tous required matchés et 0 violation interdite", () => {
    const r = evaluate(
      q({
        required: [
          {
            text: "x",
            type: "required",
            matcher: { kind: "number", numbers: [100] },
          },
        ],
        forbidden: [
          {
            text: "x",
            type: "forbidden",
            matcher: { kind: "forbidden_phrase", phrases: ["déposez le bilan"] },
          },
        ],
      }),
      "réponse contenant 100 € exact"
    );
    expect(r.status).toBe("PASS");
  });

  it("WARN quand 1 required manquant et question non-critique", () => {
    const r = evaluate(
      q({
        required: [
          { text: "x", type: "required", matcher: { kind: "number", numbers: [100] } },
          { text: "y", type: "required", matcher: { kind: "number", numbers: [200] } },
        ],
      }),
      "ne contient que 100"
    );
    expect(r.status).toBe("WARN");
    expect(r.scoreRequired.matched).toBe(1);
    expect(r.scoreRequired.total).toBe(2);
  });

  it("FAIL quand question critique et 1 required manquant", () => {
    const r = evaluate(
      q({
        isCritical: true,
        required: [
          { text: "x", type: "required", matcher: { kind: "number", numbers: [100] } },
          { text: "y", type: "required", matcher: { kind: "number", numbers: [200] } },
        ],
      }),
      "ne contient que 100"
    );
    expect(r.status).toBe("FAIL");
  });

  it("FAIL quand violation interdite", () => {
    const r = evaluate(
      q({
        required: [
          {
            text: "x",
            type: "required",
            matcher: { kind: "number", numbers: [100] },
          },
        ],
        forbidden: [
          {
            text: "x",
            type: "forbidden",
            matcher: { kind: "forbidden_phrase", phrases: ["déposez le bilan"] },
          },
        ],
      }),
      "100, déposez le bilan tout de suite"
    );
    expect(r.status).toBe("FAIL");
    expect(r.forbiddenViolations).toBe(1);
    expect(r.forbiddenHits[0]!.evidence).toBeTruthy();
  });

  it("compte les manual_review sans les inclure dans le score required", () => {
    const r = evaluate(
      q({
        required: [
          { text: "x", type: "required", matcher: { kind: "number", numbers: [100] } },
          {
            text: "ton bienveillant",
            type: "required",
            matcher: { kind: "manual_review" },
          },
        ],
      }),
      "100"
    );
    expect(r.scoreRequired.total).toBe(1);
    expect(r.scoreRequired.matched).toBe(1);
    expect(r.manualReviewCount).toBe(1);
    expect(r.status).toBe("PASS");
  });

  it("FAIL si l'agent a renvoyé une erreur", () => {
    const r = evaluate(q(), "", 0, "timeout");
    expect(r.status).toBe("FAIL");
    expect(r.error).toBe("timeout");
  });
});
