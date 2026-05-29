// File: components/dashboard/responsiveLot2.test.tsx
// Role: tests structurels (lecture source) du Lot 2 responsive — Vyzor Score
// (cercle agrandi/adaptatif pour que nombre + label tiennent) et Vyzor Agent
// (flèche compacte en haut à droite sur mobile). Env vitest node sans jsdom.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const DIR = __dirname;
const SCORE = readFileSync(path.join(DIR, "VyzorScoreCard.tsx"), "utf8");
const INSIGHT = readFileSync(path.join(DIR, "AIInsight.tsx"), "utf8");

describe("VyzorScoreCard — point2 cercle agrandi/adaptatif", () => {
  it("le cercle est dimensionné en vw borné (jamais de débordement 320/375), carré", () => {
    expect(SCORE).toMatch(/h-\[72vw\] max-h-\[300px\] w-\[72vw\] max-w-\[300px\]/);
    expect(SCORE).toMatch(/sm:h-\[286px\] sm:w-\[286px\] md:h-\[304px\] md:w-\[304px\]/);
  });

  it("le label d'état est adaptatif (text-[10px] sm:text-[11px]) et ne wrappe pas", () => {
    expect(SCORE).toMatch(/whitespace-nowrap text-\[10px\][\s\S]{0,80}sm:text-\[11px\]/);
  });
});

describe("AIInsight — point3 flèche compacte en haut à droite (mobile)", () => {
  it("la flèche est en absolu top-right + compacte sur mobile, en ligne dès md", () => {
    expect(INSIGHT).toMatch(/agent-arrow-shell absolute right-3 top-3 flex h-8 w-8[\s\S]{0,200}md:static md:right-auto md:top-auto md:h-10 md:w-10/);
  });

  it("le groupe texte+icône occupe la largeur (pr-9 sur mobile pour ne pas passer sous la flèche)", () => {
    expect(INSIGHT).toMatch(/flex min-w-0 items-center gap-3 pr-9 md:gap-6 md:pr-0/);
  });

  it("l'icône de flèche est réduite sur mobile (h-4) et normale dès md (h-5)", () => {
    expect(INSIGHT).toMatch(/h-4 w-4 transition-transform[\s\S]{0,80}md:h-5 md:w-5/);
  });
});
