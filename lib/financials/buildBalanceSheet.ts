// File: lib/financials/buildBalanceSheet.ts
// Role: construit un `BalanceSheet` (bilan) à partir du `mappedData`
// 2033-SD persisté dans une analyse.
//
// Structure produite (conforme au PCG français) :
//   ACTIF                              PASSIF
//   ├── Actif immobilisé               ├── Capitaux propres
//   ├── Actif circulant                ├── Provisions pour risques
//   ├── CCA                            ├── Dettes
//   = Total actif                      ├── PCA
//                                      = Total passif
//
// SOURCE DE VÉRITÉ — AUTORITÉ DES AGRÉGATS 2033-SD
// -------------------------------------------------
// Le 09/06/2026 (FIX_BILAN_MAPPING.md), on a constaté que sur les fichiers
// "lumped" (Excel TECHNOFROID — agrégats sans détail ligne par ligne) :
//   - immob_incorp/corp/fin = null    mais total_actif_immo  = 600 000
//   - capital/réserves/...   = null   mais total_cp          = 940 000
//   - emprunts/fournisseurs  = null   mais total_dettes      = 350 000
//   - total_actif = 1 580 000, total_passif = 1 580 000     (renseignés)
// La version précédente ignorait ces agrégats — elle reconstruisait les
// totaux par `sumNullable` des lignes individuelles → toutes les sections
// affichaient "—", et "Capitaux propres" se retrouvait à 268 000 (= la SEULE
// ligne non-null de la section, à savoir "Résultat de l'exercice" = res_net).
//
// FIX : pour CHAQUE total, on PRIORISE l'agrégat 2033-SD quand il existe et
// on retombe sur la somme des lignes uniquement en fallback. Aligné sur
// kpiEngine qui lit `total_cp`, `total_actif`, `total_passif`, `total_dettes`
// directement pour solvabilité / ROE / gearing.
//
// Convention : valeurs stockées en POSITIF dans toutes les sections (le
// bilan additionne en positif des deux côtés). Pas de négatif sauf erreur
// de saisie — le composant CoherenceChecks repérera un total ≠ entre
// actif et passif.

import type { MappedFinancialData } from "@/types/analysis";
import type { BalanceSheet, FinancialLine, FinancialSection } from "@/lib/financials/types";

function sumNullable(values: Array<number | null | undefined>): number | null {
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

function line(
  label: string,
  value: number | null | undefined,
  pcgCode?: string,
  tooltip?: string
): FinancialLine {
  return {
    label,
    value: value === undefined ? null : value,
    pcgCode,
    tooltip,
  };
}

function section(
  title: string,
  kind: FinancialSection["kind"],
  lines: FinancialLine[]
): FinancialSection {
  return {
    title,
    kind,
    lines,
    subtotal: sumNullable(lines.map((l) => l.value)),
  };
}

/** Renvoie l'agrégat 2033-SD s'il est renseigné et fini, sinon la somme
 *  des lignes (fallback historique). Utilisé pour chaque sous-total bilan
 *  afin de prioriser l'autorité 2033-SD sur les compositions de lignes. */
function authoritativeSubtotal(
  authority: number | null | undefined,
  fallback: number | null
): number | null {
  if (authority !== null && authority !== undefined && Number.isFinite(authority)) {
    return authority;
  }
  return fallback;
}

/** Si l'agrégat 2033-SD existe ET que la somme des lignes connues lui est
 *  strictement inférieure, on ajoute une ligne "Autres éléments (agrégé)"
 *  pour le résidu. Permet au drill-down d'avoir des lignes qui SOMMENT bien
 *  au total affiché — sinon l'utilisateur voit "CP = 940 000" et un seul
 *  détail "Résultat = 268 000" sans explication du delta. */
function appendAggregateResidual(
  section: FinancialSection,
  authority: number | null | undefined,
  label: string,
  pcgCode?: string,
  tooltip?: string,
): void {
  if (authority === null || authority === undefined || !Number.isFinite(authority)) return;
  const sumOfLines = sumNullable(section.lines.map((l) => l.value)) ?? 0;
  const residual = authority - sumOfLines;
  // Tolérance arrondi : on n'ajoute pas un résidu microscopique (< 1 €).
  if (Math.abs(residual) < 1) return;
  section.lines.push({
    label,
    value: residual,
    pcgCode,
    tooltip: tooltip ?? "Solde non détaillé par cette source — agrégé pour cohérence avec le total 2033-SD.",
  });
}

export function buildBalanceSheet(
  mapped: MappedFinancialData,
  fiscalYear: number | null
): BalanceSheet {
  // ─── Actif immobilisé ────────────────────────────────────────────────
  const immobilise = section(
    "Actif immobilisé",
    "actif",
    [
      line(
        "Immobilisations incorporelles",
        mapped.immob_incorp,
        "AB → AF",
        "Brevets, logiciels, licences, marques, fonds de commerce."
      ),
      line(
        "Immobilisations corporelles",
        mapped.immob_corp,
        "AN → AP",
        "Bâtiments, machines, outillage, matériel de transport, matériel informatique."
      ),
      line(
        "Immobilisations financières",
        mapped.immob_fin,
        "AR → AV",
        "Titres de participation, prêts à long terme, dépôts et cautionnements."
      ),
    ]
  );
  // Autorité 2033-SD : `total_actif_immo(_net)` prime sur la somme des lignes
  // (les fichiers lumped n'ont pas le détail incorp/corp/fin).
  const immoAuthority = mapped.total_actif_immo_net ?? mapped.total_actif_immo;
  appendAggregateResidual(
    immobilise,
    immoAuthority,
    "Autres immobilisations (agrégé)",
    "AB → AV",
  );
  immobilise.subtotal = authoritativeSubtotal(immoAuthority, immobilise.subtotal);
  // Brut au niveau du sous-total uniquement (la donnée par ligne n'est pas
  // exposée dans MappedFinancialData — seuls les agrégats `total_actif_immo_brut`
  // et `total_actif_immo_net` existent). Affiché en complément du Net dans
  // SectionSubtotal pour respecter la convention bilan papier "Brut · Net".
  if (
    mapped.total_actif_immo_brut !== null
    && Number.isFinite(mapped.total_actif_immo_brut)
  ) {
    immobilise.subtotalBrut = mapped.total_actif_immo_brut;
  }

  // ─── Actif circulant ─────────────────────────────────────────────────
  const circulant = section(
    "Actif circulant",
    "actif",
    [
      line(
        "Stocks (matières + marchandises)",
        mapped.total_stocks,
        "BL → BT",
        "Matières premières, marchandises, en-cours, produits finis."
      ),
      line(
        "Créances clients",
        mapped.clients,
        "BX",
        "Factures émises, en attente de paiement."
      ),
      line(
        "Autres créances",
        mapped.autres_creances,
        "BZ",
        "TVA déductible, acomptes versés, comptes courants associés..."
      ),
      line(
        "Valeurs mobilières de placement",
        mapped.vmp,
        "CD",
        "Placements financiers court terme."
      ),
      line(
        "Disponibilités",
        mapped.dispo,
        "CF",
        "Soldes des comptes bancaires + caisse."
      ),
    ]
  );

  // Autorité 2033-SD : total_actif_circ prime sur la somme des lignes.
  appendAggregateResidual(
    circulant,
    mapped.total_actif_circ,
    "Autres éléments du circulant (agrégé)",
    "BL → CF",
  );
  circulant.subtotal = authoritativeSubtotal(mapped.total_actif_circ, circulant.subtotal);

  const cca = mapped.cca;
  // Autorité 2033-SD : total_actif prime sur la somme des sous-totaux.
  const totalActif = authoritativeSubtotal(
    mapped.total_actif,
    sumNullable([immobilise.subtotal, circulant.subtotal, cca])
  );

  // ─── Capitaux propres ────────────────────────────────────────────────
  const capitauxPropres = section(
    "Capitaux propres",
    "capitaux",
    [
      line("Capital social", mapped.capital, "DA"),
      line("Primes / écarts de réévaluation", mapped.ecarts_reeval, "DB → DD"),
      line("Réserve légale", mapped.reserve_legale, "DE"),
      line("Réserves réglementées", mapped.reserves_reglem, "DF"),
      line("Autres réserves", mapped.autres_reserves, "DG → DH"),
      line(
        "Report à nouveau",
        mapped.ran,
        "DI",
        "Bénéfices ou pertes des années passées non distribués."
      ),
      line(
        "Résultat de l'exercice",
        mapped.res_net ?? mapped.resultat_exercice,
        "DJ",
        "Bénéfice (ou perte) de l'année — viendra grossir le RAN à l'affectation."
      ),
      line("Subventions d'investissement", mapped.subv_invest, "DK"),
      line("Provisions réglementées", mapped.prov_reglem, "DL"),
    ]
  );

  // Autorité 2033-SD : total_cp prime. CRITIQUE — sans ce fix, sur les
  // fichiers lumped (toutes les lignes nulles sauf "Résultat de l'exercice"),
  // le subtotal devenait égal à res_net (ex: 268 000 affiché en "Capitaux
  // propres" au lieu des vrais 940 000). Cf. FIX_BILAN_MAPPING.md.
  appendAggregateResidual(
    capitauxPropres,
    mapped.total_cp,
    "Capital + réserves + RAN (agrégé)",
    "DA → DI",
    "Composantes natives non détaillées par cette source — résidu calculé pour cohérence avec total_cp.",
  );
  capitauxPropres.subtotal = authoritativeSubtotal(mapped.total_cp, capitauxPropres.subtotal);

  // ─── Provisions ──────────────────────────────────────────────────────
  const provisions = section(
    "Provisions pour risques et charges",
    "dette",
    [
      line(
        "Total provisions",
        mapped.total_prov,
        "DP",
        "Risques anticipés (litiges, garanties, restructuration...)."
      ),
    ]
  );
  provisions.subtotal = authoritativeSubtotal(mapped.total_prov, provisions.subtotal);

  // ─── Dettes ──────────────────────────────────────────────────────────
  const dettes = section(
    "Dettes",
    "dette",
    [
      line(
        "Emprunts (banques + obligataires)",
        mapped.emprunts,
        "DT → DV",
        "Dettes financières long et court terme auprès d'établissements de crédit."
      ),
      line(
        "Avances reçues sur commandes",
        mapped.avances_recues_passif,
        "DW"
      ),
      line(
        "Fournisseurs",
        mapped.fournisseurs,
        "DX"
      ),
      line(
        "Dettes fiscales et sociales",
        mapped.dettes_fisc_soc,
        "DY",
        "TVA collectée, IS dû, charges sociales à payer, salaires à payer..."
      ),
      line(
        "Comptes courants associés",
        mapped.cca_passif,
        "EA"
      ),
      line(
        "Autres dettes",
        mapped.autres_dettes,
        "DZ"
      ),
    ]
  );

  // Autorité 2033-SD : total_dettes prime sur la somme des lignes dettes.
  appendAggregateResidual(
    dettes,
    mapped.total_dettes,
    "Autres dettes (agrégé)",
    "DT → DZ",
  );
  dettes.subtotal = authoritativeSubtotal(mapped.total_dettes, dettes.subtotal);

  const pca = mapped.pca;
  // Autorité 2033-SD : total_passif prime sur la somme des sous-totaux.
  const totalPassif = authoritativeSubtotal(
    mapped.total_passif,
    sumNullable([capitauxPropres.subtotal, provisions.subtotal, dettes.subtotal, pca])
  );

  return {
    fiscalYear,
    actif: {
      immobilise,
      circulant,
      cca,
      total: totalActif,
    },
    passif: {
      capitauxPropres,
      provisions,
      dettes,
      pca,
      total: totalPassif,
    },
  };
}
