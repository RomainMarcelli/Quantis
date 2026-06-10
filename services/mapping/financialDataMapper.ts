import {
  findBestKeywordMatch,
  type KeywordEntry,
} from "@/services/parsers/labelMatcher";
import type { FinancialFacts, MappedFinancialData, RawAnalysisData } from "@/types/analysis";

const MAPPED_VARIABLE_KEYS: Array<keyof MappedFinancialData> = [
  "immob_incorp",
  "immob_corp",
  "immob_fin",
  "total_actif_immo",
  "total_actif_immo_brut",
  "total_actif_immo_net",
  "stocks_mp",
  "stocks_march",
  "total_stocks",
  "avances_vers_actif",
  "clients",
  "autres_creances",
  "creances",
  "vmp",
  "dispo",
  "cca",
  "total_actif_circ",
  "total_actif",
  "capital",
  "ecarts_reeval",
  "reserve_legale",
  "reserves_reglem",
  "autres_reserves",
  "ran",
  "res_net",
  "subv_invest",
  "prov_reglem",
  "total_cp",
  "total_prov",
  "emprunts",
  "avances_recues_passif",
  "fournisseurs",
  "dettes_fisc_soc",
  "cca_passif",
  "autres_dettes",
  "pca",
  "total_dettes",
  "total_passif",
  "ventes_march",
  "prod_biens",
  "prod_serv",
  "prod_vendue",
  "prod_stockee",
  "prod_immo",
  "subv_expl",
  "autres_prod_expl",
  "total_prod_expl",
  "achats_march",
  "var_stock_march",
  "achats_mp",
  "var_stock_mp",
  "ace",
  "impots_taxes",
  "salaires",
  "charges_soc",
  "dap",
  "dprov",
  "autres_charges_expl",
  "total_charges_expl",
  "ebit",
  "prod_fin",
  "charges_fin",
  "prod_excep",
  "charges_excep",
  "is_impot",
  "resultat_exercice",
  "ca_n_minus_1",
  "n",
  "delta_bfr"
];

const LINE_CODE_TO_VARIABLES: Record<string, Array<keyof MappedFinancialData>> = {
  "010": ["immob_incorp"],
  "014": ["immob_incorp"],
  "028": ["immob_corp"],
  "040": ["immob_fin"],
  "044": ["total_actif_immo"],
  "050": ["stocks_mp"],
  "060": ["stocks_march"],
  "064": ["avances_vers_actif"],
  "068": ["clients"],
  "072": ["autres_creances"],
  "080": ["vmp"],
  "084": ["dispo"],
  "092": ["cca"],
  "096": ["total_actif_circ"],
  "110": ["total_actif"],
  "120": ["capital"],
  "124": ["ecarts_reeval"],
  "126": ["reserve_legale"],
  "130": ["reserves_reglem"],
  "132": ["autres_reserves"],
  "134": ["ran"],
  "136": ["res_net"],
  "137": ["subv_invest"],
  "140": ["prov_reglem"],
  "142": ["total_cp"],
  "154": ["total_prov"],
  "156": ["emprunts"],
  "164": ["avances_recues_passif"],
  "166": ["fournisseurs"],
  "172": ["dettes_fisc_soc"],
  "173": ["cca_passif"],
  "174": ["pca"],
  "175": ["autres_dettes"],
  "176": ["total_dettes"],
  "180": ["total_passif"],
  "209": ["ventes_march"],
  "215": ["prod_biens"],
  "217": ["prod_serv"],
  "222": ["prod_stockee"],
  "224": ["prod_immo"],
  "226": ["subv_expl"],
  "230": ["autres_prod_expl"],
  "232": ["total_prod_expl"],
  "234": ["achats_march"],
  "236": ["var_stock_march"],
  "238": ["achats_mp"],
  "240": ["var_stock_mp"],
  "242": ["ace"],
  "244": ["impots_taxes"],
  "250": ["salaires"],
  "252": ["charges_soc"],
  "254": ["dap"],
  "256": ["dprov"],
  "262": ["autres_charges_expl"],
  "264": ["total_charges_expl"],
  "270": ["ebit"],
  "280": ["prod_fin"],
  "290": ["prod_excep"],
  "294": ["charges_fin"],
  "300": ["charges_excep"],
  "306": ["is_impot"],
  "310": ["resultat_exercice"]
};

// Mapping libellé → champ `MappedFinancialData`. Refonte 2026-06-09 (couche 3
// du fix EXCEL) :
//  - `total_general` SUPPRIMÉ comme keyword bare : ambigu actif/passif, source
//    de collision (cf. AUDIT §2.5). On exige désormais "actif"/"passif"
//    explicite. Sur une vraie liasse fiscale, "TOTAL GÉNÉRAL" est presque
//    toujours accompagné d'un libellé d'ancrage ("ACTIF" / "PASSIF") sur la
//    même ligne ou la ligne au-dessus — le parser amont devrait les fusionner ;
//    en attendant, l'absence de contexte rend le champ NULL plutôt que faux.
//  - Postes "Valeur ajoutée", "Excédent brut", "EBE" : pas de champ dédié dans
//    MappedFinancialData (recalculés dans kpiEngine). Pas mappés ici.
//  - "Achats consommés" : compté comme `achats_march` (la simplification la
//    plus courante en présentation de gestion). Évite la perte du poste.
//  - "Charges d'exploitation" : reconnu pour total_charges_expl.
//  - Matching STRICT (frontières de mots + longest-keyword-wins) via
//    findBestKeywordMatch (cf. labelMatcher.ts). "Capitaux propres" ne peut
//    plus matcher "ca", "Charges de personnel" ne peut plus écraser un poste
//    plus spécifique.
const LABEL_KEYWORD_MAP: ReadonlyArray<KeywordEntry<keyof MappedFinancialData>> = [
  {
    key: "total_prod_expl",
    keywords: [
      "total des produits d'exploitation",
      "produits d'exploitation",
      "chiffre d'affaires",
      "chiffre d affaires",
      "total_prod_expl",
    ],
    exclude: ["capitaux", "passif"],
  },
  {
    key: "achats_march",
    keywords: [
      "achat de marchandises",
      "achats de marchandises",
      "achats consommes",
      "achats consommés",
      "achats_march",
    ],
  },
  { key: "achats_mp", keywords: ["achats de matieres premieres", "achats mp", "achats_mp"] },
  { key: "ace", keywords: ["autres charges externes", "ace"] },
  { key: "impots_taxes", keywords: ["impots et taxes", "impots, taxes", "impots_taxes"] },
  {
    key: "salaires",
    keywords: [
      "charges de personnel",
      "remunerations du personnel",
      "remunerations",
      "salaires et traitements",
      "salaires",
    ],
    exclude: ["capitaux"],
  },
  { key: "charges_soc", keywords: ["charges sociales", "charges_soc"] },
  // FIX_TFT_MAPPING — dap / dprov : DEUX champs distincts du PCG (compte 681
  // amortissements vs 687 provisions). Avant le fix, "Dotations aux provisions"
  // ne matchait RIEN → dprov restait null → le TFT affichait les dotations
  // sous-estimées (amortissements seuls). On ajoute dprov explicitement et on
  // renforce les mots-clés négatifs sur dap pour éviter qu'il "vole" un libellé
  // provision (le matcher prend le mot-clé le plus long, donc "dotations aux
  // provisions" gagne déterministiquement sur "dotations aux amortissements"
  // si le libellé est "Dotations aux provisions").
  {
    key: "dap",
    keywords: [
      "dotations aux amortissements",
      "dotations amortissements",
      "dap",
    ],
    exclude: ["provisions"],
  },
  {
    key: "dprov",
    keywords: [
      "dotations aux provisions",
      "dotations provisions",
      "dotations aux depreciations",
      "dprov",
    ],
    exclude: ["amortissements"],
  },
  {
    key: "ebit",
    keywords: ["resultat d'exploitation", "resultat d exploitation", "ebit"],
    exclude: ["financier", "exceptionnel"],
  },
  {
    key: "resultat_exercice",
    keywords: ["benefices ou pertes", "resultat de l'exercice", "resultat_exercice"],
  },
  {
    key: "res_net",
    keywords: ["resultat net", "resultat de l'exercice", "res_net"],
    exclude: ["exploitation", "financier", "exceptionnel"],
  },
  {
    key: "total_actif",
    keywords: ["total actif", "total general actif", "total_actif"],
    exclude: ["circulant", "immobilise"],
  },
  { key: "total_actif_immo", keywords: ["actif immobilise", "total i"] },
  { key: "total_actif_circ", keywords: ["actif circulant", "total ii"] },
  { key: "total_stocks", keywords: ["total stocks", "stocks", "total_stocks"] },
  // FIX_TFT_MAPPING — collision "Créances clients" vs "Autres créances".
  // Avant le fix, le matcher longest-keyword choisissait `creances` (8 chars)
  // sur `clients` (7 chars) pour le libellé "Créances clients". On ajoute le
  // keyword explicite "creances clients" (16 chars) à l'entrée `clients` pour
  // qu'elle gagne déterministiquement.
  {
    key: "clients",
    keywords: ["clients et comptes rattaches", "creances clients", "clients"],
  },
  // `creances` reste pour "Autres créances", "Créances" seul. Pas de collision
  // possible : "autres creances" (15 chars) vs "creances clients" (16 chars).
  { key: "creances", keywords: ["autres creances", "creances"] },
  {
    key: "dispo",
    keywords: ["disponibilites", "tresorerie", "dispo"],
    exclude: ["nette"],
  },
  { key: "fournisseurs", keywords: ["dettes fournisseurs", "fournisseurs"] },
  { key: "dettes_fisc_soc", keywords: ["dettes fiscales et sociales", "dettes_fisc_soc"] },
  {
    key: "emprunts",
    keywords: [
      "emprunts et dettes assimilees",
      "emprunts et dettes financieres",
      "emprunts",
      "dettes assimilees",
    ],
  },
  // FIX_QUALITY_PASSIF_FALSE_POSITIVE — agrégats 2033-SD du passif non mappés
  // avant ce fix. Conséquence : le contrôle qualité "passif-breakdown" lisait
  // total_dettes / total_prov dérivés (sumAvailable des sous-postes), qui
  // ratait "Autres dettes", "PCA" etc. → faux positif de 300k+ sur fichier
  // pourtant équilibré. On capte désormais ces totaux directement depuis le
  // libellé pour qu'ils soient autoritatifs (cf. FIX_BILAN_MAPPING.md §2 —
  // même principe d'autorité 2033-SD).
  {
    key: "total_dettes",
    keywords: ["total des dettes", "total dettes", "total_dettes"],
    // Anti-collision : "circulant" et "fournisseurs" pour ne pas confondre
    // avec des sous-totaux mal libellés.
    exclude: ["circulant", "fournisseurs"],
  },
  {
    key: "total_prov",
    keywords: [
      "total des provisions",
      "provisions pour risques et charges",
      "provisions risques charges",
      "total provisions",
      "total_prov",
    ],
    // exclude `reglementees` pour ne pas voler le poste `prov_reglem`.
    exclude: ["reglementees"],
  },
  {
    key: "autres_dettes",
    keywords: ["autres dettes", "autres_dettes"],
    // exclude `fiscales` / `sociales` pour ne pas voler `dettes_fisc_soc`.
    exclude: ["fiscales", "sociales", "fournisseurs"],
  },
  {
    key: "pca",
    keywords: [
      "produits constates d'avance",
      "produits constates d avance",
      "pca",
    ],
  },
  // FIX_TFT_MAPPING — `capital` était absent → "Capital social" / "Capital"
  // ne matchait rien → Δcapital toujours "—" dans le TFT. On exclut "capitaux"
  // et "propres" pour ne pas voler le libellé "Capitaux propres" (qui doit
  // rester sur total_cp).
  {
    key: "capital",
    keywords: ["capital social", "capital"],
    exclude: ["capitaux", "propres"],
  },
  { key: "total_cp", keywords: ["total des capitaux propres", "capitaux propres", "total_cp"] },
  {
    key: "total_passif",
    keywords: ["total passif", "total general passif", "total_passif"],
    exclude: ["dettes", "circulant"],
  },
  { key: "total_charges_expl", keywords: ["total des charges d'exploitation", "charges d'exploitation", "charges d exploitation", "total_charges_expl"] },
];

export function createEmptyRawAnalysisData(): RawAnalysisData {
  return {
    byVariableCode: {},
    byLineCode: {},
    byLabel: {}
  };
}

export function mergeRawAnalysisData(items: RawAnalysisData[]): RawAnalysisData {
  const merged = createEmptyRawAnalysisData();

  items.forEach((item) => {
    mergeNumericMaps(merged.byVariableCode, item.byVariableCode);
    mergeNumericMaps(merged.byLineCode, item.byLineCode);
    mergeNumericMaps(merged.byLabel, item.byLabel);
  });

  return merged;
}

export function createEmptyMappedFinancialData(): MappedFinancialData {
  const empty = {} as MappedFinancialData;
  MAPPED_VARIABLE_KEYS.forEach((key) => {
    empty[key] = null;
  });
  return empty;
}

export function mapRawDataToMappedFinancialData(rawData: RawAnalysisData): MappedFinancialData {
  const mapped = createEmptyMappedFinancialData();
  const filledByVariable = new Set<keyof MappedFinancialData>();

  Object.entries(rawData.byVariableCode).forEach(([variable, value]) => {
    if (isMappedKey(variable)) {
      mapped[variable] = value;
      filledByVariable.add(variable);
    }
  });

  Object.entries(rawData.byLineCode).forEach(([lineCode, value]) => {
    const targets = LINE_CODE_TO_VARIABLES[lineCode];
    if (!targets) {
      return;
    }
    targets.forEach((target) => {
      if (filledByVariable.has(target)) {
        return;
      }
      mapped[target] = mapped[target] === null ? value : (mapped[target] as number) + value;
    });
  });

  // Matching libellé → variable STRICT (frontières de mots + longest keyword
  // wins via findBestKeywordMatch). C'est ce qui empêche "Capitaux propres" de
  // se faire ranger dans total_prod_expl via le mot-clé "ca" historique (cf.
  // AUDIT §2.2).
  Object.entries(rawData.byLabel).forEach(([label, value]) => {
    const match = findBestKeywordMatch(label, LABEL_KEYWORD_MAP);
    if (!match) return;
    if (mapped[match.key] !== null) return; // 1re occurrence pertinente gagne
    mapped[match.key] = value;
  });

  mapped.total_stocks = fallback(mapped.total_stocks, sumAvailable(mapped.stocks_mp, mapped.stocks_march));
  mapped.creances = fallback(mapped.creances, sumAvailable(mapped.clients, mapped.autres_creances));
  mapped.prod_vendue = fallback(mapped.prod_vendue, sumAvailable(mapped.prod_biens, mapped.prod_serv));
  mapped.total_dettes = fallback(
    mapped.total_dettes,
    sumAvailable(
      mapped.emprunts,
      mapped.avances_recues_passif,
      mapped.fournisseurs,
      mapped.dettes_fisc_soc,
      mapped.cca_passif,
      mapped.autres_dettes,
      mapped.pca
    )
  );
  mapped.total_prod_expl = fallback(
    mapped.total_prod_expl,
    sumAvailable(
      mapped.ventes_march,
      mapped.prod_vendue,
      mapped.prod_stockee,
      mapped.prod_immo,
      mapped.subv_expl,
      mapped.autres_prod_expl
    )
  );
  mapped.total_charges_expl = fallback(
    mapped.total_charges_expl,
    sumAvailable(
      mapped.achats_march,
      mapped.var_stock_march,
      mapped.achats_mp,
      mapped.var_stock_mp,
      mapped.ace,
      mapped.impots_taxes,
      mapped.salaires,
      mapped.charges_soc,
      mapped.dap,
      mapped.dprov,
      mapped.autres_charges_expl
    )
  );
  mapped.res_net = fallback(mapped.res_net, mapped.resultat_exercice);
  mapped.resultat_exercice = fallback(mapped.resultat_exercice, mapped.res_net);
  mapped.total_actif_immo_net = fallback(mapped.total_actif_immo_net, mapped.total_actif_immo);
  mapped.total_actif_immo = fallback(mapped.total_actif_immo, mapped.total_actif_immo_net);
  mapped.total_actif_immo_brut = fallback(mapped.total_actif_immo_brut, mapped.total_actif_immo);
  mapped.n = fallback(mapped.n, 1);

  return mapped;
}

export function applyLegacyFinancialFactsToMappedData(
  mappedData: MappedFinancialData,
  legacyFacts: FinancialFacts
): MappedFinancialData {
  const next = { ...mappedData };

  next.total_prod_expl = fallback(next.total_prod_expl, legacyFacts.revenue);
  next.total_charges_expl = fallback(next.total_charges_expl, legacyFacts.expenses);
  next.salaires = fallback(next.salaires, legacyFacts.payroll);
  next.dispo = fallback(next.dispo, legacyFacts.treasury);
  next.creances = fallback(next.creances, legacyFacts.receivables);
  next.fournisseurs = fallback(next.fournisseurs, legacyFacts.payables);
  next.total_stocks = fallback(next.total_stocks, legacyFacts.inventory);

  return next;
}

export function mapMappedDataToFinancialFacts(mappedData: MappedFinancialData): FinancialFacts {
  return {
    revenue: mappedData.total_prod_expl,
    expenses: mappedData.total_charges_expl,
    payroll: sum(mappedData.salaires, mappedData.charges_soc),
    treasury: mappedData.dispo,
    receivables: mappedData.creances,
    payables: sum(mappedData.fournisseurs, mappedData.dettes_fisc_soc),
    inventory: mappedData.total_stocks
  };
}

function isMappedKey(value: string): value is keyof MappedFinancialData {
  return MAPPED_VARIABLE_KEYS.includes(value as keyof MappedFinancialData);
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function mergeNumericMaps(target: Record<string, number>, source: Record<string, number>) {
  Object.entries(source).forEach(([key, value]) => {
    target[key] = (target[key] ?? 0) + value;
  });
}

function fallback(current: number | null, candidate: number | null): number | null {
  return current !== null ? current : candidate;
}

function sum(...values: Array<number | null>): number | null {
  if (values.some((value) => value === null)) {
    return null;
  }
  const strictValues = values as number[];
  return strictValues.reduce((acc, value) => acc + value, 0);
}

function sumAvailable(...values: Array<number | null>): number | null {
  const presentValues = values.filter((value): value is number => value !== null);
  if (presentValues.length === 0) {
    return null;
  }
  return presentValues.reduce((acc, value) => acc + value, 0);
}
