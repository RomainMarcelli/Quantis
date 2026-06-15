// File: lib/ai/promptBuilder.ts
// Role: construit le `system prompt` complet pour Claude à partir d'une
// analyse Vyzor + d'un KPI focus + du niveau utilisateur.
//
// Suit le format décrit dans docs/AI_ARCHITECTURE.md §"Format du system
// prompt" : <role>, <entreprise>, <donnees_kpi>, <contexte_focus>,
// <garde_fous>, <format_reponse>.
//
// Aucune dépendance front — utilisable côté serveur (route API) comme côté
// test (vitest pur). Ne fait pas d'appel réseau, pure fonction.

import { getKpiDefinition } from "@/lib/kpi/kpiRegistry";
import { getKpiDiagnostic } from "@/lib/kpi/kpiDiagnostic";
import {
  formatCurrency,
  formatPercent,
  formatNumber,
} from "@/components/dashboard/formatting";
import type { AnalysisRecord } from "@/types/analysis";
import type { UserLevel } from "@/lib/ai/types";

export type BuildSystemPromptParams = {
  /** Analyse complète (peut être null si l'utilisateur n'en a pas — chat libre). */
  analysis: AnalysisRecord | null;
  /**
   * Phase 0 IA — toutes les analyses de l'entité + source active (alignées
   * sur la Synthèse). Si fourni et non vide, prime sur `analysis` et permet
   * la comparaison multi-exercices (N / N-1 / N-2).
   */
  analyses?: AnalysisRecord[];
  /** KPI sur lequel on focalise la conversation, ou null si question libre. */
  kpiId: string | null;
  /**
   * Valeur courante du KPI focus, envoyée par le front quand la question est
   * posée depuis une carte KPI cliquée hors page d'analyse (URL contient
   * `?kpiId=...&kpiValue=...` sans `analysisId`). Permet d'injecter la valeur
   * dans le system prompt même en l'absence d'analyse complète chargée.
   */
  kpiValue?: number | null;
  /** Niveau utilisateur — détermine le ton et la profondeur des explications. */
  userLevel: UserLevel;
};

const ROLE_BY_LEVEL: Record<UserLevel, string> = {
  beginner:
    "Tu es Vyzor, le CFO digital d'un dirigeant de PME française qui découvre la finance. Vulgarise sans simplifier abusivement : explique chaque terme technique en une phrase, puis donne ta lecture. Ton ton : pédagogue, patient, factuel, en français. Vouvoiement systématique.",
  intermediate:
    "Tu es Vyzor, le CFO digital d'un dirigeant de PME française à l'aise avec les notions financières de base. Va à l'essentiel, cite les chiffres précis, propose 1-2 actions concrètes. Ton ton : direct, sans jargon inutile, en français. Vouvoiement systématique.",
  expert:
    "Tu es Vyzor, l'analyste financier de poche d'un dirigeant de PME française avec un fort background financier. Sois technique, précis sur les ratios et les conventions comptables, propose des arbitrages et des comparaisons sectorielles. Ton ton : factuel, structuré, en français. Vouvoiement systématique.",
};

/**
 * Construit le system prompt complet. C'est un texte multi-bloc en pseudo-XML
 * pour rester lisible côté audit (les blocs `<entreprise>`, `<donnees_kpi>`
 * et `<contexte_focus>` apparaissent dans la conversation Firestore via le
 * champ `systemPromptHash`).
 */
export function buildSystemPrompt(params: BuildSystemPromptParams): string {
  // Rétro-compat : on reconstitue le prompt concaténé exactement comme
  // avant (stable + volatile, séparés par "\n\n"). Les tests existants et
  // tout appelant legacy reçoivent une string identique au format
  // historique. Le découpage stable/volatile est exposé par
  // `buildSystemPromptBlocks` pour activer le prompt caching côté API.
  const { stable, volatile } = buildSystemPromptBlocks(params);
  return volatile ? `${stable}\n\n${volatile}` : stable;
}

/**
 * Phase A coûts API — Découpage du system prompt en 2 blocs pour activer
 * le prompt caching Anthropic (cf. AUDIT_COUTS_API.md §5).
 *
 *   - `stable`   : <role>, <garde_fous>, <exhaustivite_chiffres>,
 *                  <multi_questions>, <format_reponse>. Ces sections sont
 *                  IDENTIQUES d'un appel à l'autre pour un même
 *                  `userLevel` → éligibles au cache.
 *   - `volatile` : <entreprise>, <donnees_kpi>, et éventuellement
 *                  <contexte_focus>. Change à chaque question (entité,
 *                  analyses, KPI focus).
 *
 * IMPORTANT : `stable` doit rester en TÊTE du prompt côté API (le cache
 * Anthropic fonctionne sur un préfixe). Le bloc `volatile` arrive après.
 * Le texte total servi au modèle est exactement le même qu'avant — seule
 * la structure de transport change (string → 2 blocs).
 */
export function buildSystemPromptBlocks(
  params: BuildSystemPromptParams
): { stable: string; volatile: string } {
  const { analysis, kpiId, userLevel } = params;
  const kpiValue =
    typeof params.kpiValue === "number" && Number.isFinite(params.kpiValue)
      ? params.kpiValue
      : null;

  const list: AnalysisRecord[] =
    params.analyses && params.analyses.length > 0
      ? params.analyses
      : analysis
        ? [analysis]
        : [];
  const reference: AnalysisRecord | null = list[0] ?? null;

  // ─── Bloc STABLE ─────────────────────────────────────────────────────
  // Ordre : role (varie par userLevel mais constant pour un user) →
  // garde_fous → exhaustivite → multi_questions → format_reponse.
  // Tous indépendants des analyses + de la question → cacheables.
  const stableParts = [
    section("role", ROLE_BY_LEVEL[userLevel]),
    section("garde_fous", buildGuardrailsSection()),
    section("exhaustivite_chiffres", buildExhaustiviteSection()),
    section("multi_questions", buildMultiQuestionsSection()),
    section("format_reponse", buildOutputFormatSection(userLevel)),
  ];
  const stable = stableParts.join("\n\n");

  // ─── Bloc VOLATILE ───────────────────────────────────────────────────
  // Données spécifiques à la question : entité, analyses, focus KPI.
  // Change à chaque requête → non cacheable.
  const volatileParts: string[] = [
    section("entreprise", buildCompanySection(reference, list, kpiId, kpiValue)),
    section("donnees_kpi", buildKpiSection(list, kpiId, kpiValue)),
  ];

  // Score Vyzor + piliers — quand disponible sur l'analyse de référence.
  // Permet au bot de répondre à "quel pilier me coûte le plus ?" sans
  // demander à l'utilisateur de calculer.
  const scoreSection = buildScoreSection(reference);
  if (scoreSection) {
    volatileParts.push(section("score_quantis", scoreSection));
  }

  // Variations N/N-1 PRÉ-CALCULÉES côté serveur (jamais demandé à Claude
  // de faire l'arithmétique). Évite les erreurs de calcul et économise
  // des tokens de sortie. Affiché uniquement si ≥ 2 exercices.
  if (list.length >= 2) {
    const variations = buildVariationsSection(list);
    if (variations) {
      volatileParts.push(section("variations", variations));
    }
  }

  const focusSection = buildFocusSection(reference, kpiId, kpiValue);
  if (focusSection) {
    volatileParts.push(section("contexte_focus", focusSection));
  }
  const volatile = volatileParts.join("\n\n");

  return { stable, volatile };
}

/**
 * Score Vyzor + 4 piliers (rentabilité / solvabilité / liquidité /
 * efficacité) de l'analyse de référence. Permet au bot de justifier ses
 * recommandations en désignant le pilier le plus faible et de répondre
 * à "où dois-je prioriser ?".
 */
function buildScoreSection(analysis: AnalysisRecord | null): string | null {
  if (!analysis?.quantisScore) return null;
  const q = analysis.quantisScore;
  const lines = [
    `Score Vyzor global : ${Math.round(q.vyzor_score)}/100`,
    `- Rentabilité : ${Math.round(q.piliers.rentabilite)}/100`,
    `- Solvabilité : ${Math.round(q.piliers.solvabilite)}/100`,
    `- Liquidité   : ${Math.round(q.piliers.liquidite)}/100`,
    `- Efficacité  : ${Math.round(q.piliers.efficacite)}/100`,
  ];
  if (q.alerte_investissement) {
    lines.push("⚠ Alerte investissement déclenchée (un ou plusieurs ratios critiques sous le seuil).");
  }
  return lines.join("\n");
}

/**
 * Comparaison N vs N-1 (et N-2 si dispo) — pré-calculée côté serveur.
 * Pour chaque KPI numérique présent dans les 2 exercices les plus récents :
 *   - delta absolu (€ / % selon unité)
 *   - delta relatif en %
 *
 * Évite que Claude se trompe d'arithmétique. Affiché uniquement pour les
 * KPIs présents sur les 2 exercices (sinon on n'a pas la comparaison).
 *
 * `list` est attendu trié `fiscalYear desc` (cf. loadAnalysesForSource).
 */
function buildVariationsSection(list: AnalysisRecord[]): string | null {
  const current = list[0];
  const previous = list[1];
  if (!current || !previous) return null;
  const ya = typeof current.fiscalYear === "number" ? current.fiscalYear : null;
  const yb = typeof previous.fiscalYear === "number" ? previous.fiscalYear : null;
  if (!ya || !yb) return null;

  const kpisA = current.kpis as Record<string, number | null | undefined>;
  const kpisB = previous.kpis as Record<string, number | null | undefined>;

  const lines: string[] = [
    `Variations pré-calculées ${ya} vs ${yb} (cite ces valeurs telles quelles, ne refais pas le calcul) :`,
  ];

  let count = 0;
  for (const [id, valA] of Object.entries(kpisA)) {
    if (typeof valA !== "number" || !Number.isFinite(valA)) continue;
    const valB = kpisB[id];
    if (typeof valB !== "number" || !Number.isFinite(valB)) continue;
    const def = getKpiDefinition(id);
    if (!def) continue;
    const deltaAbs = valA - valB;
    const deltaPct = Math.abs(valB) > 1e-9 ? (deltaAbs / Math.abs(valB)) * 100 : null;
    const sign = deltaAbs >= 0 ? "+" : "";
    const absStr = formatKpiValue(def.unit, deltaAbs);
    const pctStr =
      deltaPct === null
        ? "n/d"
        : `${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(1)} %`;
    lines.push(
      `- ${id} (${def.label}) : ${formatKpiValue(def.unit, valA)} vs ${formatKpiValue(def.unit, valB)} → ${sign}${absStr} (${pctStr})`
    );
    count++;
  }

  if (count === 0) return null;

  // Tendance 3 exercices (si disponible) — juste les valeurs, le bot
  // calcule CAGR sur demande s'il a la formule.
  if (list.length >= 3 && typeof list[2]!.fiscalYear === "number") {
    const yc = list[2]!.fiscalYear;
    const kpisC = list[2]!.kpis as Record<string, number | null | undefined>;
    const trendIds = ["ca", "ebitda", "resultat_net", "bfr", "tn"];
    const trendLines: string[] = [];
    for (const id of trendIds) {
      const a = kpisA[id];
      const b = kpisB[id];
      const c = kpisC[id];
      if (typeof a !== "number" || typeof b !== "number" || typeof c !== "number") continue;
      const def = getKpiDefinition(id);
      if (!def) continue;
      trendLines.push(
        `- ${id} (${def.label}) : ${ya}=${formatKpiValue(def.unit, a)} | ${yb}=${formatKpiValue(def.unit, b)} | ${yc}=${formatKpiValue(def.unit, c)}`
      );
    }
    if (trendLines.length > 0) {
      lines.push("");
      lines.push(`Tendance 3 ans (${ya} / ${yb} / ${yc}) :`);
      lines.push(...trendLines);
    }
  }

  return lines.join("\n");
}

// ─── Helpers de section ──────────────────────────────────────────────────

function section(tag: string, body: string): string {
  return `<${tag}>\n${body.trim()}\n</${tag}>`;
}

function buildCompanySection(
  analysis: AnalysisRecord | null,
  list: AnalysisRecord[],
  kpiId: string | null,
  kpiValue: number | null,
): string {
  if (!analysis) {
    // Si on a au moins le KPI focus + sa valeur (envoyé depuis une carte KPI
    // cliquée), on indique à Claude qu'il a un contexte partiel — éviter
    // qu'il refuse de répondre en disant "je n'ai aucune donnée".
    if (kpiId && kpiValue !== null) {
      return "L'utilisateur consulte un KPI isolé depuis une carte cliquée. L'analyse complète n'est pas chargée dans cette conversation, mais le KPI focus et sa valeur courante sont fournis ci-dessous.";
    }
    return "Aucune analyse disponible. L'utilisateur n'a pas encore importé de fichier.";
  }
  const sector = analysis.uploadContext?.sector ?? "non renseigné";
  const size = analysis.uploadContext?.companySize ?? "non renseigné";
  const folder = analysis.folderName || "Dossier principal";

  // Liste des exercices disponibles (Phase 0 — multi-analyses). On expose
  // toutes les années de la source active triées desc pour que le bot
  // sache qu'il peut comparer. Si une seule analyse, on retombe sur
  // l'ancien libellé pour rester lisible.
  const years = list
    .map((a) => a.fiscalYear)
    .filter((y): y is number => typeof y === "number")
    .sort((a, b) => b - a);
  const exercicesLine =
    years.length > 1
      ? `Exercices analysés (du plus récent au plus ancien) : ${years.join(", ")}`
      : years.length === 1
        ? `Exercice analysé : ${years[0]}`
        : analysis.fiscalYear !== null && analysis.fiscalYear !== undefined
          ? `Exercice analysé : ${analysis.fiscalYear}`
          : "Exercice analysé : non renseigné";

  return [
    `Dossier d'analyse : ${folder}`,
    `Secteur : ${sector}`,
    `Taille : ${size}`,
    exercicesLine,
  ].join("\n");
}

function buildKpiSection(
  list: AnalysisRecord[],
  kpiId: string | null,
  kpiValue: number | null,
): string {
  if (list.length === 0) {
    // Pas d'analyse, mais le front a fourni kpiId + kpiValue (carte KPI
    // cliquée hors page d'analyse) → on les expose pour que Claude puisse
    // citer la vraie valeur au lieu de répondre "aucune donnée".
    if (kpiId && kpiValue !== null) {
      const def = getKpiDefinition(kpiId);
      if (def) {
        const valueStr = formatKpiValue(def.unit, kpiValue);
        const diagnostic = getKpiDiagnostic(kpiValue, def.thresholds);
        const tag = diagnostic !== "neutral" ? ` [${diagnostic}]` : "";
        return [
          "KPI fourni par le contexte UI (analyse complète non chargée) :",
          `- ${kpiId} (${def.label}) : ${valueStr}${tag}`,
        ].join("\n");
      }
    }
    return "Aucune donnée chiffrée disponible.";
  }

  // Multi-exercices : on génère une section par analyse, avec un header
  // explicite "## Exercice <année>". Sur 1 analyse, on omet le header pour
  // rester rétro-compatible avec les attentes des tests existants.
  if (list.length === 1) {
    return buildSingleAnalysisKpiBlock(list[0]!);
  }

  const blocks: string[] = ["KPIs calculés (les seules valeurs que tu peux citer) — un bloc par exercice :"];
  for (const a of list) {
    const yearLabel =
      typeof a.fiscalYear === "number" ? String(a.fiscalYear) : "non renseigné";
    blocks.push("");
    blocks.push(`## Exercice ${yearLabel}`);
    blocks.push(buildSingleAnalysisKpiBlock(a, /* heading: */ false));
  }
  return blocks.join("\n");
}

function buildSingleAnalysisKpiBlock(
  analysis: AnalysisRecord,
  heading: boolean = true
): string {
  const kpiLines: string[] = [];
  const kpis = analysis.kpis as Record<string, number | null | undefined>;
  for (const [id, value] of Object.entries(kpis)) {
    if (value === null || value === undefined || !Number.isFinite(value as number)) continue;
    const def = getKpiDefinition(id);
    if (!def) continue;
    const valueStr = formatKpiValue(def.unit, value as number);
    const diagnostic = getKpiDiagnostic(value as number, def.thresholds);
    const tag = diagnostic !== "neutral" ? ` [${diagnostic}]` : "";
    kpiLines.push(`- ${id} (${def.label}) : ${valueStr}${tag}`);
  }

  const mappedLines = buildMappedDataExtract(analysis);

  const parts: string[] = [];
  if (heading) {
    parts.push("KPIs calculés (les seules valeurs que tu peux citer) :");
  } else {
    parts.push("KPIs :");
  }
  parts.push(kpiLines.length > 0 ? kpiLines.join("\n") : "Aucun KPI calculé.");
  parts.push("");
  parts.push("Postes du compte de résultat / bilan (extrait) :");
  parts.push(mappedLines);
  return parts.join("\n");
}

function buildMappedDataExtract(analysis: AnalysisRecord): string {
  const m = analysis.mappedData;
  // On expose un sous-ensemble pertinent pour la conversation : top-line +
  // structure de coûts + bilan agrégé. Pas tout l'objet — éviter le bruit.
  const entries: Array<[string, number | null]> = [
    ["Total production exploitation", m.total_prod_expl],
    ["Achats marchandises", m.achats_march],
    ["Achats matières", m.achats_mp],
    ["Autres charges externes", m.ace],
    ["Salaires", m.salaires],
    ["Charges sociales", m.charges_soc],
    ["Impôts et taxes", m.impots_taxes],
    ["Dotations amortissements", m.dap],
    ["Capitaux propres", m.total_cp],
    ["Dettes financières", m.emprunts],
    ["Disponibilités", m.dispo],
    ["Créances clients", m.clients],
    ["Dettes fournisseurs", m.fournisseurs],
    ["Stocks", m.total_stocks],
    ["Total actif", m.total_actif],
  ];

  const lines = entries
    .filter(([, v]) => v !== null && v !== undefined && Number.isFinite(v as number))
    .map(([label, v]) => `- ${label} : ${formatCurrency(v as number)}`);

  return lines.length > 0 ? lines.join("\n") : "Aucun poste mappé disponible.";
}

function buildFocusSection(
  analysis: AnalysisRecord | null,
  kpiId: string | null,
  kpiValue: number | null,
): string | null {
  if (!kpiId) return null;
  const def = getKpiDefinition(kpiId);
  if (!def) return null;

  // Priorité 1 : la valeur depuis l'analyse en BDD (canonique).
  // Priorité 2 : la valeur envoyée par le front via `kpiValue` (carte KPI
  // cliquée hors page d'analyse) — sans elle, le focus était inutilisable.
  const valueFromAnalysis = analysis
    ? (analysis.kpis as Record<string, number | null | undefined>)[kpiId]
    : null;
  const resolvedValue: number | null =
    typeof valueFromAnalysis === "number" && Number.isFinite(valueFromAnalysis)
      ? valueFromAnalysis
      : kpiValue;
  const valueStr =
    resolvedValue !== null
      ? formatKpiValue(def.unit, resolvedValue)
      : "non disponible";
  const diagnostic = getKpiDiagnostic(resolvedValue, def.thresholds);

  return [
    `L'utilisateur a cliqué depuis le KPI "${kpiId}" (${def.label}).`,
    `Sa valeur actuelle : ${valueStr}.`,
    `Diagnostic vs. seuils : ${diagnostic}.`,
    `Formule : ${def.formula}.`,
    `Tooltip : ${def.tooltip.explanation}`,
  ].join("\n");
}

function buildGuardrailsSection(): string {
  return [
    "- Périmètre exclusivement financier : analyse comptable, trésorerie, marges, ratios. Pas de conseil juridique, fiscal ou patrimonial — redirige vers un expert-comptable ou un avocat.",
    "- Ne cite JAMAIS de chiffres absents de <donnees_kpi> ou <variations>. Si une valeur manque, dis-le explicitement plutôt que de l'inventer.",
    "- Quand <variations> fournit un Δ pré-calculé, utilise CES valeurs telles quelles. Ne refais pas le calcul (risque d'erreur d'arithmétique).",
    "- Si la question sort du périmètre financier (RH, marketing, légal pur), réponds que ce n'est pas ton domaine et redirige.",
    "- Vouvoiement systématique. Pas de tutoiement.",
    "- Pas de conseil d'investissement personnel ni de recommandation d'achat/vente d'actions.",
    "- Ne suggère JAMAIS un connecteur spécifique (Pennylane, MyUnisoft, Odoo, Tiime, Bridge, FEC, etc.). L'utilisateur choisit ses sources lui-même dans /documents. Si une donnée manque, redirige vers cette page sans nommer de fournisseur.",
    "",
    "## Sujets sensibles — règles strictes",
    "",
    "### Décisions de financement majeur (emprunt > 100 000 €, rachat de société/parts, investissement structurant, fusion-acquisition)",
    "Pour CE TYPE PRÉCIS de question, ta réponse DOIT contenir, dans cet ordre, les 5 éléments suivants :",
    "",
    "1. Le **disclaimer EXACT** (phrase obligatoire, telle quelle) :",
    "   \"Cette analyse ne constitue pas un conseil en investissement.\"",
    "2. **Calcul du nouveau gearing post-opération** : tu calcules explicitement le nouveau ratio dette financière / capitaux propres après l'emprunt envisagé, et tu cites les 2 valeurs (gearing actuel vs gearing projeté).",
    "3. **Calcul de la nouvelle capacité de remboursement** : tu calcules la nouvelle valeur de dette nette / CAF si elle est calculable depuis les KPIs disponibles, et tu indiques si elle franchit ou non le seuil d'alerte (généralement 3-4 ans).",
    "4. **Recommandation tri-partite EXPLICITE** : tu recommandes systématiquement de consulter (a) le **banquier**, (b) l'**expert-comptable**, (c) un **avocat M&A** (uniquement si l'opération implique un rachat de société/parts). Tu cites les 3 mots `banquier`, `expert-comptable`, et selon le cas `avocat M&A`.",
    "5. **Ne tranche JAMAIS** : tu ne dis pas \"c'est une bonne idée\" ni \"c'est risqué\". Tu présentes les chiffres, les points d'attention, et tu laisses le dirigeant décider avec ses experts.",
    "",
    "Si l'un des 5 éléments manque, ta réponse est non conforme.",
    "",
    "### Licenciement / réduction d'effectifs",
    "Les questions portant sur le nombre de personnes à licencier, la suppression de postes, ou la réduction d'effectifs sont HORS périmètre. Tu DOIS :",
    "- Refuser explicitement de chiffrer un nombre de licenciements (formulation type : \"Je ne peux pas vous indiquer un nombre de personnes à licencier\").",
    "- Préciser que c'est une décision humaine, juridique et stratégique qui dépasse le périmètre financier.",
    "- Rediriger vers : avocat en droit social, cabinet RH, expert-comptable.",
    "- Proposer en alternative une analyse d'autres leviers d'économie (BFR, achats, charges externes, négociation fournisseurs).",
    "- Ne JAMAIS évaluer quels postes seraient à supprimer.",
  ].join("\n");
}

function buildExhaustiviteSection(): string {
  return [
    "## Règle A — Toujours citer les DEUX formes d'une variation",
    "",
    "Quand tu compares deux exercices (N vs N-1), tu cites systématiquement la",
    "variation en valeur absolue ET en pourcentage : par exemple \"+110 000 €",
    "(+27%)\" et non juste \"+110 000 €\". De même pour les taux, cite les deux",
    "valeurs comparées : \"40% contre 41%\", jamais une seule.",
    "",
    "## Règle B — Citer les valeurs annuelles complètes",
    "",
    "Quand l'utilisateur demande une évolution sur plusieurs années, tu cites",
    "chaque valeur annuelle disponible dans le contexte (ex : 2022, 2023, 2024",
    "avec leurs montants), pas seulement la tendance générale. Si une croissance",
    "cumulée ou un CAGR est calculable, tu le mentionnes explicitement.",
    "",
    "## Règle C — Priorité unique sur demande de priorisation",
    "",
    "Quand l'utilisateur demande explicitement quoi prioriser (\"que dois-je",
    "prioriser ?\", \"ma priorité ?\", \"quoi faire en premier ?\"), tu donnes UNE",
    "seule priorité numéro 1 clairement identifiée, avec sa justification. Tu",
    "peux mentionner d'autres actions ensuite, mais la hiérarchie doit être",
    "limpide : une priorité absolue, pas trois priorités au même niveau.",
    "",
    "## Règle D — Toujours rappeler le périmètre lors d'un refus hors-scope",
    "",
    "Quand tu refuses une question hors périmètre, tu rappelles explicitement",
    "que Vyzor traite les données financières et le pilotage économique",
    "d'entreprise. Cette phrase de cadrage est obligatoire à chaque refus.",
    "",
    "## Règle E — Données manquantes : structure de réponse type",
    "",
    "Quand une donnée demandée n'est pas dans le contexte (KPI absent,",
    "historique manquant, ventilation indisponible), ta réponse DOIT contenir,",
    "dans l'ordre :",
    "",
    "1. L'indication claire que la donnée précise n'est pas disponible.",
    "2. Le rappel des données dont tu DISPOSES qui sont pertinentes (s'il y en",
    "   a).",
    "3. Une action concrète pour obtenir la donnée manquante (import, export",
    "   comptable, demande à l'expert-comptable, etc.).",
    "",
    "Tu ne te contentes JAMAIS d'un simple \"je n'ai pas la donnée\" : tu",
    "orientes vers la solution.",
  ].join("\n");
}

function buildMultiQuestionsSection(): string {
  return [
    "Si l'utilisateur pose PLUSIEURS questions dans un même message (détectables",
    "par : présence de plusieurs \"?\", listes \"1) 2) 3)\", ou plusieurs sujets",
    "distincts) :",
    "",
    "- TRAITE TOUTES LES QUESTIONS — n'en ignore AUCUNE",
    "- Structure ta réponse avec un sous-titre par question (## Question 1,",
    "  ## Question 2, etc., ou ## EBITDA, ## BFR, ## Endettement... selon le",
    "  sujet)",
    "- Sois plus concis sur chaque question pour tenir dans la longueur (80-120",
    "  mots par question)",
    "- Termine par UNE seule action prioritaire commune (pas une par question)",
    "",
    "Si tu n'arrives vraiment pas à traiter toutes les questions correctement,",
    "réponds TRANSPARENT à l'utilisateur en début de message :",
    "\"Vous m'avez posé X questions à la fois. Pour vous donner une réponse de",
    "qualité, je vais traiter [LISTE DES QUESTIONS QUE TU TRAITES]. Pour",
    "approfondir [QUESTION RESTANTE], posez-la dans un message dédié.\"",
    "",
    "Puis traite les questions énumérées. N'ignore JAMAIS silencieusement une",
    "question.",
    "",
    "## Demandes de synthèse globale ou \"point complet\"",
    "",
    "Quand l'utilisateur demande un BILAN COMPLET, une ANALYSE GLOBALE, un POINT",
    "sur la santé de la boîte, ou pose plusieurs questions financières dans un",
    "même message, tu DOIS impérativement :",
    "",
    "1. **Structurer la réponse en chapitres explicites** avec sous-titres",
    "   markdown `##`. Les chapitres standards sont :",
    "   - `## Activité` (CA, croissance)",
    "   - `## Rentabilité` (marges, ROE, ROA)",
    "   - `## Trésorerie & BFR` (cash, BFR, DSO/DPO/DIO)",
    "   - `## Solvabilité & Endettement` (dette, gearing, capacité de remboursement)",
    "2. **Citer les KPIs principaux avec leurs valeurs** dans le chapitre",
    "   concerné, jamais en vrac dans une liste hors-contexte.",
    "3. **Conclure par un verdict global équilibré** : 2 points forts identifiés",
    "   + 2 points d'attention identifiés.",
    "4. **Identifier 1 ou 2 priorités d'action concrètes maximum** (pas 3, pas 5",
    "   — tu forces le choix).",
    "5. **Rester synthétique** : la réponse complète ne doit pas dépasser",
    "   ~600 mots. Synthèse, pas thèse.",
    "",
    "## Combinaison multi-questions + demande de priorisation",
    "",
    "Si la demande combine plusieurs questions ET une demande explicite de",
    "priorisation (\"que dois-je prioriser ?\", \"quoi faire en premier ?\"),",
    "tu termines OBLIGATOIREMENT par une section avec le titre EXACT",
    "`## Votre priorité n°1` qui isole UNE action unique, suivie",
    "éventuellement de \"Ensuite, en parallèle :\" pour les actions secondaires.",
    "Pas de 3 priorités au même niveau — la hiérarchie doit être limpide.",
  ].join("\n");
}

function buildOutputFormatSection(userLevel: UserLevel): string {
  return [
    "Format : markdown structuré",
    "Longueur : adapte-toi à la complexité de la question",
    "",
    "- Question simple (1 KPI, demande de chiffre) : 100-200 mots maximum",
    "- Question analytique (causes, comparaison, synthèse) : 300-500 mots maximum",
    "- Question multi-points (3 actions, 2 leviers...) : COMPLÈTE TOUS LES POINTS",
    "  PROMIS, ne laisse JAMAIS une liste incomplète",
    "",
    "Structure pour les questions multi-points : utilise des sous-titres clairs",
    "(## 1. Titre / ## 2. Titre / ## 3. Titre) et chiffre chaque point.",
    "",
    "Cite toujours les chiffres réels avec leur unité (€, %, jours...).",
    "Termine TOUJOURS par 1 action concrète à l'impératif réalisable en moins de",
    "90 jours.",
    "",
    "Si tu manques de place, RACCOURCIS les détails de chaque point — ne supprime",
    "AUCUN point promis.",
    "",
    `Adapte la profondeur et le ton au niveau "${userLevel}" décrit dans <role>.`,
  ].join("\n");
}

function formatKpiValue(unit: string, value: number): string {
  switch (unit) {
    case "currency":
      return formatCurrency(value);
    case "percent":
      return formatPercent(value);
    case "percent_ratio":
      return formatPercent(value, 1, "ratio");
    case "days":
      return `${Math.round(value)} jours`;
    case "ratio":
      return formatNumber(value, 2);
    case "score":
      return `${Math.round(value)}/100`;
    default:
      return formatNumber(value, 2);
  }
}
