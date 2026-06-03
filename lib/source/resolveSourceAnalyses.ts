// File: lib/source/resolveSourceAnalyses.ts
// Role: helper pur qui filtre une liste d'analyses pour ne garder que celles
// correspondant à la source comptable active. Utilisé par SyntheseView,
// AnalysisDetailView et FinancialStatementsView pour résoudre la liasse
// courante après que l'utilisateur a posé son toggle binaire.
//
// Distinct du hook `useActiveDataSource` (qui gère le state Firestore) :
// cette fonction prend la source en paramètre et n'a aucun effet de bord.
// Elle est testable unitairement et partagée pour rester cohérente entre
// les vues.

import type { AccountingSource } from "@/types/dataSources";
import type { AnalysisRecord } from "@/types/analysis";

/**
 * Vrai si l'analyse appartient à la source « Documents » (= "fec" côté code).
 * Couvre :
 *  - les imports FEC natifs (provider="fec"),
 *  - les uploads statiques PDF/Excel (provider="upload"),
 *  - les analyses SANS `sourceMetadata` (provider=null) : anciennes analyses
 *    ou saisie manuelle. Une analyse Pennylane/MyUnisoft/Odoo a TOUJOURS un
 *    provider posé par le connecteur — donc provider=null ⇒ upload/manuel,
 *    qui relève de Documents. (Rattachement prudent : ne capte jamais une
 *    source dynamique.)
 */
export function isDocumentsAnalysis(a: AnalysisRecord): boolean {
  const provider = a.sourceMetadata?.provider ?? null;
  return provider === "fec" || provider === "upload" || provider === null;
}

/**
 * Choisit le dossier à associer à la source « Documents » (= "fec") lors de sa
 * (ré)activation, pour NE PAS reproduire le bug de synthèse vide (un
 * `activeFecFolderName` pointant sur un dossier sans analyse). Priorité :
 *   1. `preferredFolder` s'il contient au moins une analyse Documents
 *      (typiquement : le dossier regardé par l'utilisateur, ou la sous-sélection
 *      FEC déjà active) ;
 *   2. sinon, le dossier de l'analyse Documents la plus récente ;
 *   3. sinon `null` (aucune analyse Documents → pas de sous-sélection, le filtre
 *      retombe sur « toutes les analyses Documents »).
 *
 * Garantit que le dossier retourné contient toujours des analyses (ou est null).
 * Helper PARTAGÉ entre la page Documents et le sélecteur de source du header.
 */
export function resolveDocumentsFolderToActivate(
  analyses: AnalysisRecord[],
  preferredFolder?: string | null
): string | null {
  const docs = analyses.filter(isDocumentsAnalysis);
  if (!docs.length) return null;
  const preferred = preferredFolder?.trim();
  if (preferred) {
    const hasPreferred = docs.some(
      (a) => (a.folderName ?? "").trim().toLowerCase() === preferred.toLowerCase()
    );
    if (hasPreferred) return preferred;
  }
  const mostRecent = [...docs].sort((a, b) =>
    (b.createdAt ?? "").localeCompare(a.createdAt ?? "")
  )[0]!;
  return mostRecent.folderName;
}

/**
 * Garde uniquement les analyses dont le `sourceMetadata.provider` correspond
 * à la source active. Pour FEC ("Documents"), prend en compte la sous-sélection
 * de folder si fournie (organisation par dossiers).
 *
 * Garde-fou anti-synthèse-vide (FEC) : si `fecFolderName` est fourni mais qu'il
 * ne matche AUCUNE analyse Documents alors que des analyses Documents existent
 * (cas d'un `activeFecFolderName` périmé : dossier renommé/supprimé, ou défaut
 * arbitraire posé à la réactivation depuis /documents), on se rabat sur
 * l'ENSEMBLE des analyses Documents plutôt que de renvoyer vide. Un filtre par
 * dossier qui ne matche rien ne doit jamais masquer des Documents existants.
 * Le comportement normal (respect du dossier) est conservé dès qu'au moins une
 * analyse matche le dossier demandé.
 *
 * Retourne un nouveau tableau (jamais le même que l'entrée). Ne trie pas —
 * l'appelant fait son propre tri (par fiscalYear, createdAt, etc.).
 */
export function filterAnalysesBySource(
  analyses: AnalysisRecord[],
  source: AccountingSource | null,
  fecFolderName: string | null = null
): AnalysisRecord[] {
  if (!source) return [];
  if (source === "fec") {
    const documents = analyses.filter(isDocumentsAnalysis);
    if (!fecFolderName) return documents;
    const inFolder = documents.filter(
      (a) => (a.folderName ?? "").trim().toLowerCase() === fecFolderName.toLowerCase()
    );
    // Garde-fou : dossier demandé introuvable mais des Documents existent →
    // on montre tout plutôt que rien.
    if (inFolder.length === 0 && documents.length > 0) return documents;
    return inFolder;
  }
  return analyses.filter((a) => (a.sourceMetadata?.provider ?? null) === source);
}

/**
 * Filtre STRICT des analyses d'un dossier pour la page Documents.
 *
 * Chaque onglet n'affiche QUE ses propres analyses (match exact sur
 * `folderName`, insensible à la casse). Le scope `companyId` est déjà appliqué
 * en amont par `listUserAnalyses` → ce filtre ne fait que le cloisonnement par
 * dossier (Fix C : plus de « Dossier principal qui montre tout »).
 *
 * Fonction pure (ne trie pas — l'appelant trie). Retourne un nouveau tableau.
 */
export function filterAnalysesByFolder(
  analyses: AnalysisRecord[],
  folderName: string
): AnalysisRecord[] {
  const target = folderName.trim().toLowerCase();
  return analyses.filter((a) => (a.folderName ?? "").trim().toLowerCase() === target);
}

/**
 * Choisit le dossier à afficher PAR DÉFAUT dans Documents pour ne pas tomber sur
 * un onglet vide alors que des analyses existent (sans réintroduire le « tout
 * afficher » : on sélectionne un seul dossier qui contient des données).
 * Priorité :
 *   1. `preferred` s'il contient au moins une analyse du périmètre ;
 *   2. sinon le dossier de l'analyse la plus récente ;
 *   3. sinon `null` (aucune analyse → l'appelant retombe sur le dossier par défaut).
 */
export function resolveDocumentsDefaultFolder(
  analyses: AnalysisRecord[],
  preferred?: string | null
): string | null {
  if (!analyses.length) return null;
  const pref = preferred?.trim();
  if (pref) {
    const hasPref = analyses.some(
      (a) => (a.folderName ?? "").trim().toLowerCase() === pref.toLowerCase()
    );
    if (hasPref) return pref;
  }
  const mostRecent = [...analyses].sort((a, b) =>
    (b.createdAt ?? "").localeCompare(a.createdAt ?? "")
  )[0]!;
  return mostRecent.folderName?.trim() || null;
}

/**
 * Résout l'analyse "courante" pour une source active : la plus récente par
 * createdAt (desc) parmi celles qui matchent. Retourne null si aucune ne
 * matche (état "rien à afficher" → l'utilisateur doit changer de source).
 */
export function resolveCurrentAnalysisForSource(
  analyses: AnalysisRecord[],
  source: AccountingSource | null,
  fecFolderName: string | null = null
): AnalysisRecord | null {
  const matching = filterAnalysesBySource(analyses, source, fecFolderName);
  if (!matching.length) return null;
  return [...matching].sort((a, b) =>
    (b.createdAt ?? "").localeCompare(a.createdAt ?? "")
  )[0]!;
}
