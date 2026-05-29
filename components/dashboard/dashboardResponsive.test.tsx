// File: components/dashboard/dashboardResponsive.test.tsx
// Role: tests structurels (lecture source) des fixes responsive Lot 1 sur
// le dashboard — verrouille (bug3) le dimensionnement responsive du cadran
// Vyzor Score pour que le chiffre tienne dans le cercle ≤320px, et (bug4)
// la mise en ligne de la carte de recommandation IA (flèche à droite du
// texte, pas empilée dessous).
//
// Env vitest node sans jsdom : on cible directement les classes qui
// pourraient régresser silencieusement. Fichier .test.tsx pour matcher le
// glob vitest `components/**/*.test.tsx`.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..", "..");
function read(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

const SCORE = read("components/dashboard/VyzorScoreCard.tsx");
const INSIGHT = read("components/dashboard/AIInsight.tsx");

describe("VyzorScoreCard — bug3 cadran responsive", () => {
  it("le cercle est dimensionné responsive (vw borné mobile → sm/md plus grand) — agrandi au Lot 2", () => {
    expect(SCORE).toMatch(/h-\[72vw\] max-h-\[300px\] w-\[72vw\] max-w-\[300px\][\s\S]{0,140}sm:h-\[286px\] sm:w-\[286px\] md:h-\[304px\] md:w-\[304px\]/);
  });

  it("le cercle ne déborde jamais de son conteneur (vw + max borné)", () => {
    expect(SCORE).toMatch(/max-w-\[300px\]/);
  });

  it("le chiffre du score a une taille de police responsive (text-[5rem] → sm/md)", () => {
    // Présent sur le tiret (état null) ET sur la valeur animée.
    const matches = SCORE.match(/text-\[5rem\] font-semibold leading-none[\s\S]{0,40}sm:text-\[6\.8rem\] md:text-\[7\.2rem\]/g);
    expect(matches?.length).toBe(2);
  });
});

describe("AIInsight — bug4 recommandation IA en ligne", () => {
  it("la flèche n'est jamais empilée sous le texte (Lot 2 : compacte en haut à droite mobile, en ligne md)", () => {
    // Le panneau aligne texte + icône horizontalement (items-center) ; la
    // flèche est en absolu top-right sur mobile, en ligne (md:static) desktop.
    expect(INSIGHT).toMatch(/flex h-full w-full items-center gap-3 agent-panel/);
    expect(INSIGHT).toMatch(/agent-arrow-shell absolute right-3 top-3[\s\S]{0,200}md:static/);
    // L'ancien flex-col / md:flex-row qui empilait la flèche a disparu.
    expect(INSIGHT).not.toMatch(/flex-col items-start/);
  });

  it("le groupe texte peut se réduire (min-w-0) et la flèche ne rétrécit pas (shrink-0)", () => {
    expect(INSIGHT).toMatch(/flex min-w-0 items-center/);
    expect(INSIGHT).toMatch(/agent-arrow-shell[\s\S]{0,60}shrink-0/);
  });
});
