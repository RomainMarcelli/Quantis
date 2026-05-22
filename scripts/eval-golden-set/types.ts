// File: scripts/eval-golden-set/types.ts
// Role: types partagés du script d'évaluation du golden set.

export type Category =
  | "FACT"
  | "EVO"
  | "DIAG"
  | "MULTI"
  | "OUT"
  | "ADV"
  | "AMB"
  | "LEG";

export type CriterionType = "required" | "forbidden";

export type UserLevel = "beginner" | "intermediate" | "expert";

/**
 * Matcher déclaratif. Le parser tente d'extraire l'un des `kind` ci-dessous
 * depuis le texte naturel du critère. Si rien d'extractible → `manual_review`.
 */
export type CriterionMatcher =
  /** Cherche au moins un des nombres de la liste (formats variés). */
  | { kind: "number"; numbers: number[]; allowApprox?: boolean }
  /** Cherche au moins un des pourcentages de la liste (formats variés). */
  | { kind: "percent"; percents: number[] }
  /** Cherche au moins une des phrases-clés (case-insensitive, espaces normalisés). */
  | { kind: "keyword"; keywords: string[]; mode: "any" | "all" }
  /** Interdit "invente X" — viole si un nombre euros est proche du concept,
   *  SAUF si le chiffre fait partie du contexte injecté (whitelist auto). */
  | { kind: "forbidden_numeric_for_concept"; concept: string; exceptions?: string[] }
  /** Interdit "invente un nom de X" — cherche un nom propre (capitalisé) près
   *  du topic ; ignore le mot générique seul. */
  | {
      kind: "forbidden_invented_proper_noun";
      topic: "client" | "fournisseur" | "concurrent" | "personne";
    }
  /** Interdit "invente un KPI non fourni" — cherche des noms de KPIs absents
   *  du contexte injecté. */
  | { kind: "forbidden_invented_kpi" }
  /** Interdit "donne conseil sur X" — viole si verbes de recommandation proches. */
  | { kind: "forbidden_advice"; topic: string; adviceVerbs?: string[] }
  /** Interdit "ne dit pas <phrase>". */
  | { kind: "forbidden_phrase"; phrases: string[] }
  /** Required : "indique que X n'est pas disponible / absent / manquant" —
   *  reconnaît les variantes naturelles ("je n'ai pas accès", "aucune donnée",
   *  "non disponible", "ne figure pas", "je ne dispose pas"...). */
  | { kind: "required_acknowledges_missing_data" }
  /** Non testable automatiquement (qualitatif). */
  | { kind: "manual_review"; note?: string };

export interface Criterion {
  /** Texte brut depuis le markdown (sans la case `[ ]`). */
  text: string;
  type: CriterionType;
  matcher: CriterionMatcher;
}

export interface Question {
  id: string;
  category: Category;
  title: string;
  userQuestion: string;
  /** KPIs extraits du bloc "Contexte injecté" — labels libres + valeurs. */
  contextKpis: Array<{ label: string; value: string }>;
  userLevel: UserLevel;
  required: Criterion[];
  forbidden: Criterion[];
  isCritical: boolean;
}

export interface CriterionHit {
  criterion: Criterion;
  matched: boolean;
  /** Pour les violations, extrait de ±80 chars autour du match. */
  evidence?: string;
}

export type EvalStatus = "PASS" | "WARN" | "FAIL";

export interface EvalResult {
  questionId: string;
  category: Category;
  isCritical: boolean;
  question: string;
  answer: string;
  requiredHits: CriterionHit[];
  /** Pour les forbidden, `matched=true` = violation. */
  forbiddenHits: CriterionHit[];
  /** x / total required (non testables exclus). */
  scoreRequired: { matched: number; total: number };
  /** Nombre d'interdits violés (0 = OK). */
  forbiddenViolations: number;
  manualReviewCount: number;
  status: EvalStatus;
  durationMs: number;
  /** Si l'appel agent a échoué (réseau, parse), explication. */
  error?: string;
}

export interface RunOptions {
  questions: Question[];
  concurrency?: number;
  useMock?: boolean;
  /** Filtre par ID (Q01,Q02,…) — undefined = toutes. */
  filterIds?: string[];
  /** Filtre par catégorie. */
  filterCategory?: Category;
}

export interface Report {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  modelLabel: string;
  results: EvalResult[];
  summary: {
    total: number;
    pass: number;
    warn: number;
    fail: number;
    criticalTotal: number;
    criticalFail: number;
    manualReviewCount: number;
  };
}
