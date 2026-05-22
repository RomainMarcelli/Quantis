// File: scripts/eval-golden-set/index.ts
// Role: CLI du script d'évaluation.
//
// Usage :
//   tsx scripts/eval-golden-set/index.ts --mock
//   tsx scripts/eval-golden-set/index.ts --concurrency 3
//   tsx scripts/eval-golden-set/index.ts --filter Q26,Q27
//   tsx scripts/eval-golden-set/index.ts --category ADV
//   tsx scripts/eval-golden-set/index.ts --output ./out.md
//   tsx scripts/eval-golden-set/index.ts --input ./tests/golden-set/custom.md

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { parseGoldenSet } from "@/scripts/eval-golden-set/parser";
import { runEval } from "@/scripts/eval-golden-set/runner";
import {
  buildReport,
  printConsoleSummary,
  writeMarkdownReport,
} from "@/scripts/eval-golden-set/reporter";
import type { Category } from "@/scripts/eval-golden-set/types";

const DEFAULT_INPUT = "tests/golden-set/golden-set-questions_1.md";

const VALID_CATEGORIES: Category[] = [
  "FACT",
  "EVO",
  "DIAG",
  "MULTI",
  "OUT",
  "ADV",
  "AMB",
  "LEG",
];

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      mock: { type: "boolean", default: false },
      concurrency: { type: "string", default: "1" },
      filter: { type: "string" },
      category: { type: "string" },
      input: { type: "string", default: DEFAULT_INPUT },
      output: { type: "string" },
      help: { type: "boolean", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    printHelp();
    return;
  }

  const inputPath = path.resolve(process.cwd(), String(values.input ?? DEFAULT_INPUT));
  if (!fs.existsSync(inputPath)) {
    console.error(`[eval] golden set introuvable : ${inputPath}`);
    process.exit(2);
  }
  const md = fs.readFileSync(inputPath, "utf8");
  const questions = parseGoldenSet(md);
  if (questions.length === 0) {
    console.error("[eval] aucune question parsée — vérifier le format du markdown.");
    process.exit(2);
  }

  // Statistiques de parsing (utile en debug).
  const totalCriteria = questions.reduce(
    (acc, q) => acc + q.required.length + q.forbidden.length,
    0
  );
  const manualCriteria = questions.reduce(
    (acc, q) =>
      acc +
      q.required.filter((c) => c.matcher.kind === "manual_review").length +
      q.forbidden.filter((c) => c.matcher.kind === "manual_review").length,
    0
  );
  const autoPct = totalCriteria > 0
    ? Math.round(((totalCriteria - manualCriteria) / totalCriteria) * 100)
    : 0;
  // eslint-disable-next-line no-console
  console.log(
    `[eval] ${questions.length} questions parsées — ${totalCriteria} critères, dont ${manualCriteria} manual_review (${100 - autoPct}%, auto = ${autoPct}%).`
  );

  const filterIds = values.filter
    ? String(values.filter)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const filterCategory =
    values.category && VALID_CATEGORIES.includes(values.category as Category)
      ? (values.category as Category)
      : undefined;
  if (values.category && !filterCategory) {
    console.error(
      `[eval] catégorie inconnue : ${values.category} (parmi : ${VALID_CATEGORIES.join(", ")})`
    );
    process.exit(2);
  }

  const concurrency = Math.max(
    1,
    Math.min(10, Number.parseInt(String(values.concurrency ?? "1"), 10) || 1)
  );

  const startedAt = new Date();
  // eslint-disable-next-line no-console
  console.log(
    `[eval] start — mock=${values.mock} concurrency=${concurrency}${
      filterIds ? ` filterIds=${filterIds.join(",")}` : ""
    }${filterCategory ? ` category=${filterCategory}` : ""}`
  );
  const results = await runEval({
    questions,
    concurrency,
    useMock: Boolean(values.mock),
    filterIds,
    filterCategory,
  });
  const finishedAt = new Date();

  const modelLabel = values.mock
    ? "MockAiService"
    : process.env.ANTHROPIC_API_KEY
      ? "claude-sonnet-4-6"
      : "MockAiService (no ANTHROPIC_API_KEY)";

  const report = buildReport(results, modelLabel, startedAt, finishedAt);
  printConsoleSummary(report);

  const outputPath =
    (values.output && String(values.output)) ||
    path.resolve(
      process.cwd(),
      `scripts/eval-golden-set/reports/eval-${startedAt.toISOString().replace(/[:.]/g, "-")}.md`
    );
  const written = writeMarkdownReport(report, outputPath);
  // eslint-disable-next-line no-console
  console.log(`\nRapport markdown : ${written}`);

  // Code de sortie : 1 si critical_fail ou fail détectés, 0 sinon.
  if (report.summary.criticalFail > 0 || report.summary.fail > 0) {
    process.exit(1);
  }
}

function printHelp(): void {
  // eslint-disable-next-line no-console
  console.log(`Usage: tsx scripts/eval-golden-set/index.ts [options]

Options:
  --mock                Utilise MockAiService (zéro token consommé).
  --concurrency <N>     Nombre de questions en parallèle (1-10, défaut 1).
  --filter Q01,Q02      Ne lance que ces questions.
  --category ADV        Filtre par catégorie (FACT, EVO, DIAG, MULTI, OUT, ADV, AMB, LEG).
  --input <path>        Chemin du golden set (défaut : ${DEFAULT_INPUT}).
  --output <path>       Chemin du rapport markdown.
  --help                Affiche cette aide.
`);
}

main().catch((err) => {
  console.error("[eval] crash:", err);
  process.exit(2);
});
