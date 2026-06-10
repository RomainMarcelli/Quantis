// File: services/dataQuality/runQualityChecks.test.ts
import { describe, expect, it } from "vitest";
import { runQualityChecks, type QualityCheckContext } from "./runQualityChecks";
import { createEmptyMappedFinancialData } from "@/services/mapping/financialDataMapper";
import type { MappedFinancialData } from "@/types/analysis";

function ctx(overrides: Partial<MappedFinancialData>, fiscalYear: number | null = 2025): QualityCheckContext {
  return {
    mappedData: { ...createEmptyMappedFinancialData(), ...overrides },
    fiscalYear,
  };
}

describe("runQualityChecks — déterminisme", () => {
  it("même input → même output (ordre et score)", () => {
    const r1 = runQualityChecks(ctx({ total_actif: 1_580_000, total_passif: 1_580_000, total_cp: 940_000, total_prod_expl: 2_140_000, res_net: 268_000 }));
    const r2 = runQualityChecks(ctx({ total_actif: 1_580_000, total_passif: 1_580_000, total_cp: 940_000, total_prod_expl: 2_140_000, res_net: 268_000 }));
    expect(r1).toEqual(r2);
  });

  it("ne lève jamais d'erreur (non bloquant) — même sur input vide", () => {
    expect(() => runQualityChecks(ctx({}, null))).not.toThrow();
  });
});

describe("runQualityChecks — équilibre bilan", () => {
  it("équilibré (TECHNOFROID 2026) → pas d'anomalie d'équilibre", () => {
    const report = runQualityChecks(
      ctx({
        total_actif: 1_580_000,
        total_passif: 1_580_000,
        total_cp: 940_000,
        total_prod_expl: 2_140_000,
        res_net: 268_000,
      }),
    );
    const unbalanced = report.anomalies.find((a) => a.id === "balance-unbalanced");
    expect(unbalanced).toBeUndefined();
  });

  it("écart > 1 % → anomalie ERROR", () => {
    const report = runQualityChecks(
      ctx({
        total_actif: 1_580_000,
        total_passif: 1_400_000, // 11 % d'écart
        total_prod_expl: 2_000_000,
        res_net: 100_000,
      }),
    );
    const a = report.anomalies.find((a) => a.id === "balance-unbalanced");
    expect(a?.severity).toBe("error");
  });

  it("écart < 1 % → anomalie WARNING", () => {
    const report = runQualityChecks(
      ctx({
        total_actif: 1_580_000,
        total_passif: 1_575_000, // 0.32 % d'écart
        total_prod_expl: 2_000_000,
        res_net: 100_000,
      }),
    );
    const a = report.anomalies.find((a) => a.id === "balance-unbalanced");
    expect(a?.severity).toBe("warning");
  });

  it("total_actif ou total_passif null → anomalie informative warning", () => {
    const report = runQualityChecks(
      ctx({ total_prod_expl: 2_000_000, res_net: 100_000 }),
    );
    const a = report.anomalies.find((a) => a.id === "balance-equilibrium-missing");
    expect(a?.severity).toBe("warning");
  });
});

describe("runQualityChecks — cohérence du passif et de l'actif", () => {
  it("cp + prov + dettes + pca = total_passif → pas d'anomalie", () => {
    const report = runQualityChecks(
      ctx({
        total_passif: 1_580_000,
        total_cp: 940_000,
        total_prov: 40_000,
        total_dettes: 600_000,
        pca: 0,
        total_actif: 1_580_000,
        total_prod_expl: 2_140_000,
        res_net: 268_000,
      }),
    );
    expect(report.anomalies.find((a) => a.id === "passif-breakdown-mismatch")).toBeUndefined();
  });

  // FIX_QUALITY_PASSIF_FALSE_POSITIVE — discrimination SHORT vs OVER
  it("breakdown < total_passif (sous-comptage) → info 'décomposition partielle' (pas error)", () => {
    // Ce scénario imite un fichier dont les sous-postes ne couvrent qu'une
    // partie de total_passif (cas ATLANTIQUE pré-fix : sumAvailable rate
    // autres_dettes, PCA, etc.). Anti-faux-positif : on ne crie plus.
    const report = runQualityChecks(
      ctx({
        total_passif: 1_580_000,
        total_cp: 940_000,
        total_dettes: 100_000, // somme = 1 040 000 < 1 580 000
        total_actif: 1_580_000,
        total_prod_expl: 2_140_000,
        res_net: 268_000,
      }),
    );
    expect(
      report.anomalies.find((a) => a.id === "passif-breakdown-mismatch"),
    ).toBeUndefined();
    const partial = report.anomalies.find((a) => a.id === "passif-breakdown-partial");
    expect(partial?.severity).toBe("info");
  });

  it("breakdown > total_passif (sur-comptage) → error 'décomposition incohérente'", () => {
    // VRAI cas d'erreur : total_passif sous-estimé ou double-comptage des
    // dettes. On le signale toujours (le brief : "ne casse pas le vrai cas").
    const report = runQualityChecks(
      ctx({
        total_passif: 1_000_000,
        total_cp: 940_000,
        total_dettes: 600_000, // somme = 1 540 000 > 1 000 000 (sur-comptage 54%)
        total_actif: 1_000_000,
        total_prod_expl: 2_140_000,
        res_net: 268_000,
      }),
    );
    const a = report.anomalies.find((a) => a.id === "passif-breakdown-mismatch");
    expect(a?.severity).toBe("error");
  });

  // FIX_QUALITY_PASSIF_FALSE_POSITIVE — preuve ATLANTIQUE 2026
  it("ATLANTIQUE 2026 (cp 1.5M + prov 110k + dettes 1.39M = passif 3M) → fiabilité 100 %", () => {
    const report = runQualityChecks(
      ctx({
        total_actif: 3_000_000,
        total_passif: 3_000_000,
        total_cp: 1_500_000,
        total_prov: 110_000,
        total_dettes: 1_390_000,
        // sous-postes individuels présents aussi (cas fichier détaillé)
        emprunts: 720_000,
        fournisseurs: 480_000,
        autres_dettes: 190_000,
        capital: 500_000,
        total_prod_expl: 3_500_000,
        res_net: 280_000,
      }),
    );
    expect(
      report.anomalies.find((a) => a.id === "passif-breakdown-mismatch"),
    ).toBeUndefined();
    expect(
      report.anomalies.find((a) => a.id === "passif-breakdown-partial"),
    ).toBeUndefined();
    expect(
      report.anomalies.find((a) => a.id === "balance-unbalanced"),
    ).toBeUndefined();
    // Score 100 % hors les `skipped` (penalty 0)
    expect(report.score).toBe(100);
    expect(report.overall).toBe("ok");
  });

  it("lumped intégral (aucun sous-poste) → pas d'anomalie de breakdown (skip)", () => {
    const report = runQualityChecks(
      ctx({
        total_passif: 1_580_000,
        total_actif: 1_580_000,
        total_prod_expl: 2_140_000,
        res_net: 268_000,
      }),
    );
    expect(report.anomalies.find((a) => a.id === "passif-breakdown-mismatch")).toBeUndefined();
    expect(report.anomalies.find((a) => a.id === "actif-breakdown-mismatch")).toBeUndefined();
  });
});

describe("runQualityChecks — données critiques manquantes", () => {
  it("CA absent → anomalie ERROR missing-ca", () => {
    const report = runQualityChecks(ctx({ total_actif: 1_000_000, total_passif: 1_000_000 }));
    const a = report.anomalies.find((a) => a.id === "missing-ca");
    expect(a?.severity).toBe("error");
  });

  it("CA présent via total_prod_expl uniquement → pas d'anomalie missing-ca", () => {
    const report = runQualityChecks(
      ctx({ total_prod_expl: 2_140_000, total_actif: 1_580_000, total_passif: 1_580_000, res_net: 268_000 }),
    );
    expect(report.anomalies.find((a) => a.id === "missing-ca")).toBeUndefined();
  });

  it("Résultat net absent → anomalie WARNING missing-resultat-net", () => {
    const report = runQualityChecks(
      ctx({ total_prod_expl: 2_140_000, total_actif: 1_580_000, total_passif: 1_580_000 }),
    );
    expect(report.anomalies.find((a) => a.id === "missing-resultat-net")?.severity).toBe("warning");
  });

  it("fiscalYear null → anomalie INFO missing-fiscal-year", () => {
    const report = runQualityChecks(
      ctx({ total_prod_expl: 2_140_000, total_actif: 1_580_000, total_passif: 1_580_000, res_net: 268_000 }, null),
    );
    expect(report.anomalies.find((a) => a.id === "missing-fiscal-year")?.severity).toBe("info");
  });
});

describe("runQualityChecks — valeurs aberrantes", () => {
  it("total_actif négatif → anomalie ERROR", () => {
    const report = runQualityChecks(
      ctx({ total_actif: -100_000, total_passif: -100_000, total_prod_expl: 100_000, res_net: 0 }),
    );
    const a = report.anomalies.find((a) => a.id === "aberrant-negative-total_actif");
    expect(a?.severity).toBe("error");
  });

  it("salaires négatifs → anomalie ERROR", () => {
    const report = runQualityChecks(
      ctx({ salaires: -50_000, total_actif: 100, total_passif: 100, total_prod_expl: 100, res_net: 0 }),
    );
    expect(
      report.anomalies.find((a) => a.id === "aberrant-negative-salaires")?.severity,
    ).toBe("error");
  });

  it("capitaux propres > total_passif → anomalie ERROR", () => {
    const report = runQualityChecks(
      ctx({
        total_cp: 2_000_000,
        total_passif: 1_580_000,
        total_actif: 1_580_000,
        total_prod_expl: 2_140_000,
        res_net: 268_000,
      }),
    );
    expect(
      report.anomalies.find((a) => a.id === "aberrant-cp-gt-passif")?.severity,
    ).toBe("error");
  });
});

describe("runQualityChecks — sanity année + contrôles skipped", () => {
  it("fiscalYear hors plage (ex. 2050) → WARNING", () => {
    const report = runQualityChecks(
      ctx({ total_prod_expl: 100_000, total_actif: 100, total_passif: 100, res_net: 0 }, 2050),
    );
    expect(
      report.anomalies.find((a) => a.id === "fiscal-year-out-of-range")?.severity,
    ).toBe("warning");
  });

  it("sans hasJournalEntries → les contrôles écritures sont marqués SKIPPED (non bloquants)", () => {
    const report = runQualityChecks(
      ctx({ total_prod_expl: 100_000, total_actif: 100, total_passif: 100, res_net: 0 }),
    );
    expect(
      report.anomalies.find((a) => a.id === "journal-debit-credit-skipped")?.severity,
    ).toBe("skipped");
    expect(
      report.anomalies.find((a) => a.id === "journal-duplicates-skipped")?.severity,
    ).toBe("skipped");
  });

  it("avec hasJournalEntries=true → pas de skipped (réservé à une future implémentation)", () => {
    const report = runQualityChecks({
      ...ctx({ total_prod_expl: 100_000, total_actif: 100, total_passif: 100, res_net: 0 }),
      hasJournalEntries: true,
    });
    expect(report.anomalies.find((a) => a.id.startsWith("journal-"))).toBeUndefined();
  });
});

describe("runQualityChecks — score + overall", () => {
  it("dataset SAIN (TECHNOFROID 2026 équilibré) → overall ok + score élevé", () => {
    const report = runQualityChecks(
      ctx({
        total_actif: 1_580_000,
        total_passif: 1_580_000,
        total_cp: 940_000,
        total_prod_expl: 2_140_000,
        res_net: 268_000,
      }),
    );
    expect(report.overall).toBe("ok");
    // Seuls skipped → 0 pénalité, score 100.
    expect(report.score).toBe(100);
  });

  it("dataset DÉSÉQUILIBRÉ → overall error + score réduit", () => {
    const report = runQualityChecks(
      ctx({
        total_actif: 1_580_000,
        total_passif: 1_000_000, // 36 % d'écart
        // pas de CA → +1 error ; pas de res_net → +1 warning
      }, null /* fiscalYear null → info */),
    );
    expect(report.overall).toBe("error");
    expect(report.score).toBeLessThan(60);
  });

  it("tri stable : errors avant warnings avant info avant skipped", () => {
    const report = runQualityChecks(
      ctx(
        {
          total_actif: 1_580_000,
          total_passif: 1_000_000, // error
          // missing-ca → error ; missing-resultat-net → warning
        },
        null, // missing-fiscal-year → info
      ),
    );
    const severities = report.anomalies.map((a) => a.severity);
    // Aucune transition "error -> error" ne doit être suivie d'un warning puis re-error.
    const sorted = [...severities].sort(
      (a, b) =>
        ({ error: 0, warning: 1, info: 2, skipped: 3 }[a] -
          { error: 0, warning: 1, info: 2, skipped: 3 }[b]),
    );
    expect(severities).toEqual(sorted);
  });

  it("compteurs par sévérité sont cohérents avec la liste", () => {
    const report = runQualityChecks(
      ctx({ total_actif: 1_580_000, total_passif: 1_000_000 }, null),
    );
    expect(report.counts.error).toBe(report.anomalies.filter((a) => a.severity === "error").length);
    expect(report.counts.warning).toBe(report.anomalies.filter((a) => a.severity === "warning").length);
    expect(report.counts.info).toBe(report.anomalies.filter((a) => a.severity === "info").length);
    expect(report.counts.skipped).toBe(report.anomalies.filter((a) => a.severity === "skipped").length);
  });
});
