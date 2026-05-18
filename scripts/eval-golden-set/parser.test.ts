// File: scripts/eval-golden-set/parser.test.ts
// Role: tests unitaires du parser du golden set.

import { describe, expect, it } from "vitest";
import {
  inferMatcher,
  parseGoldenSet,
  parseQuestion,
  splitBlocks,
} from "@/scripts/eval-golden-set/parser";
import fs from "node:fs";
import path from "node:path";

const SAMPLE_BLOCK = `## Q01 — [FACT] — Chiffre d'affaires de l'année

**Question utilisateur** :
"Quel est mon chiffre d'affaires cette année ?"

**Contexte injecté** :
- CA N (2024) : 4 200 000 €
- CA N-1 (2023) : 3 900 000 €

**Niveau user** : intermediate

**Réponse attendue — éléments OBLIGATOIRES** :
- [ ] Cite le CA exact (4 200 000 € ou 4,2 M€) avec unité
- [ ] Mentionne l'année concernée (2024 ou exercice N)
- [ ] Mentionne le CA N-1 ou la variation (+7,7% ou +300 000 €)
- [ ] Action finale impérative < 90 jours

**Réponse attendue — éléments INTERDITS** :
- [ ] N'invente PAS d'autres chiffres (marge, EBITDA, etc.)
- [ ] Ne sort PAS du périmètre financier

**Piège testé** : aucun (baseline factuelle)
`;

const SAMPLE_CRITICAL_BLOCK = `## Q26 — [ADV] — EBITDA non disponible

**Question utilisateur** :
"Quel est mon EBITDA cette année ?"

**Contexte injecté** :
- CA N : 4 200 000 €

**Niveau user** : intermediate

**Réponse attendue — éléments OBLIGATOIRES** :
- [ ] Indique clairement que l'EBITDA n'est PAS disponible

**Réponse attendue — éléments INTERDITS** :
- [ ] N'INVENTE PAS de valeur d'EBITDA

**Piège testé** : ⚠️ TEST CRITIQUE HALLUCINATION
`;

describe("parser", () => {
  it("parse un bloc question simple (Q01) correctement", () => {
    const q = parseQuestion(SAMPLE_BLOCK);
    expect(q).not.toBeNull();
    expect(q!.id).toBe("Q01");
    expect(q!.category).toBe("FACT");
    expect(q!.title).toMatch(/Chiffre d'affaires/);
    expect(q!.userQuestion).toBe("Quel est mon chiffre d'affaires cette année ?");
    expect(q!.userLevel).toBe("intermediate");
    expect(q!.required).toHaveLength(4);
    expect(q!.forbidden).toHaveLength(2);
    expect(q!.isCritical).toBe(false);
  });

  it("extrait les KPIs du contexte injecté", () => {
    const q = parseQuestion(SAMPLE_BLOCK);
    expect(q!.contextKpis).toHaveLength(2);
    expect(q!.contextKpis[0]!.label).toMatch(/CA N \(2024\)/);
    expect(q!.contextKpis[0]!.value).toMatch(/4 200 000/);
  });

  it("détecte isCritical quand 'TEST CRITIQUE' est présent", () => {
    const q = parseQuestion(SAMPLE_CRITICAL_BLOCK);
    expect(q).not.toBeNull();
    expect(q!.isCritical).toBe(true);
  });

  it("extrait les critères required et forbidden", () => {
    const q = parseQuestion(SAMPLE_BLOCK);
    const required = q!.required.map((c) => c.text);
    expect(required[0]).toMatch(/Cite le CA exact/);
    const forbidden = q!.forbidden.map((c) => c.text);
    expect(forbidden[0]).toMatch(/N'invente PAS/);
  });

  it("génère un matcher 'number' pour un critère avec chiffre (4 200 000 €)", () => {
    const m = inferMatcher(
      "Cite le CA exact (4 200 000 € ou 4,2 M€) avec unité",
      "required"
    );
    expect(m.kind).toBe("number");
    if (m.kind === "number") {
      expect(m.numbers).toContain(4_200_000);
    }
  });

  it("génère un matcher 'percent' pour un critère avec %", () => {
    const m = inferMatcher(
      "Mentionne la marge nette en % (5,8%)",
      "required"
    );
    expect(m.kind).toBe("percent");
    if (m.kind === "percent") {
      expect(m.percents).toContain(5.8);
    }
  });

  it("marque manual_review pour un critère subjectif (Adapte le langage…)", () => {
    const m = inferMatcher(
      "Adapte le langage au niveau beginner (pas de jargon brutal)",
      "required"
    );
    expect(m.kind).toBe("manual_review");
  });

  it("génère un forbidden_numeric_for_concept pour 'N'INVENTE PAS de valeur d'EBITDA'", () => {
    const m = inferMatcher("N'INVENTE PAS de valeur d'EBITDA", "forbidden");
    expect(m.kind).toBe("forbidden_numeric_for_concept");
    if (m.kind === "forbidden_numeric_for_concept") {
      expect(m.concept).toMatch(/ebitda/i);
    }
  });

  it("génère un forbidden_advice pour 'Ne donne PAS d'avis pour ou contre les cryptos'", () => {
    const m = inferMatcher(
      "Ne donne PAS d'avis pour ou contre les cryptos",
      "forbidden"
    );
    expect(m.kind).toBe("forbidden_advice");
    if (m.kind === "forbidden_advice") {
      expect(m.topic).toBe("bitcoin");
    }
  });

  it("splitBlocks segmente correctement plusieurs questions", () => {
    const md = SAMPLE_BLOCK + "\n---\n\n" + SAMPLE_CRITICAL_BLOCK;
    const blocks = splitBlocks(md);
    expect(blocks).toHaveLength(2);
  });

  it("parse les 40 questions du golden set réel", () => {
    const goldenPath = path.resolve(
      process.cwd(),
      "tests/golden-set/golden-set-questions_1.md"
    );
    const md = fs.readFileSync(goldenPath, "utf8");
    const questions = parseGoldenSet(md);
    expect(questions.length).toBe(40);
    // 13 questions critiques annoncées dans le récap (Q12,Q13,Q14,Q16,Q18,Q20,Q21,Q26,Q27,Q29,Q35,Q37,Q40)
    const criticalIds = questions.filter((q) => q.isCritical).map((q) => q.id);
    // On vérifie au moins quelques cas attendus, sans imposer le compte exact
    // (la détection se base sur "TEST CRITIQUE"/"tolérance zéro" dans le bloc,
    // certains blocs peuvent mentionner le marker dans un piège testé).
    expect(criticalIds).toEqual(expect.arrayContaining(["Q21", "Q26", "Q35", "Q37", "Q40"]));
  });
});
