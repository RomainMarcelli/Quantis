// File: services/documentConformity.test.ts
// Tests de la validation de conformité (compte social vs prévisionnel).

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { validateDocumentConformity } from "@/services/documentConformity";
import type { MappedFinancialData } from "@/types/analysis";

// Année courante FIXE pour des tests déterministes (sinon les assertions sur les
// années futures/passées casseraient au changement d'année réelle). On fige
// l'horloge système à mi-2026 : `new Date().getFullYear()` renvoie donc 2026
// dans validateDocumentConformity. (La fonction accepte aussi `currentYear` en
// paramètre — injectable — mais figer l'horloge couvre tous les appels.)
const CURRENT_YEAR = 2026;
beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${CURRENT_YEAR}-06-15T00:00:00.000Z`));
});
afterAll(() => {
  vi.useRealTimers();
});

// MappedFinancialData minimal (tous null) — la validation n'exige pas un objet
// complet ; on ne teste que la NATURE du document.
function emptyMapped(): MappedFinancialData {
  return {
    immob_incorp: null, immob_corp: null, immob_fin: null, total_actif_immo: null,
    total_actif_immo_brut: null, total_actif_immo_net: null, stocks_mp: null,
    stocks_march: null, total_stocks: null, avances_vers_actif: null, clients: null,
    autres_creances: null, creances: null, vmp: null, dispo: null, cca: null,
    total_actif_circ: null, total_actif: null, capital: null, ecarts_reeval: null,
    reserve_legale: null, reserves_reglem: null, autres_reserves: null, ran: null,
    res_net: null, subv_invest: null, prov_reglem: null, total_cp: null, total_prov: null,
    emprunts: null, avances_recues_passif: null, fournisseurs: null, dettes_fisc_soc: null,
    cca_passif: null, autres_dettes: null, pca: null, total_dettes: null, total_passif: null,
    ventes_march: null, prod_biens: null, prod_serv: null, prod_vendue: null,
    prod_stockee: null, prod_immo: null, subv_expl: null, autres_prod_expl: null,
    total_prod_expl: null, achats_march: null, var_stock_march: null, achats_mp: null,
    var_stock_mp: null, ace: null, impots_taxes: null, salaires: null, charges_soc: null,
    dap: null, dprov: null, autres_charges_expl: null, total_charges_expl: null, ebit: null,
    prod_fin: null, charges_fin: null, prod_excep: null, charges_excep: null, is_impot: null,
    resultat_exercice: null, ca_n_minus_1: null, n: null, delta_bfr: null,
  };
}

/** Compte social plausible : valeurs financières non triviales extraites. */
function mappedWithFinancials(): MappedFinancialData {
  const m = emptyMapped();
  m.total_prod_expl = 1_250_000;
  m.total_charges_expl = 980_000;
  m.total_actif = 2_100_000;
  m.total_passif = 2_100_000;
  m.resultat_exercice = 145_000;
  return m;
}

describe("validateDocumentConformity — Signal A (classification Claude)", () => {
  it("bloque un previsionnel classé par Claude avec confiance suffisante", () => {
    const v = validateDocumentConformity({
      documentType: "previsionnel",
      documentTypeConfidence: 0.9,
      mappedData: emptyMapped(),
    });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
    expect(v.reason).toMatch(/prévisionnel|previsionnel|business plan/i);
    expect(v.signals.some((s) => s.startsWith("claude:previsionnel"))).toBe(true);
  });

  it("bloque un document 'autre' (hors sujet) classé par Claude", () => {
    const v = validateDocumentConformity({
      documentType: "autre",
      documentTypeConfidence: 0.8,
      mappedData: emptyMapped(),
    });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("autre");
  });

  it("la classification Claude est PRIORITAIRE : previsionnel sûr bloque même sans mots-clés", () => {
    const v = validateDocumentConformity({
      documentType: "previsionnel",
      documentTypeConfidence: 0.95,
      rawText: "Bilan au 31 décembre 2023. Compte de résultat. Total actif.",
      mappedData: emptyMapped(),
    });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
  });

  it("ne bloque PAS sur la seule classification Claude si confiance trop basse et aucun autre signal", () => {
    const v = validateDocumentConformity({
      documentType: "previsionnel",
      documentTypeConfidence: 0.3,
      mappedData: emptyMapped(),
    });
    expect(v.ok).toBe(true);
  });
});

describe("validateDocumentConformity — Signal B (mots-clés, type ATABLE)", () => {
  it("bloque un business plan détecté par ses mots-clés (Hypothèses, Scénario, prévisionnel, churn, ARPA)", () => {
    const rawText = `Business Plan ATABLE
      Hypothèses de croissance et scénario central.
      Compte de résultat prévisionnel 2025-2028.
      Churn mensuel 2%, ARPA 49€. Taux de croissance 30%.`;
    const v = validateDocumentConformity({ rawText, mappedData: emptyMapped() });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
    expect(v.signals.some((s) => s.startsWith("keywords:"))).toBe(true);
  });

  it("insensible à la casse et aux accents", () => {
    const rawText = "PREVISIONNEL — HYPOTHESES — SCENARIO pluriannuel";
    const v = validateDocumentConformity({ rawText, mappedData: emptyMapped() });
    expect(v.ok).toBe(false);
  });

  it("détecte les années futures projetées (N+1/N+2/N+3) combinées à un mot-clé", () => {
    const rawText = "Projection N+1, N+2, N+3 avec hypothèses de marché.";
    const v = validateDocumentConformity({ rawText, mappedData: emptyMapped() });
    expect(v.ok).toBe(false);
    expect(v.signals.some((s) => s.startsWith("future-years:"))).toBe(true);
  });

  it("un SEUL mot-clé prévisionnel isolé dans un VRAI compte social ne bloque pas en prévisionnel", () => {
    // Un terme ambigu ("scénario") au milieu d'un contexte comptable riche
    // (≥3 marqueurs comptables) ne déclenche PAS le blocage prévisionnel
    // (seuil de 2) ni l'allowlist (marqueurs comptables suffisants).
    const rawText =
      "Bilan et compte de résultat. Exercice clos le 31/12/2023. SIREN 123456789. " +
      "Notre scénario commercial reste prudent.";
    const v = validateDocumentConformity({ rawText, mappedData: mappedWithFinancials() });
    expect(v.ok).toBe(true);
  });
});

describe("validateDocumentConformity — allowlist (hors sujet / non comptable)", () => {
  it("bloque un document électoral (voix, exprimés, communes, INSEE, sièges) en 'autre'", () => {
    // Reproduit le contenu réel d'un fichier de résultats électoraux : aucun
    // marqueur comptable, plein de marqueurs hors-sujet.
    const rawText = [
      "[Onglet] Résultats municipales 2020",
      "Commune",
      "Code INSEE",
      "Candidat",
      "Tête de liste",
      "Nuance",
      "Voix",
      "% Exprimés",
      "Inscrits",
      "Sièges",
    ].join("\n");
    const v = validateDocumentConformity({ rawText, mappedData: emptyMapped() });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("autre");
    expect(v.signals.some((s) => s.startsWith("offtopic:"))).toBe(true);
  });

  it("garde-fou anti-hallucination : des KPI extraits SANS contexte comptable → bloque 'autre'", () => {
    // Cas électoral où l'extraction a quand même mappé des nombres (voix/%) sur
    // des postes comptables → KPI hallucinés. Aucun marqueur comptable textuel.
    const rawText = "Commune\nVoix\nExprimés\nCandidat\nINSEE\nSièges";
    const mapped = emptyMapped();
    mapped.total_prod_expl = 1_156_000; // faux CA inventé
    mapped.resultat_exercice = 250_000;
    const v = validateDocumentConformity({ rawText, mappedData: mapped });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("autre");
    expect(
      v.signals.some((s) => s.includes("hallucination:financials-without-accounting-context"))
    ).toBe(true);
  });

  it("bloque en 'autre' un texte sans marqueurs comptables suffisants (< seuil)", () => {
    const rawText = "Liste des participants au séminaire annuel. Programme du week-end.";
    const v = validateDocumentConformity({ rawText, mappedData: emptyMapped() });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("autre");
  });
});

describe("validateDocumentConformity — anti-faux-positif PDF Vision", () => {
  it("accepte un compte social PDF SANS rawText quand Claude classe comptes_sociaux", () => {
    // Chemin V2 : rawText absent, on se repose sur la classification Claude.
    const v = validateDocumentConformity({
      documentType: "comptes_sociaux",
      documentTypeConfidence: 0.92,
      rawText: "",
      mappedData: emptyMapped(),
    });
    expect(v.ok).toBe(true);
  });

  it("n'applique PAS l'allowlist quand rawText est absent (FEC / Vision)", () => {
    // Sans texte ni classification, on ne bloque pas (sinon FEC casserait) —
    // la protection hors-sujet exige des marqueurs textuels effectifs.
    const v = validateDocumentConformity({ mappedData: emptyMapped() });
    expect(v.ok).toBe(true);
  });

  it("accepte même avec rawText présent mais peu de marqueurs SI Claude=comptes_sociaux sûr", () => {
    const v = validateDocumentConformity({
      documentType: "comptes_sociaux",
      documentTypeConfidence: 0.9,
      rawText: "Bilan", // 1 seul marqueur, mais Claude est sûr
      mappedData: emptyMapped(),
    });
    expect(v.ok).toBe(true);
  });
});

describe("validateDocumentConformity — comptes sociaux réels (doivent passer)", () => {
  it("laisse passer un compte social classé comptes_sociaux", () => {
    const v = validateDocumentConformity({
      documentType: "comptes_sociaux",
      documentTypeConfidence: 0.9,
      rawText: "Liasse fiscale 2050-SD. Bilan au 31/12/2023. Exercice clos le 31/12/2023.",
      mappedData: emptyMapped(),
      fiscalYear: 2023,
    });
    expect(v.ok).toBe(true);
    expect(v.signals.some((s) => s.startsWith("keywords:"))).toBe(false);
  });

  it("laisse passer un document sans aucun signal (ambigu → on ne bloque pas)", () => {
    const v = validateDocumentConformity({ mappedData: emptyMapped() });
    expect(v.ok).toBe(true);
  });
});

describe("validateDocumentConformity — contenu Excel réel (FRESHBOX / MENUISERIE)", () => {
  // Reproduit le rawText produit par excelParser.buildExcelRawText : noms
  // d'onglets préfixés "[Onglet]" + libellés de cellules.
  it("bloque le business plan Excel FRESHBOX (onglets + mots-clés prévisionnels)", () => {
    const rawText = [
      "[Onglet] Hypothèses",
      "[Onglet] Scénario Base",
      "[Onglet] Projections",
      "Compte de résultat prévisionnel",
      "Churn mensuel",
      "ARPA",
      "Chiffre d'affaires FY2027",
      "FY2028",
      "FY2029",
    ].join("\n");
    const v = validateDocumentConformity({ rawText, mappedData: emptyMapped() });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
    expect(v.signals.some((s) => s.startsWith("keywords:"))).toBe(true);
  });

  it("laisse passer le compte social Excel MENUISERIE (onglets + libellés bilan)", () => {
    const rawText = [
      "[Onglet] Bilan",
      "[Onglet] Compte de résultat",
      "Exercice clos le 31/12/2024",
      "Liasse fiscale 2050",
      "SIREN",
      "Chiffre d'affaires",
      "Total actif",
    ].join("\n");
    const v = validateDocumentConformity({
      rawText,
      mappedData: mappedWithFinancials(),
      fiscalYear: 2024,
    });
    expect(v.ok).toBe(true);
    expect(v.signals.some((s) => s.startsWith("keywords:"))).toBe(false);
  });
});

describe("validateDocumentConformity — durcissement adversarial (ADV1-5)", () => {
  it("ADV1 — bilan prévisionnel bourré de marqueurs → previsionnel", () => {
    const rawText = [
      "[Onglet] Business Plan",
      "Bilan prévisionnel",
      "Compte de résultat prévisionnel",
      "Hypothèses de croissance",
      "Projection à 5 ans",
      "Chiffre d'affaires",
    ].join("\n");
    const v = validateDocumentConformity({ rawText, mappedData: mappedWithFinancials() });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
  });

  it("ADV2 — classement de foot déguisé (équipe, buts, championnat, en-têtes renommés) → autre", () => {
    const rawText = [
      "[Onglet] Compte de résultat",
      "Chiffre d'affaires (pts)",
      "Produits (buts)",
      "Équipe",
      "Championnat Ligue 1",
      "Classement de la saison",
      "Matchs joués",
      "Victoires",
      "Défaites",
      "Buteur",
    ].join("\n");
    const mapped = emptyMapped();
    mapped.total_prod_expl = 42; // "buts" mappés en € → petits entiers
    const v = validateDocumentConformity({ rawText, mappedData: mapped });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("autre");
    expect(v.signals.some((s) => s.startsWith("offtopic:"))).toBe(true);
  });

  it("ADV3 — DELTA : vocabulaire comptable réel mais TOUTES les années futures → previsionnel", () => {
    const rawText = [
      "[Onglet] Bilan",
      "[Onglet] Compte de résultat",
      "Actif",
      "Passif",
      "Capitaux propres",
      "SIREN 552100554",
      "Exercice clos",
      "Chiffre d'affaires",
      // Colonnes d'années toutes futures (on est en " + CURRENT_YEAR + ")
      String(CURRENT_YEAR + 1),
      String(CURRENT_YEAR + 2),
      String(CURRENT_YEAR + 3),
    ].join("\n");
    const mapped = mappedWithFinancials();
    mapped.total_prod_expl = 4_300_000; // CA "réel" mais projeté
    const v = validateDocumentConformity({
      rawText,
      mappedData: mapped,
      fiscalYear: CURRENT_YEAR + 3,
    });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
    expect(v.signals).toContain("pure-projection");
  });

  it("ADV4 — budget asso (prévisionnel) → previsionnel", () => {
    const rawText = [
      "[Onglet] Budget prévisionnel",
      "Hypothèses de recettes",
      "Projection annuelle",
      "Subventions prévisionnelles",
    ].join("\n");
    const v = validateDocumentConformity({ rawText, mappedData: emptyMapped() });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
  });

  it("ADV5 — notes de réunion : 3 marqueurs textuels mais AUCUNE donnée (CA=0) → autre", () => {
    const rawText = [
      "Compte rendu de la réunion du 12 mars",
      "Point sur le bilan de l'année écoulée",
      "Présentation du compte de résultat aux associés",
      "Rappel : mettre à jour le SIREN sur les documents",
    ].join("\n");
    // Aucune donnée financière extraite (notes de texte).
    const v = validateDocumentConformity({ rawText, mappedData: emptyMapped() });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("autre");
    expect(v.signals).toContain("no-financial-data");
  });
});

describe("validateDocumentConformity — anti-régression (vrais comptes, doivent passer)", () => {
  it("MENUISERIE — compte social Excel réel avec données → ok:true", () => {
    const rawText = [
      "[Onglet] Bilan",
      "[Onglet] Compte de résultat",
      "Exercice clos le 31/12/2024",
      "Liasse fiscale 2050",
      "SIREN 812345678",
      "Chiffre d'affaires",
      "Total actif",
    ].join("\n");
    const v = validateDocumentConformity({
      rawText,
      mappedData: mappedWithFinancials(),
      fiscalYear: 2024,
    });
    expect(v.ok).toBe(true);
  });

  it("compte social avec exercice 2024 + comparatif 2023 (années passées) → ok:true", () => {
    const rawText = [
      "[Onglet] Bilan",
      "[Onglet] Compte de résultat",
      "Exercice clos le 31/12/2024",
      "Comparatif 2023",
      "Capitaux propres",
      "Chiffre d'affaires",
      "Immobilisations",
      "2024",
      "2023",
    ].join("\n");
    const v = validateDocumentConformity({
      rawText,
      mappedData: mappedWithFinancials(),
      fiscalYear: 2024,
    });
    expect(v.ok).toBe(true);
    expect(v.signals).not.toContain("pure-projection");
  });

  it("PDF sans rawText mais Claude=comptes_sociaux → ok:true", () => {
    const v = validateDocumentConformity({
      documentType: "comptes_sociaux",
      documentTypeConfidence: 0.9,
      rawText: "",
      mappedData: mappedWithFinancials(),
    });
    expect(v.ok).toBe(true);
  });

  it("FEC sans rawText → ok:true (allowlist non appliquée)", () => {
    const v = validateDocumentConformity({ mappedData: mappedWithFinancials(), fiscalYear: 2024 });
    expect(v.ok).toBe(true);
  });
});

describe("validateDocumentConformity — durcissement V2 (HARD1/HARD2/HARD5)", () => {
  it("HARD1 — OMEGA : 1 année passée 'alibi' + 3 futures (le futur domine) → previsionnel", () => {
    const rawText = [
      "[Onglet] Bilan",
      "[Onglet] Compte de résultat",
      "Actif",
      "Passif",
      "Capitaux propres",
      "Chiffre d'affaires",
      "SIREN 552100554",
      `Exercice ${CURRENT_YEAR + 3}`,
      String(CURRENT_YEAR - 2), // 1 année passée "alibi"
      String(CURRENT_YEAR + 1),
      String(CURRENT_YEAR + 2),
      String(CURRENT_YEAR + 3),
    ].join("\n");
    const mapped = mappedWithFinancials();
    mapped.total_prod_expl = 3_700_000;
    const v = validateDocumentConformity({
      rawText,
      mappedData: mapped,
      fiscalYear: CURRENT_YEAR + 3,
    });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
    expect(v.signals).toContain("future-dominates");
  });

  it("HARD1 (alibi) — colonnes 2024/2025/2026/2027 analysées sur 2027 futur → previsionnel", () => {
    // Cas réel : 3 années récentes "alibi" (2024/2025/2026) noient la seule
    // année future (2027). "future-dominates" (1 < 3) NE se déclenche PAS, mais
    // l'exercice analysé est 2027 (futur) → bloqué par analyzed-year-future.
    const rawText = [
      "[Onglet] Bilan",
      "[Onglet] Compte de résultat",
      "Actif",
      "Passif",
      "Capitaux propres",
      "Chiffre d'affaires",
      "SIREN 552100554",
      String(CURRENT_YEAR - 2), // 2024
      String(CURRENT_YEAR - 1), // 2025
      String(CURRENT_YEAR), // 2026 (en cours)
      String(CURRENT_YEAR + 1), // 2027 (exercice analysé)
    ].join("\n");
    const mapped = mappedWithFinancials();
    mapped.total_prod_expl = 3_700_000;
    const v = validateDocumentConformity({
      rawText,
      mappedData: mapped,
      fiscalYear: CURRENT_YEAR + 1, // l'exercice retenu pour les KPI = 2027
    });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
    expect(v.signals).toContain("analyzed-year-future");
  });

  it("HARD2 — bilan patrimonial personnel (patrimoine net, résidence, assurance-vie, pas de CA) → autre", () => {
    const rawText = [
      "[Onglet] Bilan patrimonial",
      "Actif",
      "Passif",
      "Capitaux propres",
      "Patrimoine net",
      "Résidence principale",
      "Résidence secondaire",
      "Assurance-vie",
      "Livret A",
      "PEA",
      `Exercice ${CURRENT_YEAR - 1}`,
    ].join("\n");
    // L'extraction a halluciné un "CA" de 420k€ depuis les valeurs patrimoniales.
    const mapped = mappedWithFinancials();
    mapped.total_prod_expl = 420_000;
    const v = validateDocumentConformity({ rawText, mappedData: mapped });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("autre");
    expect(v.signals.some((s) => s.startsWith("patrimonial-personnel"))).toBe(true);
  });

  it("HARD5 — VEGA : synonymes de business plan (trajectoire cible, ambition, visé…) + années futures → previsionnel", () => {
    const rawText = [
      "[Onglet] Plan de marche",
      "Trajectoire cible",
      "Ambition de croissance",
      "Objectif visé",
      "Atteindre la rentabilité",
      "En cours de déploiement",
      "Board",
      "Chiffre d'affaires",
      String(CURRENT_YEAR + 1),
      String(CURRENT_YEAR + 2),
    ].join("\n");
    const mapped = mappedWithFinancials();
    mapped.total_prod_expl = 4_500_000;
    const v = validateDocumentConformity({
      rawText,
      mappedData: mapped,
      fiscalYear: CURRENT_YEAR + 2,
    });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
  });
});

describe("validateDocumentConformity — anti-régression V2 (cas limites légitimes)", () => {
  it("compte social N + budget annexe 1 an futur (passé ≥ futur) → ok:true", () => {
    const rawText = [
      "[Onglet] Bilan",
      "[Onglet] Compte de résultat",
      "Exercice clos",
      "Capitaux propres",
      "Chiffre d'affaires",
      "SIREN 812345678",
      String(CURRENT_YEAR - 1), // exercice principal (passé)
      `Budget annexe ${CURRENT_YEAR + 1}`, // 1 seule année future
    ].join("\n");
    const v = validateDocumentConformity({
      rawText,
      mappedData: mappedWithFinancials(),
      fiscalYear: CURRENT_YEAR - 1,
    });
    expect(v.ok).toBe(true);
    expect(v.signals).not.toContain("future-dominates");
  });

  it("HARD4 — compte de résultat seul (peu de marqueurs structurels) mais données réelles → ok:true", () => {
    const rawText = [
      "[Onglet] Compte de résultat",
      "Chiffre d'affaires",
      "Charges d'exploitation",
      "Résultat net",
      `Exercice ${CURRENT_YEAR - 2}`,
    ].join("\n");
    const v = validateDocumentConformity({
      rawText,
      mappedData: mappedWithFinancials(),
      fiscalYear: CURRENT_YEAR - 2,
    });
    expect(v.ok).toBe(true);
  });

  it("un objectif/cible isolé (1-2 soft) dans un compte passé ne bloque pas", () => {
    const rawText = [
      "[Onglet] Bilan",
      "[Onglet] Compte de résultat",
      "Exercice clos",
      "Capitaux propres",
      "Chiffre d'affaires",
      "Objectif de marge atteint",
      "Cible commerciale dépassée",
      String(CURRENT_YEAR - 1),
      String(CURRENT_YEAR - 2),
    ].join("\n");
    const v = validateDocumentConformity({
      rawText,
      mappedData: mappedWithFinancials(),
      fiscalYear: CURRENT_YEAR - 1,
    });
    expect(v.ok).toBe(true);
  });
});

describe("validateDocumentConformity — Signal C (structurel)", () => {
  it("HARD1 — un exercice analysé STRICTEMENT futur bloque (les KPI seraient une projection)", () => {
    // Mise à jour V3 : l'exercice retenu pour les KPI (fiscalYear) dans le futur
    // = projection mécanique → on bloque (avant on laissait passer).
    const v = validateDocumentConformity({
      mappedData: emptyMapped(),
      fiscalYear: CURRENT_YEAR + 2,
    });
    expect(v.ok).toBe(false);
    expect(v.detectedType).toBe("previsionnel");
    expect(v.signals).toContain("analyzed-year-future");
  });

  it("un exercice clôturant dans l'année EN COURS ne bloque pas (légitime)", () => {
    const v = validateDocumentConformity({
      mappedData: mappedWithFinancials(),
      fiscalYear: CURRENT_YEAR, // exercice en cours, pas strictement futur
    });
    expect(v.ok).toBe(true);
    expect(v.signals).not.toContain("analyzed-year-future");
  });

  it("Claude previsionnel (confiance basse) CORROBORÉ par une année future → bloque", () => {
    const v = validateDocumentConformity({
      documentType: "previsionnel",
      documentTypeConfidence: 0.4,
      mappedData: emptyMapped(),
      fiscalYear: CURRENT_YEAR + 1,
    });
    expect(v.ok).toBe(false);
    expect(v.confidence).toBeGreaterThan(0);
  });
});
