import { describe, expect, it } from "vitest";
import { getKpiDiagnostic, pickSuggestedQuestion } from "@/lib/kpi/kpiDiagnostic";
import { KPI_REGISTRY } from "@/lib/kpi/kpiRegistry";

describe("getKpiDiagnostic", () => {
  it("returns 'neutral' when value is null or undefined", () => {
    expect(getKpiDiagnostic(null, { danger: 0, warning: 5, good: 10 })).toBe("neutral");
    expect(getKpiDiagnostic(undefined, { danger: 0, warning: 5, good: 10 })).toBe("neutral");
  });

  it("returns 'neutral' when no thresholds are provided", () => {
    expect(getKpiDiagnostic(42, undefined)).toBe("neutral");
    expect(getKpiDiagnostic(42, {})).toBe("neutral");
  });

  it("ascending thresholds (CA-style): higher = better", () => {
    const t = { danger: 0, warning: 3, good: 10 };
    expect(getKpiDiagnostic(15, t)).toBe("good");
    expect(getKpiDiagnostic(10, t)).toBe("good");
    expect(getKpiDiagnostic(5, t)).toBe("warning");
    expect(getKpiDiagnostic(2, t)).toBe("danger");
    expect(getKpiDiagnostic(-5, t)).toBe("danger");
  });

  it("descending thresholds (DSO-style): lower = better", () => {
    const t = { good: 45, warning: 75, danger: 120 };
    expect(getKpiDiagnostic(30, t)).toBe("good");
    expect(getKpiDiagnostic(45, t)).toBe("good");
    expect(getKpiDiagnostic(60, t)).toBe("warning");
    expect(getKpiDiagnostic(150, t)).toBe("danger");
  });

  it("partial thresholds (just danger): used as cutoff", () => {
    expect(getKpiDiagnostic(-50_000, { danger: 0 })).toBe("danger");
    expect(getKpiDiagnostic(50_000, { danger: 0 })).toBe("neutral");
  });

  // F-H2 : ROE/ROCE sont stockés en RATIO (0.085 ≈ 8,5 %) ; leurs seuils du
  // registre doivent être sur la même échelle, sinon un KPI sain ressort en
  // rouge « danger ». On teste avec les seuils RÉELS du registre.
  describe("ROE/ROCE — valeur stockée en ratio vs seuils du registre (F-H2)", () => {
    it("un ROE sain (8,5 % = 0.085) n'est PAS classé danger", () => {
      const t = KPI_REGISTRY.roe.thresholds;
      expect(getKpiDiagnostic(0.085, t)).not.toBe("danger");
      expect(getKpiDiagnostic(0.085, t)).toBe("warning"); // 5–10 % = zone basse saine
    });

    it("un ROE > 10 % (0.12) est good ; un ROE négatif est danger", () => {
      const t = KPI_REGISTRY.roe.thresholds;
      expect(getKpiDiagnostic(0.12, t)).toBe("good");
      expect(getKpiDiagnostic(-0.02, t)).toBe("danger");
    });

    it("un ROCE sain (8,5 % = 0.085) n'est PAS classé danger", () => {
      const t = KPI_REGISTRY.roce.thresholds;
      expect(getKpiDiagnostic(0.085, t)).not.toBe("danger");
      expect(getKpiDiagnostic(0.085, t)).toBe("warning");
    });

    it("un ROCE >= 12 % (0.12) est good ; un ROCE faible (2 %) est danger", () => {
      const t = KPI_REGISTRY.roce.thresholds;
      expect(getKpiDiagnostic(0.12, t)).toBe("good");
      expect(getKpiDiagnostic(0.02, t)).toBe("danger");
    });
  });
});

describe("pickSuggestedQuestion", () => {
  const sq = {
    suggestedQuestions: {
      whenGood: "Comment maintenir cette dynamique ?",
      whenBad: "Quels leviers pour redresser ?",
    },
  };

  it("returns whenGood for good diagnostic", () => {
    expect(pickSuggestedQuestion(sq, "good")).toBe("Comment maintenir cette dynamique ?");
  });

  it("returns whenBad for warning, danger and neutral", () => {
    expect(pickSuggestedQuestion(sq, "warning")).toBe("Quels leviers pour redresser ?");
    expect(pickSuggestedQuestion(sq, "danger")).toBe("Quels leviers pour redresser ?");
    expect(pickSuggestedQuestion(sq, "neutral")).toBe("Quels leviers pour redresser ?");
  });
});
