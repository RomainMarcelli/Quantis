// File: lib/financials/findReferenceAnalysis.ts
// Role: utilitaires pour trouver l'analyse de référence (N-1) à utiliser
// comme base de comparaison sur les états financiers.
//
// Le bilan a besoin d'une PHOTO d'ouverture (= dernier état connu N-1) — on
// la prend depuis l'analyse précédente du même dossier/source si elle existe.
// Le CDR a besoin d'un AGRÉGAT N-1 (= flux de l'exercice précédent) — on
// utilise la même analyse N-1 + une fenêtre temporelle décalée d'un an.
//
// Ces helpers sont purs et testables — ils ne consomment que la liste
// d'analyses déjà filtrée par source/dossier.

import type { AnalysisRecord } from "@/types/analysis";
import { resolveAnalysisYear } from "@/lib/synthese/synthesePeriod";

/**
 * Trouve l'analyse de l'exercice N-1 par rapport à `currentYear`.
 * Retourne null s'il n'y en a pas (cas "premier exercice" → pas de
 * comparaison possible).
 */
export function findPriorYearAnalysis(
  analyses: ReadonlyArray<AnalysisRecord>,
  currentYear: number | null | undefined
): AnalysisRecord | null {
  if (!currentYear || !Number.isFinite(currentYear)) return null;
  const target = currentYear - 1;
  for (const a of analyses) {
    if (resolveAnalysisYear(a) === target) return a;
  }
  return null;
}

/**
 * Décale une fenêtre `[periodStart, periodEnd]` d'exactement un an en arrière
 * pour aller chercher le même intervalle sur l'exercice précédent. Utilisé
 * par le CDR cascade SIG pour calculer la colonne N-1 sur le MÊME mois /
 * trimestre / fenêtre que l'utilisateur a sélectionnée à l'écran (sinon la
 * comparaison "Janvier 2026 vs Année 2025 entière" serait absurde).
 */
export function shiftPeriodByOneYear(periodStart: string, periodEnd: string): {
  periodStart: string;
  periodEnd: string;
} {
  return {
    periodStart: shiftIsoDateOneYearBack(periodStart),
    periodEnd: shiftIsoDateOneYearBack(periodEnd),
  };
}

function shiftIsoDateOneYearBack(iso: string): string {
  // On manipule les composants "YYYY-MM-DD" sans passer par Date (évite les
  // décalages de fuseau qui changeraient le jour pour 23:00Z).
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return iso;
  const year = Number(match[1]) - 1;
  return `${String(year).padStart(4, "0")}-${match[2]}-${match[3]}`;
}
