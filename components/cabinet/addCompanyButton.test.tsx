// File: components/cabinet/addCompanyButton.test.tsx
// Role: test structurel (lecture source) du bouton "Ajouter une entreprise"
// du portefeuille cabinet — point 4 Lot 2 responsive. Env vitest node.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const VIEW = readFileSync(
  path.join(__dirname, "FirmPortfolioView.tsx"),
  "utf8"
);

describe("FirmPortfolioView — point4 bouton Ajouter une entreprise", () => {
  it("mobile : carré 44px (icône seule), aligné avec les contrôles du header", () => {
    expect(VIEW).toMatch(/h-11 w-11 flex-shrink-0 items-center justify-center[\s\S]{0,80}sm:h-auto sm:w-auto sm:px-3 sm:py-1\.5/);
  });

  it("le libellé n'apparaît qu'à partir de sm (hidden sm:inline) + aria-label pour l'a11y mobile", () => {
    expect(VIEW).toMatch(/aria-label="Ajouter une entreprise"/);
    expect(VIEW).toMatch(/<span className="hidden sm:inline">Ajouter une entreprise<\/span>/);
  });
});
