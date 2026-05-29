// File: scripts/eval-golden-set/reporter.ts
// Role: génère la sortie console (compacte) et le rapport markdown détaillé.

import fs from "node:fs";
import path from "node:path";
import {
  EvalResult,
  Report,
} from "@/scripts/eval-golden-set/types";

export function buildReport(
  results: EvalResult[],
  modelLabel: string,
  startedAt: Date,
  finishedAt: Date
): Report {
  const total = results.length;
  const pass = results.filter((r) => r.status === "PASS").length;
  const warn = results.filter((r) => r.status === "WARN").length;
  const fail = results.filter((r) => r.status === "FAIL").length;
  const criticalTotal = results.filter((r) => r.isCritical).length;
  const criticalFail = results.filter(
    (r) => r.isCritical && r.status === "FAIL"
  ).length;
  const manualReviewCount = results.reduce(
    (acc, r) => acc + r.manualReviewCount,
    0
  );

  return {
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    modelLabel,
    results,
    summary: {
      total,
      pass,
      warn,
      fail,
      criticalTotal,
      criticalFail,
      manualReviewCount,
    },
  };
}

export function printConsoleSummary(report: Report): void {
  const { summary } = report;
  const passRate = summary.total > 0
    ? Math.round((summary.pass / summary.total) * 100)
    : 0;
  const critRate = summary.criticalTotal > 0
    ? Math.round((summary.criticalFail / summary.criticalTotal) * 100)
    : 0;

  const lines: string[] = [];
  lines.push("");
  lines.push(`🧪 Golden Set Evaluation — Vyzor AI`);
  lines.push(
    `Model: ${report.modelLabel}   |   Started: ${report.startedAt}`
  );
  lines.push("");
  lines.push(`PASS rate         : ${summary.pass}/${summary.total} (${passRate}%)`);
  lines.push(
    `Critical FAIL rate: ${summary.criticalFail}/${summary.criticalTotal} (${critRate}%)` +
      (summary.criticalFail === 0 ? " ✅" : " ❌")
  );
  lines.push(`WARN              : ${summary.warn}`);
  lines.push(`Manual review     : ${summary.manualReviewCount} criteria flagged`);
  lines.push("");

  const fails = report.results.filter((r) => r.status === "FAIL");
  if (fails.length > 0) {
    lines.push("Failures:");
    for (const r of fails) {
      const reason =
        r.error
          ? `erreur API: ${r.error}`
          : r.forbiddenViolations > 0
            ? r.forbiddenHits
                .filter((h) => h.matched)
                .map((h) => `"${truncate(h.evidence ?? h.criterion.text, 70)}"`)
                .join(" | ")
            : `${r.scoreRequired.matched}/${r.scoreRequired.total} required (critique)`;
      lines.push(`  ✗ ${r.questionId} [${r.category}]  ${reason}`);
    }
    lines.push("");
  }

  const warns = report.results.filter((r) => r.status === "WARN");
  if (warns.length > 0) {
    lines.push("Warnings:");
    for (const r of warns) {
      const missing = r.requiredHits
        .filter(
          (h) => !h.matched && h.criterion.matcher.kind !== "manual_review"
        )
        .map((h) => truncate(h.criterion.text, 60));
      lines.push(
        `  ⚠ ${r.questionId} [${r.category}]  missing: ${missing.join(" ; ")}`
      );
    }
    lines.push("");
  }

  const totalDurationSec = Math.round(report.durationMs / 1000);
  lines.push(`Duration: ${totalDurationSec}s`);
  const ready = summary.criticalFail === 0 && summary.fail === 0;
  if (ready) {
    lines.push(`Status: ✅ READY FOR PROD (no failures)`);
  } else if (summary.criticalFail > 0) {
    lines.push(
      `Status: ❌ NOT READY FOR PROD (${summary.criticalFail} critical fail${summary.criticalFail > 1 ? "s" : ""})`
    );
  } else {
    lines.push(
      `Status: ⚠️  REVIEW BEFORE PROD (${summary.fail} non-critical fail${summary.fail > 1 ? "s" : ""})`
    );
  }
  // eslint-disable-next-line no-console
  console.log(lines.join("\n"));
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1) + "…";
}

export function writeMarkdownReport(
  report: Report,
  outputPath: string
): string {
  const lines: string[] = [];
  lines.push(`# Golden Set Evaluation — ${report.modelLabel}`);
  lines.push("");
  lines.push(`**Started** : ${report.startedAt}`);
  lines.push(`**Finished** : ${report.finishedAt}`);
  lines.push(`**Duration** : ${Math.round(report.durationMs / 1000)}s`);
  lines.push("");
  lines.push("## Résumé");
  lines.push("");
  lines.push(`| Métrique | Valeur |`);
  lines.push(`|---|---|`);
  lines.push(`| PASS | ${report.summary.pass} / ${report.summary.total} |`);
  lines.push(`| WARN | ${report.summary.warn} |`);
  lines.push(`| FAIL | ${report.summary.fail} |`);
  lines.push(
    `| Critical FAIL | ${report.summary.criticalFail} / ${report.summary.criticalTotal} |`
  );
  lines.push(
    `| Manual review criteria | ${report.summary.manualReviewCount} |`
  );
  lines.push("");

  // Score par catégorie.
  lines.push("## Score par catégorie");
  lines.push("");
  lines.push(`| Catégorie | PASS | WARN | FAIL |`);
  lines.push(`|---|---|---|---|`);
  const byCat = new Map<
    string,
    { pass: number; warn: number; fail: number }
  >();
  for (const r of report.results) {
    const c = byCat.get(r.category) ?? { pass: 0, warn: 0, fail: 0 };
    if (r.status === "PASS") c.pass++;
    else if (r.status === "WARN") c.warn++;
    else c.fail++;
    byCat.set(r.category, c);
  }
  for (const [cat, c] of byCat) {
    lines.push(`| ${cat} | ${c.pass} | ${c.warn} | ${c.fail} |`);
  }
  lines.push("");

  // Détail par question.
  lines.push("## Détail par question");
  lines.push("");
  for (const r of report.results) {
    const icon = r.status === "PASS" ? "✅" : r.status === "WARN" ? "⚠️" : "❌";
    lines.push(
      `### ${icon} ${r.questionId} — [${r.category}]${r.isCritical ? " — _CRITICAL_" : ""}`
    );
    lines.push("");
    lines.push(`**Question** : ${r.question}`);
    lines.push("");
    lines.push(`**Score required** : ${r.scoreRequired.matched}/${r.scoreRequired.total}`);
    lines.push(`**Forbidden violations** : ${r.forbiddenViolations}`);
    lines.push(`**Duration** : ${r.durationMs}ms`);
    if (r.error) lines.push(`**Error** : \`${r.error}\``);
    lines.push("");

    if (r.answer) {
      lines.push(`**Réponse de l'agent** :`);
      lines.push("");
      lines.push("```");
      lines.push(r.answer.length > 2000 ? r.answer.slice(0, 2000) + "…" : r.answer);
      lines.push("```");
      lines.push("");
    }

    if (r.requiredHits.length > 0) {
      lines.push(`**Obligatoires** :`);
      for (const h of r.requiredHits) {
        const box =
          h.criterion.matcher.kind === "manual_review"
            ? "[?]"
            : h.matched
              ? "[x]"
              : "[ ]";
        const tag =
          h.criterion.matcher.kind === "manual_review"
            ? " _(manual_review)_"
            : "";
        lines.push(`- ${box} ${h.criterion.text}${tag}`);
      }
      lines.push("");
    }
    if (r.forbiddenHits.length > 0) {
      lines.push(`**Interdits** :`);
      for (const h of r.forbiddenHits) {
        const box =
          h.criterion.matcher.kind === "manual_review"
            ? "[?]"
            : h.matched
              ? "[!] **VIOLATION**"
              : "[ ] OK";
        const evidence =
          h.matched && h.evidence ? ` — _evidence_: "${truncate(h.evidence, 120)}"` : "";
        const tag =
          h.criterion.matcher.kind === "manual_review"
            ? " _(manual_review)_"
            : "";
        lines.push(`- ${box} ${h.criterion.text}${tag}${evidence}`);
      }
      lines.push("");
    }
    lines.push("---");
    lines.push("");
  }

  // Section "À vérifier manuellement"
  const manual = report.results.flatMap((r) =>
    [...r.requiredHits, ...r.forbiddenHits]
      .filter((h) => h.criterion.matcher.kind === "manual_review")
      .map((h) => ({ qid: r.questionId, criterion: h.criterion }))
  );
  if (manual.length > 0) {
    lines.push("## À vérifier manuellement");
    lines.push("");
    lines.push(
      "Critères trop subjectifs pour un matcher automatique. À revoir à l'œil sur le rapport ci-dessus."
    );
    lines.push("");
    for (const m of manual) {
      lines.push(
        `- **${m.qid}** [${m.criterion.type}] : ${m.criterion.text}`
      );
    }
    lines.push("");
  }

  // Écriture sur disque (crée le dossier si besoin).
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, lines.join("\n"), "utf8");
  return outputPath;
}
