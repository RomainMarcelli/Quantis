// File: lib/source/sourceSelection.ts
// Role: helpers PURS (sans React, sans Firestore) pour le sélecteur de source du
// header (ActiveSourceBadge). Détermine, à partir de la liste d'analyses :
//   - quelles sources comptables ont des données activables ;
//   - l'état de chaque entrée du menu (active / données dispo / vide) ;
//   - le `fecFolderName` à passer à `setActiveAccountingSource` pour la source
//     Documents (réutilise `resolveDocumentsFolderToActivate` → anti-bug
//     synthèse vide).
//
// La logique de filtrage reste portée par `filterAnalysesBySource` /
// `isDocumentsAnalysis` (source de vérité unique) — on ne la duplique pas.

import { ACCOUNTING_SOURCES, type AccountingSource } from "@/types/dataSources";
import type { AnalysisRecord } from "@/types/analysis";
import {
  isDocumentsAnalysis,
  resolveDocumentsFolderToActivate,
} from "@/lib/source/resolveSourceAnalyses";

/** Libellé d'affichage d'une source comptable. */
export const ACCOUNTING_SOURCE_LABELS: Record<AccountingSource, string> = {
  pennylane: "Pennylane",
  myunisoft: "MyUnisoft",
  odoo: "Odoo",
  fec: "Documents",
};

/**
 * Vrai si la source possède au moins une analyse exploitable.
 *   - "fec" (Documents) : toute analyse Documents (provider fec/upload/null) ;
 *   - autres : une analyse dont le provider correspond exactement.
 * Une source sans données n'est pas activable directement depuis le header
 * (activer mènerait à « aucune synthèse ») → on renvoie l'utilisateur vers
 * /documents pour la connecter/synchroniser.
 */
export function accountingSourceHasData(
  analyses: AnalysisRecord[],
  source: AccountingSource
): boolean {
  if (source === "fec") return analyses.some(isDocumentsAnalysis);
  return analyses.some((a) => (a.sourceMetadata?.provider ?? null) === source);
}

export type AccountingSourceMenuItem = {
  source: AccountingSource;
  label: string;
  /** Source active actuellement (cochée / surbrillance). */
  isActive: boolean;
  /** A des analyses → activable en un clic depuis le header. */
  hasData: boolean;
};

/**
 * Construit les entrées du menu de sélection (ordre = `ACCOUNTING_SOURCES`).
 * N'altère jamais l'état : pur dérivé de (analyses, source active).
 */
export function buildAccountingSourceMenu(
  analyses: AnalysisRecord[],
  activeSource: AccountingSource | null
): AccountingSourceMenuItem[] {
  return ACCOUNTING_SOURCES.map((source) => ({
    source,
    label: ACCOUNTING_SOURCE_LABELS[source],
    isActive: activeSource === source,
    hasData: accountingSourceHasData(analyses, source),
  }));
}

/**
 * `fecFolderName` à transmettre à `setActiveAccountingSource(source, …)`.
 *   - source ≠ "fec" → `null` (le champ folder n'a de sens que pour Documents) ;
 *   - source = "fec" → `resolveDocumentsFolderToActivate` (dossier non vide,
 *     anti-bug synthèse vide), en privilégiant le dossier FEC déjà actif.
 */
export function resolveFolderForActivation(
  source: AccountingSource,
  analyses: AnalysisRecord[],
  preferredFolder?: string | null
): string | null {
  if (source !== "fec") return null;
  return resolveDocumentsFolderToActivate(analyses, preferredFolder);
}
