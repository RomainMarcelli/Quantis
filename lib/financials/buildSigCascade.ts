// File: lib/financials/buildSigCascade.ts
// Role: construit la cascade des Soldes Intermédiaires de Gestion (SIG —
// présentation française du compte de résultat "en cascade") à partir du
// `mappedData` 2033-SD persisté dans une analyse.
//
// SOURCE DE VÉRITÉ — ALIGNEMENT KPI ENGINE
// ----------------------------------------
// Cette cascade DOIT rendre EXACTEMENT les mêmes chiffres que les KPI affichés
// sur la Synthèse (calculés par `services/kpiEngine.ts`). Sinon l'utilisateur
// voit deux montants de "CA" différents selon la page, et perd toute confiance.
//
// Le bug FIX_CASCADE_SIG_CA.md du 09/06/2026 a montré que la cascade lisait
// le CA depuis `ventes_march + prod_vendue` alors que le parsing Excel le
// stocke dans `total_prod_expl` (cf. FIX_PARSING_EXCEL.md §4). Sur le fichier
// TECHNOFROID :
//   - Synthèse  → ca = 2 140 000 ✅ (via computeCa qui retombe sur total_prod_expl)
//   - Cascade   → CA = "—"        ❌ (lisait uniquement les deux champs vides)
//   → cascade fausse sur tout le haut (Marge co. négative, VA fausse, EBE faux),
//     mais REX/RN bons car lus directement depuis ebit/res_net.
//
// FIX : on délègue à `computeCa(m)` (exporté depuis kpiEngine) pour le CA, et
// on réplique INLINE la formule de kpiEngine pour les autres soldes — pas de
// duplication des fallbacks, pas de divergence silencieuse.
//
// Ordre de cascade :
//   1.  Chiffre d'affaires       (= computeCa)
//   2.  Marge commerciale        (uniquement si activité commerciale détectable)
//   3.  Production de l'exercice (uniquement si breakdown disponible)
//   4.  Valeur ajoutée           = effectiveTotalProdExpl − achatsTotal
//                                  (formule kpiEngine.ts:6-18 répliquée)
//   5.  EBE                      = VA − chargesPersonnel (kpiEngine.ts:19-22)
//   6.  Résultat d'exploitation  = m.ebit ?? (effectiveTotalProdExpl − total_charges_expl)
//                                  (kpiEngine.ts:54)
//   7.  Résultat financier       = produits − charges
//   8.  Résultat courant         = REX + R financier
//   9.  Résultat exceptionnel    = produits − charges
//   10. Résultat net             = m.res_net ?? m.resultat_exercice ?? cascade
//                                  (kpiEngine.ts:44)

import type { MappedFinancialData } from "@/types/analysis";
import { computeCa } from "@/services/kpiEngine";

export type SigComponent = {
  /** Libellé vulgarisé. */
  label: string;
  /** Valeur signée : positif = ajoute au solde, négatif = retire. */
  value: number | null;
  /** Code 2033-SD optionnel, en tooltip pour les curieux. */
  pcgCode?: string;
  /** Explication courte en survol. */
  tooltip?: string;
};

export type SigStep = {
  /** Identifiant stable pour clé React + sélection drill-down. */
  id: SigStepId;
  /** Libellé du solde ("Valeur ajoutée", "EBE"…). */
  label: string;
  /** Hiérarchie visuelle :
   *   - "step"         : solde principal de la cascade (Marge co., VA, EBE…)
   *   - "intermediate" : sous-total opérationnel (Production de l'exercice)
   *   - "final"        : Résultat net (en évidence)
   */
  intensity: "step" | "intermediate" | "final";
  /** Valeur du solde sur la période. Null si données insuffisantes. */
  value: number | null;
  /** Détail signé pour le drill-down. */
  components: SigComponent[];
  /** Formule textuelle ("VA + Subv. − Impôts − Charges perso") affichée en
   *  tête du drill-down. */
  formulaHint: string;
};

export type SigStepId =
  | "ca"
  | "marge_commerciale"
  | "production_exercice"
  | "valeur_ajoutee"
  | "ebe"
  | "resultat_exploitation"
  | "resultat_financier"
  | "resultat_courant"
  | "resultat_exceptionnel"
  | "resultat_net";

export type SigCascade = {
  fiscalYear: number | null;
  /** Cascade en ordre d'affichage (CA → Résultat net). */
  steps: SigStep[];
};

// ─── Helpers répliqués depuis kpiEngine (mêmes formules, mêmes null-policies) ─

/** Somme NULLABLE STRICTE : null si l'un des arguments est null.
 *  Identique à kpiEngine.sub étendu — sert pour les soldes qui exigent que
 *  toutes leurs composantes soient présentes (ex: VA = ProdExpl − Achats). */
function strictSum(values: Array<number | null | undefined>): number | null {
  let total = 0;
  for (const v of values) {
    if (v === null || v === undefined || !Number.isFinite(v)) return null;
    total += v;
  }
  return total;
}

/** Somme PARTIELLE : ignore les null. Retourne null seulement si tous null.
 *  Reproduit kpiEngine.sumPartial (services/kpiEngine.ts:280-284). */
function sumPartial(values: Array<number | null | undefined>): number | null {
  let total = 0;
  let hasAny = false;
  for (const v of values) {
    if (v !== null && v !== undefined && Number.isFinite(v)) {
      total += v;
      hasAny = true;
    }
  }
  return hasAny ? total : null;
}

/** Soustraction stricte : null si l'un est null (kpiEngine.sub:286-291). */
function sub(left: number | null, right: number | null): number | null {
  if (left === null || right === null) return null;
  return left - right;
}

/** Négation safe pour les valeurs nullables. */
function neg(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return -value;
}

function comp(label: string, value: number | null, pcgCode?: string, tooltip?: string): SigComponent {
  return { label, value, pcgCode, tooltip };
}

/** Reproduit kpiEngine.ts:6-14 — total des produits d'exploitation effectif. */
function computeEffectiveTotalProdExpl(m: MappedFinancialData): number | null {
  return m.total_prod_expl ??
    sumPartial([
      m.ventes_march,
      m.prod_vendue,
      m.prod_stockee,
      m.prod_immo,
      m.subv_expl,
      m.autres_prod_expl,
    ]);
}

export function buildSigCascade(
  m: MappedFinancialData,
  fiscalYear: number | null
): SigCascade {
  // ── 1. Chiffre d'affaires (DÉLÉGATION kpiEngine.computeCa) ────────────
  // computeCa applique la même politique de fallback que la Synthèse :
  // ventes_march + prod_vendue → si les deux sont null, retombe sur
  // total_prod_expl. C'est le fix du bug FIX_CASCADE_SIG_CA.md.
  const ca = computeCa(m);

  // Composantes du drill-down du CA : on affiche d'abord les sources
  // "natives" si présentes, sinon une ligne "lumped" pointant vers
  // total_prod_expl pour que le drill-down explique le chiffre affiché.
  const hasBreakdownCa = m.ventes_march !== null || m.prod_vendue !== null;
  const caComponents: SigComponent[] = hasBreakdownCa
    ? [
        comp("Ventes de marchandises", m.ventes_march, "FL"),
        comp("Production vendue (biens + services)", m.prod_vendue, "FF + FI"),
      ]
    : [
        comp(
          "Total des produits d'exploitation (lumped)",
          m.total_prod_expl,
          "FR",
          "Le détail Ventes / Production n'est pas exposé par cette source — on retombe sur l'agrégat 2033-SD total_prod_expl, comme le KPI Synthèse.",
        ),
      ];

  // ── 2. Marge commerciale ──────────────────────────────────────────────
  // Significative UNIQUEMENT si une activité commerciale est détectable
  // (ventes_march non-null). Sinon, on évite d'afficher "−910 000" qui
  // n'est qu'un report des achats consommés (cf. bug FIX_CASCADE_SIG_CA).
  const margeCommerciale =
    m.ventes_march !== null
      ? strictSum([
          m.ventes_march,
          neg(m.achats_march) ?? 0,
          neg(m.var_stock_march) ?? 0,
        ])
      : null;
  const margeComponents: SigComponent[] = [
    comp("Ventes de marchandises", m.ventes_march, "FL"),
    comp("− Achats de marchandises", neg(m.achats_march), "FS"),
    comp(
      "− Variation de stocks de marchandises",
      neg(m.var_stock_march),
      "FT",
      "+ si le stock augmente sur la période → réduit la marge.",
    ),
  ];

  // ── 3. Production de l'exercice ───────────────────────────────────────
  // Significative uniquement si au moins UNE des composantes natives est
  // présente. En mode lumped (que total_prod_expl est rempli), null.
  const hasProductionBreakdown =
    m.prod_vendue !== null || m.prod_stockee !== null || m.prod_immo !== null;
  const productionExercice = hasProductionBreakdown
    ? sumPartial([m.prod_vendue, m.prod_stockee, m.prod_immo])
    : null;
  const productionComponents: SigComponent[] = [
    comp("Production vendue", m.prod_vendue, "FF + FI"),
    comp("Production stockée", m.prod_stockee, "FM"),
    comp("Production immobilisée", m.prod_immo, "FN"),
  ];

  // ── 4. Valeur ajoutée ─────────────────────────────────────────────────
  // FORMULE ALIGNÉE sur kpiEngine.ts:6-18 :
  //   VA = effectiveTotalProdExpl − (achats_march + achats_mp + ace)
  // Note : kpiEngine n'inclut PAS var_stock_* dans achatsTotal — on garde
  // strictement la même définition pour ne pas diverger.
  const effectiveTotalProdExpl = computeEffectiveTotalProdExpl(m);
  const achatsTotal = sumPartial([m.achats_march, m.achats_mp, m.ace]);
  const valeurAjoutee = sub(effectiveTotalProdExpl, achatsTotal);
  const vaComponents: SigComponent[] = [
    comp(
      "Produits d'exploitation (effectif)",
      effectiveTotalProdExpl,
      "FR",
      "total_prod_expl ou somme des composantes natives — aligné sur le KPI Synthèse.",
    ),
    comp("− Achats de marchandises", neg(m.achats_march), "FS"),
    comp("− Achats de matières premières", neg(m.achats_mp), "FU"),
    comp("− Autres charges externes", neg(m.ace), "FW", "Loyers, sous-traitance, honoraires…"),
  ];

  // ── 5. Excédent brut d'exploitation (EBE) ─────────────────────────────
  // FORMULE ALIGNÉE sur kpiEngine.ts:19-22 :
  //   chargesPersonnel = impots_taxes + salaires + charges_soc (sumPartial)
  //   EBE              = VA − chargesPersonnel
  const chargesPersonnel = sumPartial([m.impots_taxes, m.salaires, m.charges_soc]);
  const ebe = sub(valeurAjoutee, chargesPersonnel);
  const ebeComponents: SigComponent[] = [
    comp("Valeur ajoutée", valeurAjoutee),
    comp("− Impôts et taxes", neg(m.impots_taxes), "FX"),
    comp("− Salaires bruts", neg(m.salaires), "FY"),
    comp("− Charges sociales", neg(m.charges_soc), "FZ"),
  ];

  // ── 6. Résultat d'exploitation ────────────────────────────────────────
  // FORMULE ALIGNÉE sur kpiEngine.ts:54 :
  //   effectiveEbit = data.ebit ?? sub(effectiveTotalProdExpl, total_charges_expl)
  // C'est l'un des deux soldes (avec res_net) où l'on PRIORISE la valeur
  // explicite stockée — quand Vision/V2 a extrait ebit directement.
  const resultatExploitation =
    m.ebit !== null && Number.isFinite(m.ebit)
      ? m.ebit
      : sub(effectiveTotalProdExpl, m.total_charges_expl);
  const rexComponents: SigComponent[] = m.ebit !== null && Number.isFinite(m.ebit)
    ? [
        comp("Résultat d'exploitation (valeur 2033-SD)", m.ebit, "GG", "Lu directement depuis le champ EBIT du 2033-SD."),
      ]
    : [
        comp("Produits d'exploitation (effectif)", effectiveTotalProdExpl, "FR"),
        comp(
          "− Total des charges d'exploitation",
          neg(m.total_charges_expl),
          "GF",
          "Inclut achats, charges externes, impôts, personnel, DAP, DProv, autres charges.",
        ),
      ];

  // ── 7. Résultat financier ─────────────────────────────────────────────
  const resultatFinancier = sumPartial([m.prod_fin, neg(m.charges_fin)]);
  const rfComponents: SigComponent[] = [
    comp("Produits financiers", m.prod_fin, "GJ → GP"),
    comp("− Charges financières", neg(m.charges_fin), "GR → GU"),
  ];

  // ── 8. Résultat courant avant impôt ───────────────────────────────────
  const resultatCourant = sumPartial([resultatExploitation, resultatFinancier]);
  const rcComponents: SigComponent[] = [
    comp("Résultat d'exploitation", resultatExploitation),
    comp("Résultat financier", resultatFinancier),
  ];

  // ── 9. Résultat exceptionnel ──────────────────────────────────────────
  const resultatExceptionnel = sumPartial([m.prod_excep, neg(m.charges_excep)]);
  const rxComponents: SigComponent[] = [
    comp("Produits exceptionnels", m.prod_excep, "HA → HD"),
    comp("− Charges exceptionnelles", neg(m.charges_excep), "HE → HH"),
  ];

  // ── 10. Résultat net ──────────────────────────────────────────────────
  // FORMULE ALIGNÉE sur kpiEngine.ts:44 — autorité du 2033-SD :
  //   resultat_net = data.res_net ?? data.resultat_exercice
  // Fallback ultime : cascade R courant + R exceptionnel − IS.
  const impotSigned =
    m.is_impot !== null && Number.isFinite(m.is_impot) ? -Math.abs(m.is_impot) : null;
  const resultatNet =
    m.res_net ??
    m.resultat_exercice ??
    sumPartial([resultatCourant, resultatExceptionnel, impotSigned]);
  const netComponents: SigComponent[] = [
    comp("Résultat courant", resultatCourant),
    comp("Résultat exceptionnel", resultatExceptionnel),
    comp("− Impôt sur les bénéfices", impotSigned, "HK"),
  ];

  const steps: SigStep[] = [
    {
      id: "ca",
      label: "Chiffre d'affaires",
      intensity: "step",
      value: ca,
      components: caComponents,
      formulaHint: hasBreakdownCa
        ? "Ventes de marchandises + Production vendue"
        : "Total des produits d'exploitation (lumped — aligné Synthèse)",
    },
    {
      id: "marge_commerciale",
      label: "Marge commerciale",
      intensity: "step",
      value: margeCommerciale,
      components: margeComponents,
      formulaHint: "Ventes − Achats marchandises − Variation de stock",
    },
    {
      id: "production_exercice",
      label: "Production de l'exercice",
      intensity: "intermediate",
      value: productionExercice,
      components: productionComponents,
      formulaHint: "Vendue + Stockée + Immobilisée",
    },
    {
      id: "valeur_ajoutee",
      label: "Valeur ajoutée",
      intensity: "step",
      value: valeurAjoutee,
      components: vaComponents,
      formulaHint: "Produits d'exploitation − Achats − Charges externes",
    },
    {
      id: "ebe",
      label: "Excédent brut d'exploitation (EBE)",
      intensity: "step",
      value: ebe,
      components: ebeComponents,
      formulaHint: "VA − Impôts et taxes − Salaires − Charges sociales",
    },
    {
      id: "resultat_exploitation",
      label: "Résultat d'exploitation",
      intensity: "step",
      value: resultatExploitation,
      components: rexComponents,
      formulaHint:
        m.ebit !== null && Number.isFinite(m.ebit)
          ? "EBIT lu directement (2033-SD)"
          : "Produits d'exploitation − Total des charges d'exploitation",
    },
    {
      id: "resultat_financier",
      label: "Résultat financier",
      intensity: "intermediate",
      value: resultatFinancier,
      components: rfComponents,
      formulaHint: "Produits financiers − Charges financières",
    },
    {
      id: "resultat_courant",
      label: "Résultat courant avant impôt",
      intensity: "step",
      value: resultatCourant,
      components: rcComponents,
      formulaHint: "Résultat d'exploitation + Résultat financier",
    },
    {
      id: "resultat_exceptionnel",
      label: "Résultat exceptionnel",
      intensity: "intermediate",
      value: resultatExceptionnel,
      components: rxComponents,
      formulaHint: "Produits exceptionnels − Charges exceptionnelles",
    },
    {
      id: "resultat_net",
      label: "Résultat net",
      intensity: "final",
      value: resultatNet,
      components: netComponents,
      formulaHint: "res_net 2033-SD (autorité) ou Courant + Exceptionnel − Impôt",
    },
  ];

  return { fiscalYear, steps };
}
