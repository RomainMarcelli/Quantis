// File: lib/onboarding/sirenLookup.ts
// Lookup SIREN via l'API publique recherche-entreprises.api.gouv.fr (sans clé).
// Auto-remplissage du formulaire "Ajouter une entreprise" : dénomination,
// code NAF, tranche d'effectif → bucket sizeCategory.
import type { CompanySizeCategory } from "@/services/companies/types";

export type SirenLookupResult = {
  name: string | null;
  nafCode: string | null;
  sizeCategory: CompanySizeCategory | null;
};

/** 9 chiffres exactement. */
export function isValidSiren(value: string): boolean {
  return /^\d{9}$/.test(value.trim());
}

// Codes INSEE `tranche_effectif_salarie` → bucket sizeCategory.
// (https://www.insee.fr/fr/information/2406147)
const TRANCHE_TO_CATEGORY: Record<string, CompanySizeCategory> = {
  "00": "<10", "01": "<10", "02": "<10", "03": "<10",
  "11": "10-49", "12": "10-49",
  "21": "50-249", "22": "50-249", "31": "50-249",
  "32": "250+", "41": "250+", "42": "250+", "51": "250+", "52": "250+", "53": "250+",
};

type ApiCompany = {
  nom_raison_sociale?: string | null;
  nom_complet?: string | null;
  activite_principale?: string | null;
  tranche_effectif_salarie?: string | null;
  siege?: { activite_principale?: string | null } | null;
};

/**
 * Interroge l'API gouv pour un SIREN (9 chiffres). Retourne null si invalide,
 * introuvable, ou en cas d'erreur réseau (le caller garde la saisie manuelle).
 */
export async function lookupSiren(siren: string): Promise<SirenLookupResult | null> {
  const clean = siren.trim();
  if (!isValidSiren(clean)) return null;
  try {
    const res = await fetch(
      `https://recherche-entreprises.api.gouv.fr/search?q=${clean}&page=1&per_page=1`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: ApiCompany[] };
    const c = data.results?.[0];
    if (!c) return null;
    const tranche = c.tranche_effectif_salarie ?? "";
    return {
      name: c.nom_raison_sociale || c.nom_complet || null,
      nafCode: c.siege?.activite_principale || c.activite_principale || null,
      sizeCategory: TRANCHE_TO_CATEGORY[tranche] ?? null,
    };
  } catch {
    return null;
  }
}
