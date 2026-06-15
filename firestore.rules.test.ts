// File: firestore.rules.test.ts
// Tests des Firestore Security Rules (D3 hardening multi-tenant) via l'émulateur.
//
// ⚠️ NÉCESSITE l'émulateur Firestore + @firebase/rules-unit-testing.
// Lancement :
//   npm install            # installe @firebase/rules-unit-testing (devDep)
//   firebase emulators:exec --only firestore "npm run test:rules"
// (Requiert Firebase CLI + Java. Ce fichier n'est PAS exécuté par `npm run
//  test:unit` — il vit hors des patterns include de vitest.config.ts et tourne
//  via vitest.rules.config.ts.)
//
// Vérifie la cible D3 : un compte ne lit les analyses QUE des dossiers
// auxquels il a accès (owner OU membre du cabinet), et la continuité au
// transfert (cabinet ET dirigeant lisent toutes les analyses du dossier).

import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import { Timestamp } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "demo-vyzor-rules",
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  // Seed avec les règles désactivées (contexte admin).
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "firms/firm-1"), {
      name: "Cabinet",
      ownerUserId: "cabinet",
      memberUserIds: ["cabinet"],
    });
    // Dossier transféré : ownerUserId = dirigeant, firmId conservé = firm-1.
    await setDoc(doc(db, "companies/co-X"), {
      ownerUserId: "dirigeant",
      firmId: "firm-1",
      name: "ACME",
      source: "manual",
      status: "active",
    });
    await setDoc(doc(db, "companies/co-Y"), {
      ownerUserId: "autre",
      name: "Autre",
      source: "manual",
      status: "active",
    });
    const base = { createdAt: Timestamp.now(), kpis: {}, financialFacts: {} };
    await setDoc(doc(db, "analyses/an-cabinet"), { ...base, userId: "cabinet", companyId: "co-X" });
    await setDoc(doc(db, "analyses/an-dirigeant"), { ...base, userId: "dirigeant", companyId: "co-X" });
    await setDoc(doc(db, "analyses/an-autre"), { ...base, userId: "autre", companyId: "co-Y" });

    // Dossiers (Fix Firestore rules folders) : scopés companyId (partagés) +
    // legacy (sans companyId, rattaché à un seul userId).
    await setDoc(doc(db, "folders/fo-cabinet-X"), {
      userId: "cabinet", companyId: "co-X", name: "Bilans", nameLower: "bilans", createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, "folders/fo-dirigeant-X"), {
      userId: "dirigeant", companyId: "co-X", name: "FEC", nameLower: "fec", createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, "folders/fo-autre-Y"), {
      userId: "autre", companyId: "co-Y", name: "Privé", nameLower: "privé", createdAt: Timestamp.now(),
    });
    // Legacy : pas de champ companyId, appartient au cabinet.
    await setDoc(doc(db, "folders/fo-legacy-cabinet"), {
      userId: "cabinet", name: "Dossier principal", nameLower: "dossier principal", createdAt: Timestamp.now(),
    });
  });
});

describe("Firestore rules — dossiers (folders) scopés par companyId", () => {
  it("le cabinet (membre firm-1) lit un dossier de co-X créé par le dirigeant", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertSucceeds(getDoc(doc(db, "folders/fo-dirigeant-X")));
  });

  it("le dirigeant (owner de co-X) lit un dossier de co-X créé par le cabinet", async () => {
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertSucceeds(getDoc(doc(db, "folders/fo-cabinet-X")));
  });

  it("le dirigeant peut lister les dossiers de co-X par companyId (query)", async () => {
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertSucceeds(
      getDocs(query(collection(db, "folders"), where("companyId", "==", "co-X"))),
    );
  });

  it("un tiers d'un AUTRE cabinet NE lit PAS les dossiers de co-X", async () => {
    const db = testEnv.authenticatedContext("autre").firestore();
    await assertFails(getDoc(doc(db, "folders/fo-cabinet-X")));
  });

  it("le dirigeant de co-X NE lit PAS les dossiers de co-Y (isolation)", async () => {
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertFails(getDoc(doc(db, "folders/fo-autre-Y")));
  });

  it("le créateur lit son dossier legacy (sans companyId)", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertSucceeds(getDoc(doc(db, "folders/fo-legacy-cabinet")));
  });

  it("un tiers NE lit PAS un dossier legacy d'un autre user", async () => {
    const db = testEnv.authenticatedContext("autre").firestore();
    await assertFails(getDoc(doc(db, "folders/fo-legacy-cabinet")));
  });

  it("le cabinet crée un dossier scopé sur co-X (accès à la Company)", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertSucceeds(
      setDoc(doc(db, "folders/fo-new-cabinet-X"), {
        userId: "cabinet", companyId: "co-X", name: "Liasses", nameLower: "liasses", createdAt: Timestamp.now(),
      }),
    );
  });

  it("un tiers NE crée PAS un dossier scopé sur co-X (pas d'accès à la Company)", async () => {
    const db = testEnv.authenticatedContext("autre").firestore();
    await assertFails(
      setDoc(doc(db, "folders/fo-inject"), {
        userId: "autre", companyId: "co-X", name: "Pirate", nameLower: "pirate", createdAt: Timestamp.now(),
      }),
    );
  });

  it("le cabinet renomme un dossier de co-X créé par le dirigeant", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertSucceeds(
      setDoc(
        doc(db, "folders/fo-dirigeant-X"),
        { userId: "dirigeant", companyId: "co-X", name: "FEC 2025", nameLower: "fec 2025", createdAt: Timestamp.now() },
      ),
    );
  });

  it("interdit le déplacement d'un dossier vers une autre Company (companyId immuable)", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertFails(
      setDoc(
        doc(db, "folders/fo-cabinet-X"),
        { userId: "cabinet", companyId: "co-Y", name: "Bilans", nameLower: "bilans", createdAt: Timestamp.now() },
      ),
    );
  });

  it("interdit le transfert d'ownership d'un dossier (userId immuable)", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertFails(
      setDoc(
        doc(db, "folders/fo-cabinet-X"),
        { userId: "autre", companyId: "co-X", name: "Bilans", nameLower: "bilans", createdAt: Timestamp.now() },
      ),
    );
  });

  it("le cabinet supprime un dossier de co-X", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertSucceeds(deleteDoc(doc(db, "folders/fo-dirigeant-X")));
  });

  it("un tiers NE supprime PAS un dossier de co-X", async () => {
    const db = testEnv.authenticatedContext("autre").firestore();
    await assertFails(deleteDoc(doc(db, "folders/fo-cabinet-X")));
  });
});

describe("Firestore rules — analyses scopées par dossier (D3)", () => {
  it("le dirigeant (owner de co-X) lit l'analyse créée par le cabinet sur co-X", async () => {
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertSucceeds(getDoc(doc(db, "analyses/an-cabinet")));
  });

  it("le cabinet (membre firm-1) lit l'analyse créée par le dirigeant sur co-X", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertSucceeds(getDoc(doc(db, "analyses/an-dirigeant")));
  });

  it("le dirigeant peut lister les analyses de co-X par companyId (query)", async () => {
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertSucceeds(
      getDocs(query(collection(db, "analyses"), where("companyId", "==", "co-X"))),
    );
  });

  it("un tiers sans accès à co-X NE lit PAS ses analyses", async () => {
    const db = testEnv.authenticatedContext("autre").firestore();
    await assertFails(getDoc(doc(db, "analyses/an-cabinet")));
  });

  it("le dirigeant de co-X NE lit PAS les analyses de co-Y (isolation)", async () => {
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertFails(getDoc(doc(db, "analyses/an-autre")));
  });

  it("le cabinet lit le document Company de son dossier (co-X)", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertSucceeds(getDoc(doc(db, "companies/co-X")));
  });
});

// ─── FIX_BUDGET_FIRESTORE_RULES — collection `budgets` ────────────────────
describe("Firestore rules — budgets scopés par companyId (FEAT_BUDGET_VS_ACTUAL)", () => {
  const validBudget = (overrides: Record<string, unknown>) => ({
    companyId: "co-X",
    fiscalYear: 2026,
    mappedData: { total_prod_expl: 3_000_000 },
    sourceFileName: "budget.xlsx",
    uploadedBy: "dirigeant",
    uploadedAt: "2026-06-10T00:00:00.000Z",
    ...overrides,
  });

  it("le dirigeant (owner de co-X) crée le budget de co-X", async () => {
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertSucceeds(setDoc(doc(db, "budgets/co-X_2026"), validBudget({})));
  });

  it("le cabinet (membre firm-1) crée le budget de co-X", async () => {
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertSucceeds(
      setDoc(doc(db, "budgets/co-X_2026"), validBudget({ uploadedBy: "cabinet" })),
    );
  });

  it("un tiers sans accès à co-X NE peut PAS créer le budget de co-X", async () => {
    const db = testEnv.authenticatedContext("autre").firestore();
    await assertFails(
      setDoc(doc(db, "budgets/co-X_2026"), validBudget({ uploadedBy: "autre" })),
    );
  });

  it("le dirigeant lit le budget de co-X (créé par le cabinet)", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "budgets/co-X_2026"),
        validBudget({ uploadedBy: "cabinet" }),
      );
    });
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertSucceeds(getDoc(doc(db, "budgets/co-X_2026")));
  });

  it("un tiers NE lit PAS le budget de co-X (cloisonnement multi-tenant)", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "budgets/co-X_2026"), validBudget({}));
    });
    const db = testEnv.authenticatedContext("autre").firestore();
    await assertFails(getDoc(doc(db, "budgets/co-X_2026")));
  });

  it("le dirigeant supprime le budget de co-X", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "budgets/co-X_2026"), validBudget({}));
    });
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertSucceeds(deleteDoc(doc(db, "budgets/co-X_2026")));
  });

  it("un tiers NE peut PAS supprimer le budget de co-X", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "budgets/co-X_2026"), validBudget({}));
    });
    const db = testEnv.authenticatedContext("autre").firestore();
    await assertFails(deleteDoc(doc(db, "budgets/co-X_2026")));
  });

  it("réimport (update) : le cabinet écrase un budget existant créé par le dirigeant", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "budgets/co-X_2026"), validBudget({}));
    });
    const db = testEnv.authenticatedContext("cabinet").firestore();
    await assertSucceeds(
      setDoc(
        doc(db, "budgets/co-X_2026"),
        validBudget({ uploadedBy: "cabinet", sourceFileName: "budget-v2.xlsx" }),
      ),
    );
  });

  it("refuse l'update qui DÉPLACE le budget vers une autre Company (companyId immuable)", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "budgets/co-X_2026"), validBudget({}));
    });
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertFails(
      setDoc(doc(db, "budgets/co-X_2026"), validBudget({ companyId: "co-Y" })),
    );
  });

  it("refuse la création avec uploadedBy != auth.uid (anti-usurpation)", async () => {
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertFails(
      setDoc(doc(db, "budgets/co-X_2026"), validBudget({ uploadedBy: "cabinet" })),
    );
  });

  it("refuse la création sans companyId (champ obligatoire)", async () => {
    const db = testEnv.authenticatedContext("dirigeant").firestore();
    await assertFails(
      setDoc(doc(db, "budgets/co-X_2026"), {
        fiscalYear: 2026,
        mappedData: {},
        uploadedBy: "dirigeant",
        sourceFileName: "x.xlsx",
        uploadedAt: "2026-06-10T00:00:00.000Z",
      }),
    );
  });
});
