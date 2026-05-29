// File: components/analysis/analysisSourceNav.test.tsx
// Role: tests structurels (lecture source) du fix FIX_ANALYSIS_SOURCE_NAV.
// AnalysisDetailView et AppSidebar ne sont pas montables en env node (vitest
// sans jsdom + dépendances Firebase). On verrouille donc le câblage clé qui
// pourrait régresser silencieusement :
//   - Mission 1 : la liasse du dashboard est filtrée par SOURCE active
//     (filterAnalysesBySource / resolveCurrentAnalysisForSource), comme /synthese ;
//   - Mission 2 : nav « Tableau de bord » → /analysis?tab=creation-valeur +
//     garde-fou onglet par défaut.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..", "..");
function read(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

const ANALYSIS = read("components/analysis/AnalysisDetailView.tsx");
const SIDEBAR = read("components/layout/AppSidebar.tsx");
const SYNTHESE = read("components/synthese/SyntheseView.tsx");
const YEAR_HOOK = read("hooks/useSourceScopedYear.ts");

describe("Mission 1 — /analysis lit la même source active que /synthese", () => {
  it("importe le filtre unifié partagé (filterAnalysesBySource)", () => {
    expect(ANALYSIS).toMatch(/filterAnalysesBySource/);
    expect(ANALYSIS).toMatch(/resolveCurrentAnalysisForSource/);
    // même helper que /synthese (cohérence de la source de vérité)
    expect(SYNTHESE).toMatch(/filterAnalysesBySource/);
  });

  it("utilise le même hook useActiveDataSource avec le companyId effectif", () => {
    expect(ANALYSIS).toMatch(/useActiveDataSource\(\{[\s\S]*companyId:\s*activeCompanyId/);
    expect(ANALYSIS).toMatch(/useEffectiveCompanyId\(\)/);
  });

  it("dérive les analyses du dashboard de la SOURCE active (sourceAnalyses)", () => {
    expect(ANALYSIS).toMatch(/const sourceAnalyses = useMemo/);
    expect(ANALYSIS).toMatch(/filterAnalysesBySource\(\s*allAnalyses,\s*activeAccountingSource,\s*activeFecFolderName/);
    // les options d'année + la liasse par année dérivent de sourceAnalyses
    expect(ANALYSIS).toMatch(/buildSyntheseYearOptions\(sourceAnalyses/);
    expect(ANALYSIS).toMatch(/const sourceAnalysesByYear = useMemo/);
  });

  it("sélectionne la liasse du dashboard via resolveCurrentAnalysisForSource (hors vue Documents)", () => {
    expect(ANALYSIS).toMatch(/if \(isDocumentsView\) return;[\s\S]*resolveCurrentAnalysisForSource\(\s*sourceAnalysesByYear/);
  });

  it("la sélection par dossier (legacy) est cantonnée à la vue Documents", () => {
    expect(ANALYSIS).toMatch(/if \(!isDocumentsView\) return;[\s\S]*analysesInCurrentFolder/);
  });

  it("ne retombe pas sur history[0] quand une source est active (badge correct)", () => {
    expect(ANALYSIS).toMatch(/if \(!selected && !activeAccountingSource\)/);
  });
});

describe("Mission 2 — navigation Tableau de bord + onglet par défaut", () => {
  it("le lien nav pointe vers /analysis?tab=creation-valeur", () => {
    expect(SIDEBAR).toMatch(/id:\s*"analysis"[\s\S]*href:\s*"\/analysis\?tab=creation-valeur"/);
  });

  it("« Tableau de bord » re-navigue même s'il est déjà actif", () => {
    expect(SIDEBAR).toMatch(/allowNavWhenActive = item\.id === "analysis"/);
    expect(SIDEBAR).toMatch(/active && !allowNavWhenActive \? undefined :/);
    expect(SIDEBAR).toMatch(/onClick=\{navClick\}/);
  });

  it("garde-fou : /analysis sans ?tab= redirige vers ?tab=creation-valeur", () => {
    expect(ANALYSIS).toMatch(/DEFAULT_ANALYSIS_TAB.*=.*"creation-valeur"/);
    expect(ANALYSIS).toMatch(/if \(!initialTabFromQuery\)[\s\S]*router\.replace\(`\/analysis\?tab=\$\{DEFAULT_ANALYSIS_TAB\}`\)/);
  });

  it("le drawer mobile se ferme à la navigation (navigateAndClose → closeDrawer)", () => {
    expect(SIDEBAR).toMatch(/const navigateAndClose = \(href: string\) => \{[\s\S]*closeDrawer\(\)/);
  });
});

describe("Onglet conservé au changement de source", () => {
  it("l'onglet n'est PLUS réinitialisé sur analysis?.id (effet de reset supprimé)", () => {
    // L'ancien effet faisait setActiveDashboardTab(... ?? DEFAULT) sur
    // [analysis?.id] → reset au changement de source. Il ne doit plus exister.
    expect(ANALYSIS).not.toMatch(/setActiveDashboardTab\([\s\S]*\?\? DEFAULT_ANALYSIS_TAB[\s\S]*\n\s*\}, \[analysis\?\.id/);
  });

  it("la sélection d'onglet synchronise l'URL ?tab= (selectDashboardTab)", () => {
    expect(ANALYSIS).toMatch(/function selectDashboardTab\(nextTab: DashboardTestTabId\)/);
    expect(ANALYSIS).toMatch(/router\.replace\(href\)/);
    // utilisé par le sous-menu sidebar
    expect(ANALYSIS).toMatch(/onSelectItem: \(id\) => \{[\s\S]*selectDashboardTab\(id as DashboardTestTabId\)/);
  });
});

describe("Exercice mémorisé et partagé entre /synthese et /analysis", () => {
  it("les deux vues utilisent le hook source-scopé useSourceScopedYear", () => {
    expect(SYNTHESE).toMatch(/useSourceScopedYear\(\s*activeAccountingSource,\s*yearOptions/);
    expect(ANALYSIS).toMatch(/useSourceScopedYear\(\s*activeAccountingSource,\s*dashboardYearOptions/);
  });

  it("le hook scope PAR source (ref de changement) + décision déterministe + mémorise", () => {
    expect(YEAR_HOOK).toMatch(/readStoredYear\(source\)/);
    expect(YEAR_HOOK).toMatch(/writeStoredYear\(source, year\)/);
    // Décision unique via la fonction pure (plus de race restauration/recalage).
    expect(YEAR_HOOK).toMatch(/resolveYearForSource\(memorized, yearOptions, currentSelected\)/);
    expect(YEAR_HOOK).toMatch(/lastSourceRef/);
    // Sélection manuelle persistée immédiatement.
    expect(YEAR_HOOK).toMatch(/writeStoredYear\(source, value\)/);
  });

  it("aucune des deux vues ne garde un useState local d'année (plus de désync)", () => {
    expect(SYNTHESE).not.toMatch(/const \[selectedYearValue, setSelectedYearValue\] = useState/);
    expect(ANALYSIS).not.toMatch(/const \[selectedDashboardYear, setSelectedDashboardYear\] = useState/);
  });
});
