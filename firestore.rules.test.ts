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
