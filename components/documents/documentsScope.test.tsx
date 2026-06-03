// File: components/documents/documentsScope.test.tsx
// Tests structurels (lecture source) du fix « page Documents — bon périmètre ».
// Composants non montables en env node (Firebase / next-navigation) → on
// verrouille le câblage clé. La logique pure d'affichage est testée à part
// (lib/source/resolveSourceAnalyses.test.ts → filterAnalysesByFolder).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const DOCUMENTS = read("components/documents/DocumentsView.tsx");
const PORTFOLIO = read("components/cabinet/FirmPortfolioView.tsx");
const DRAWER = read("components/cabinet/CompanyDrawer.tsx");
const ADD_MANUAL = read("components/cabinet/AddCompanyManualView.tsx");
const UPLOAD = read("components/upload/UploadPageView.tsx");
const MANUAL = read("components/upload/ManualKpiEntryView.tsx");
const FOLDER_STORE = read("services/folderStore.ts");
const ANALYSIS = read("components/analysis/AnalysisDetailView.tsx");

describe("Fix A — Documents affiche les fichiers quelle que soit la source", () => {
  it("le bloc fichiers n'est plus conditionné à activeAccountingSource === 'fec'", () => {
    // Plus aucune ouverture de bloc gardée par cette égalité.
    expect(DOCUMENTS).not.toMatch(/\{activeAccountingSource === "fec" \? \(/);
  });

  it("filtrage STRICT par dossier (filterAnalysesByFolder, plus de folderTouched)", () => {
    expect(DOCUMENTS).toMatch(/filterAnalysesByFolder\(analyses, activeFolder\)/);
    expect(DOCUMENTS).not.toMatch(/folderTouched/);
  });

  it("affiche un libellé discret quand la source active n'est pas fec", () => {
    expect(DOCUMENTS).toMatch(/nonFecSourceLabel/);
  });

  it("cliquer un dossier ne force PAS un switch de source hors contexte fec", () => {
    expect(DOCUMENTS).toMatch(/if \(activeAccountingSource === "fec"\) \{\s*void setActiveAccountingSource\("fec", name\)/);
  });
});

describe("Fix B1 — réinitialisation du pointeur à l'archivage", () => {
  it("FirmPortfolioView lit activeCompanyId et le réinitialise dans removeRow", () => {
    expect(PORTFOLIO).toMatch(/activeCompanyId, setActiveCompanyId/);
    expect(PORTFOLIO).toMatch(/if \(activeCompanyId === companyId\)/);
    expect(PORTFOLIO).toMatch(/setActiveCompanyId\(remaining\[0\]\?\.companyId \?\? null\)/);
  });
});

describe("Fix B2 — pose du pointeur à l'ajout d'entreprise", () => {
  it("AddCompanyManualView pose activeCompanyId sur la company créée", () => {
    expect(ADD_MANUAL).toMatch(/useActiveCompany/);
    expect(ADD_MANUAL).toMatch(/setActiveCompanyId\(createPayload\.companyId\)/);
  });
});

describe("Fix B3 — garde-fou upload/saisie cabinet sans entreprise active", () => {
  it("UploadPageView calcule cabinetNeedsCompany et bloque l'import", () => {
    expect(UPLOAD).toMatch(/cabinetNeedsCompany/);
    expect(UPLOAD).toMatch(/ACCOUNT_TYPES\.FIRM_MEMBER/);
    // garde-fou dans onSubmit (return avant traitement).
    expect(UPLOAD).toMatch(/if \(cabinetNeedsCompany\)/);
  });

  it("ManualKpiEntryView applique le même garde-fou", () => {
    expect(MANUAL).toMatch(/cabinetNeedsCompany/);
    expect(MANUAL).toMatch(/if \(cabinetNeedsCompany\)/);
  });
});

describe("Fix D — message de retrait honnête (soft-delete)", () => {
  it("ne dit plus « définitivement »", () => {
    expect(DRAWER).not.toMatch(/définitivement/i);
  });

  it("explique que les données sont conservées et l'accès dirigeant inchangé", () => {
    expect(DRAWER).toMatch(/conservés/);
    expect(DRAWER).toMatch(/ré-ajouter plus tard/);
  });
});

describe("Aucune suppression de données (soft-delete inchangé)", () => {
  it("la route DELETE archive (archiveCompany), ne supprime pas les analyses", () => {
    const route = read("app/api/cabinet/companies/[companyId]/route.ts");
    expect(route).toMatch(/archiveCompany\(companyId\)/);
    expect(route).not.toMatch(/deleteUserAnalyses|deleteDoc/);
  });
});

// ─── Fix C — dossiers scopés par entreprise ──────────────────────────────────
describe("Fix C-1 — folderStore scopé par companyId + fallback legacy", () => {
  it("FolderRecord porte un companyId", () => {
    expect(FOLDER_STORE).toMatch(/companyId: string \| null/);
  });

  it("listUserFolders accepte companyId et combine company + legacy (sans companyId)", () => {
    expect(FOLDER_STORE).toMatch(/export async function listUserFolders\(\s*userId: string,\s*companyId\?: string \| null/);
    expect(FOLDER_STORE).toMatch(/where\("companyId", "==", companyId\)/);
    // fallback legacy : on n'inclut que les dossiers SANS companyId.
    expect(FOLDER_STORE).toMatch(/if \(d\.data\(\)\.companyId == null\)/);
  });

  it("createUserFolder écrit le companyId", () => {
    expect(FOLDER_STORE).toMatch(/createUserFolder\(\s*userId: string,\s*folderName: string,\s*companyId\?: string \| null/);
    expect(FOLDER_STORE).toMatch(/companyId: scopedCompanyId/);
  });
});

describe("Fix C-2 — DocumentsView scope les dossiers + onglets depuis analyses", () => {
  it("listUserFolders est appelé avec activeCompanyId", () => {
    expect(DOCUMENTS).toMatch(/listUserFolders\(user\.uid, activeCompanyId\)/);
  });

  it("onglets dérivés de l'union (dossiers + folderName des analyses)", () => {
    expect(DOCUMENTS).toMatch(/allAnalyses\.map\(\(a\) => a\.folderName\)/);
  });

  it("dossier par défaut non vide via resolveDocumentsDefaultFolder", () => {
    expect(DOCUMENTS).toMatch(/resolveDocumentsDefaultFolder/);
  });

  it("create/rename/delete de dossier passent activeCompanyId", () => {
    expect(DOCUMENTS).toMatch(/createUserFolder\(user\.uid, name, activeCompanyId\)/);
    expect(DOCUMENTS).toMatch(/renameUserFoldersByName\(user\.uid, oldName, newName, activeCompanyId\)/);
    expect(DOCUMENTS).toMatch(/deleteUserFoldersByName\(user\.uid, name, activeCompanyId\)/);
  });

  it("AnalysisDetailView scope aussi ses dossiers par companyId", () => {
    expect(ANALYSIS).toMatch(/listUserFolders\(currentUser\.uid, activeCompanyId\)/);
  });
});

describe("Fix C-3 — suppression du dossier au retrait (analyses conservées)", () => {
  it("FirmPortfolioView supprime les dossiers de l'entreprise retirée", () => {
    expect(PORTFOLIO).toMatch(/deleteFoldersForCompany/);
    expect(PORTFOLIO).toMatch(/protectedNames: \[DEFAULT_FOLDER_NAME\]/);
  });

  it("deleteFoldersForCompany ne supprime QUE des dossiers (collection folders), jamais d'analyses", () => {
    // folderStore opère sur la collection "folders" uniquement ; il ne référence
    // jamais la collection "analyses" ni n'importe analysisStore.
    expect(FOLDER_STORE).toMatch(/export async function deleteFoldersForCompany/);
    expect(FOLDER_STORE).toMatch(/const COLLECTION = "folders"/);
    expect(FOLDER_STORE).not.toMatch(/"analyses"/);
    expect(FOLDER_STORE).not.toMatch(/analysisStore/);
  });
});

// ─── Fix — création auto du dossier d'entreprise + import scopé ───────────────
describe("Fix auto — dossier auto au nom de l'entreprise (centralisé serveur)", () => {
  const CREATE_ROUTE = read("app/api/cabinet/companies/create/route.ts");
  const COMPANY_MATCHING = read("services/companies/companyMatching.ts");
  const FOLDER_ADMIN = read("services/folders/companyFolderAdmin.ts");

  it("la route create appelle ensureCompanyFolder avec le companyId créé", () => {
    expect(CREATE_ROUTE).toMatch(/ensureCompanyFolder\(/);
    expect(CREATE_ROUTE).toMatch(/companyId: company\.id/);
    expect(CREATE_ROUTE).toMatch(/companyName: company\.name/);
  });

  it("le chemin OAuth Pennylane Firm (companyMatching) crée aussi le dossier à isNew", () => {
    expect(COMPANY_MATCHING).toMatch(/ensureCompanyFolder\(/);
    // appelé après création, juste avant le return final isNew: true.
    expect(COMPANY_MATCHING).toMatch(/ensureCompanyFolder[\s\S]*return \{ company, isNew: true \}/);
  });

  it("ensureCompanyFolder est idempotent (check par companyId avant création)", () => {
    expect(FOLDER_ADMIN).toMatch(/where\("companyId", "==", params\.companyId\)/);
    expect(FOLDER_ADMIN).toMatch(/if \(already\)/);
    expect(FOLDER_ADMIN).toMatch(/const COLLECTION = "folders"/);
  });

  it("AddCompanyManualView ne crée plus le dossier côté client (centralisé serveur)", () => {
    expect(ADD_MANUAL).not.toMatch(/createUserFolder\(/);
  });
});

describe("Fix 3 — import scopé sur le dossier de l'entité active", () => {
  it("UploadPageView utilise le nom de l'entité active comme dossier cible", () => {
    expect(UPLOAD).toMatch(/useEntityName\("companies", activeCompanyId\)/);
    expect(UPLOAD).toMatch(/const folderName = targetFolderName/);
  });

  it("ManualKpiEntryView utilise aussi le dossier de l'entité active", () => {
    expect(MANUAL).toMatch(/useEntityName\("companies", activeCompanyId\)/);
    expect(MANUAL).toMatch(/folderName: targetFolderName/);
  });
});
