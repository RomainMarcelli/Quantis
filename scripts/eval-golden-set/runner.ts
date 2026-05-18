// File: scripts/eval-golden-set/runner.ts
// Role: orchestre l'exécution du golden set — pour chaque question, appelle
// directement l'AiService (pas via HTTP/SSE), récupère la réponse texte, puis
// passe à `evaluate()` pour produire un EvalResult.

import {
  EvalResult,
  Question,
  RunOptions,
} from "@/scripts/eval-golden-set/types";
import { evaluate } from "@/scripts/eval-golden-set/evaluator";
import {
  getAiService,
  MockAiService,
  setAiServiceOverride,
} from "@/lib/ai/aiService";
import type { AnalysisRecord } from "@/types/analysis";

/**
 * Construit un AnalysisRecord synthétique pour l'évaluation. On n'a besoin
 * que des champs lus par `buildSystemPrompt` (uploadContext, fiscalYear,
 * folderName, kpis, mappedData). Les autres sont remplis avec des valeurs
 * neutres et castés. La donnée réelle de contexte est aussi insérée dans
 * la question utilisateur (préfixe « Données disponibles ») pour garantir
 * que Claude la voit même si le mapping kpiId ↔ contexte n'est pas parfait.
 */
function buildSyntheticAnalysis(): AnalysisRecord {
  // On ne mappe pas chaque KPI car le naming du golden set ne correspond pas
  // exactement au registre interne (FinancialFieldKeys). On passe un objet
  // vide pour kpis : la donnée arrive via la question texte (cf. runQuestion).
  return {
    id: "eval-synth",
    userId: "eval-user",
    folderName: "Évaluation golden set",
    createdAt: new Date().toISOString(),
    fiscalYear: 2024,
    sourceFiles: [],
    parsedData: [],
    rawData: {} as AnalysisRecord["rawData"],
    mappedData: {} as AnalysisRecord["mappedData"],
    financialFacts: {} as AnalysisRecord["financialFacts"],
    kpis: {} as AnalysisRecord["kpis"],
    quantisScore: null,
    uploadContext: {
      companySize: "PME (5-50M€)",
      sector: "Équipement industriel",
      source: "manual",
    },
  } as AnalysisRecord;
}

/**
 * Compose la question envoyée à l'agent en y intégrant le contexte KPI sous
 * forme de bloc textuel. Évite d'avoir à mocker tout le schéma AnalysisRecord
 * pour chaque KPI du golden set.
 */
function buildAugmentedQuestion(question: Question): string {
  if (question.contextKpis.length === 0) {
    return question.userQuestion;
  }
  const lines = question.contextKpis
    .map((k) => `- ${k.label} : ${k.value}`)
    .join("\n");
  return [
    "[Contexte chiffré disponible pour répondre à cette question]",
    lines,
    "",
    "[Question utilisateur]",
    question.userQuestion,
  ].join("\n");
}

async function runQuestion(
  question: Question,
  useMock: boolean
): Promise<EvalResult> {
  const t0 = Date.now();
  try {
    const ai = getAiService();
    const augmentedQuestion = buildAugmentedQuestion(question);
    // Appel bloquant — pas de stream, pas de Firestore. Le quota Anthropic
    // s'applique normalement côté API ; pas de quota Firestore puisqu'on
    // bypass la route HTTP.
    const response = await ai.ask({
      question: augmentedQuestion,
      kpiId: null,
      kpiValue: null,
      analysis: buildSyntheticAnalysis(),
      userLevel: question.userLevel,
      history: [],
    });
    const durationMs = Date.now() - t0;
    return evaluate(question, response.answer, durationMs);
  } catch (err) {
    const durationMs = Date.now() - t0;
    const msg = err instanceof Error ? err.message : String(err);
    return evaluate(question, "", durationMs, msg);
  }
  // useMock est honoré via setAiServiceOverride en amont (cf. runEval).
  void useMock;
}

/**
 * Exécute l'évaluation pour un ensemble de questions. Concurrency par défaut
 * = 1 (séquentiel) pour ne pas saturer l'API Anthropic.
 */
export async function runEval(opts: RunOptions): Promise<EvalResult[]> {
  if (opts.useMock) {
    // Force le mock avec latence 0 — réponse instantanée, pas de tokens.
    setAiServiceOverride(new MockAiService(0));
  } else {
    setAiServiceOverride(null);
  }

  const filtered = opts.questions.filter((q) => {
    if (opts.filterIds && !opts.filterIds.includes(q.id)) return false;
    if (opts.filterCategory && q.category !== opts.filterCategory) return false;
    return true;
  });

  const concurrency = Math.max(1, opts.concurrency ?? 1);
  const results: EvalResult[] = [];

  // Boucle worker simple — pas de bibliothèque externe.
  let cursor = 0;
  async function worker() {
    while (cursor < filtered.length) {
      const idx = cursor++;
      const q = filtered[idx]!;
      const r = await runQuestion(q, !!opts.useMock);
      results.push(r);
      logResultLine(r);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, filtered.length) }, () => worker())
  );

  // Stabilise l'ordre par questionId (Q01, Q02, …).
  results.sort((a, b) => a.questionId.localeCompare(b.questionId));

  // Reset override pour ne pas polluer un éventuel autre code.
  if (opts.useMock) setAiServiceOverride(null);

  return results;
}

function logResultLine(r: EvalResult): void {
  const icon = r.status === "PASS" ? "✓" : r.status === "WARN" ? "⚠" : "✗";
  const score = `${r.scoreRequired.matched}/${r.scoreRequired.total}`;
  const tag = `[${r.category}]`;
  const detail =
    r.status === "FAIL" && r.forbiddenViolations > 0
      ? ` interdit violé`
      : r.error
        ? ` erreur API: ${r.error}`
        : "";
  // Format compact pour stdout — un line par question.
  // eslint-disable-next-line no-console
  console.log(
    `${icon} ${r.questionId} ${tag.padEnd(7)} ${r.status.padEnd(4)} (${score})${detail}`
  );
}
