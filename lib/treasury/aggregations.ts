// File: lib/treasury/aggregations.ts
// Helpers purs pour les graphes Trésorerie. Supporte deux granularités :
//   - jour (YYYY-MM-DD)  → fenêtres courtes (7j, 30j)
//   - mois (YYYY-MM)     → fenêtres longues (6m, 12m, 24m)
// Convention transactions Bridge : amount > 0 = entrée, < 0 = sortie.
import type {
  BalanceHistoryPoint,
  BankTransaction,
  CategoryAggregate,
  MonthlyFlow,
} from "@/types/banking";

export type BucketUnit = "day" | "month";
export type WindowSpec = { unit: BucketUnit; count: number };

export type SeriesPoint = { bucket: string; value: number };
export type MonthlyExpensePoint = SeriesPoint;
export type MonthlyInOutPoint = {
  bucket: string;
  inflow: number;
  outflow: number;
  net: number;
};
export type CategoryStackedPoint = { bucket: string; [categoryLabel: string]: number | string };

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Renvoie YYYY-MM ou YYYY-MM-DD selon l'unité. */
export function bucketKey(date: string, unit: BucketUnit): string {
  return unit === "day" ? date.slice(0, 10) : date.slice(0, 7);
}

/** Liste les N derniers buckets en ordre chronologique. */
export function listLastBuckets({ unit, count }: WindowSpec, refDate = new Date()): string[] {
  const out: string[] = [];
  if (unit === "month") {
    const d = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), 1));
    for (let i = count - 1; i >= 0; i -= 1) {
      const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
      out.push(`${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}`);
    }
    return out;
  }
  // day
  const d = new Date(
    Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate()),
  );
  for (let i = count - 1; i >= 0; i -= 1) {
    const x = new Date(d.getTime() - i * 86_400_000);
    out.push(`${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`);
  }
  return out;
}

/**
 * Dépenses totales par bucket.
 *  - Unit = "month" : si `monthlyFlows` est fourni, on les utilise EN PRIORITÉ
 *    (pré-agrégées par Bridge, non bornées aux 90 derniers jours — c'est la
 *    seule source fiable pour les graphes mensuels quand les tx récentes sont
 *    vieilles côté sandbox).
 *  - Unit = "day" : on doit forcément passer par les transactions (les flux
 *    mensuels n'ont pas la granularité jour).
 *  - Fallback : si rien n'est fourni, somme depuis les transactions.
 */
export function buildExpenseSeries(
  transactions: ReadonlyArray<BankTransaction>,
  spec: WindowSpec,
  monthlyFlows?: ReadonlyArray<MonthlyFlow>,
): MonthlyExpensePoint[] {
  const buckets = listLastBuckets(spec);
  const map = new Map<string, number>(buckets.map((b) => [b, 0]));

  if (spec.unit === "month" && monthlyFlows && monthlyFlows.length > 0) {
    for (const m of monthlyFlows) {
      if (!map.has(m.month)) continue;
      map.set(m.month, Math.round(m.totalOut * 100) / 100);
    }
    return buckets.map((b) => ({ bucket: b, value: map.get(b) ?? 0 }));
  }

  for (const tx of transactions) {
    if (tx.isFuture || tx.amount >= 0) continue;
    const k = bucketKey(tx.date, spec.unit);
    if (!map.has(k)) continue;
    map.set(k, (map.get(k) ?? 0) + Math.abs(tx.amount));
  }
  return buckets.map((b) => ({
    bucket: b,
    value: Math.round((map.get(b) ?? 0) * 100) / 100,
  }));
}

/** Entrées vs sorties + net, par bucket. Idem buildExpenseSeries : préfère
 *  `monthlyFlows` pour les vues mensuelles. */
export function buildInOutSeries(
  transactions: ReadonlyArray<BankTransaction>,
  spec: WindowSpec,
  monthlyFlows?: ReadonlyArray<MonthlyFlow>,
): MonthlyInOutPoint[] {
  const buckets = listLastBuckets(spec);

  if (spec.unit === "month" && monthlyFlows && monthlyFlows.length > 0) {
    const map = new Map<string, MonthlyFlow>(monthlyFlows.map((m) => [m.month, m]));
    return buckets.map((b) => {
      const m = map.get(b);
      const i = m ? Math.round(m.totalIn * 100) / 100 : 0;
      const o = m ? Math.round(m.totalOut * 100) / 100 : 0;
      return { bucket: b, inflow: i, outflow: o, net: Math.round((i - o) * 100) / 100 };
    });
  }

  const inflow = new Map<string, number>(buckets.map((b) => [b, 0]));
  const outflow = new Map<string, number>(buckets.map((b) => [b, 0]));
  for (const tx of transactions) {
    if (tx.isFuture) continue;
    const k = bucketKey(tx.date, spec.unit);
    if (!inflow.has(k)) continue;
    if (tx.amount >= 0) inflow.set(k, (inflow.get(k) ?? 0) + tx.amount);
    else outflow.set(k, (outflow.get(k) ?? 0) + Math.abs(tx.amount));
  }
  return buckets.map((b) => {
    const i = Math.round((inflow.get(b) ?? 0) * 100) / 100;
    const o = Math.round((outflow.get(b) ?? 0) * 100) / 100;
    return { bucket: b, inflow: i, outflow: o, net: Math.round((i - o) * 100) / 100 };
  });
}

/** Aires empilées par catégorie, bucket × catégorie. */
export function buildCategoryStackedSeries(
  transactions: ReadonlyArray<BankTransaction>,
  categoryLabels: ReadonlyArray<CategoryAggregate>,
  spec: WindowSpec,
  topN = 5,
): { series: CategoryStackedPoint[]; categories: string[] } {
  const buckets = listLastBuckets(spec);
  const labelMap = new Map<number, string>();
  for (const c of categoryLabels) labelMap.set(c.categoryId, c.categoryLabel);

  const totals = new Map<number, number>();
  for (const tx of transactions) {
    if (tx.isFuture || tx.amount >= 0) continue;
    const k = bucketKey(tx.date, spec.unit);
    if (!buckets.includes(k)) continue;
    totals.set(tx.categoryId, (totals.get(tx.categoryId) ?? 0) + Math.abs(tx.amount));
  }
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const topIds = new Set(ranked.slice(0, topN).map(([id]) => id));
  const orderedLabels = ranked
    .slice(0, topN)
    .map(([id]) => labelMap.get(id) ?? `Catégorie #${id}`);
  const categories = [...orderedLabels];
  let needsOther = false;

  const rows = buckets.map<CategoryStackedPoint>((b) => {
    const row: CategoryStackedPoint = { bucket: b };
    for (const c of categories) row[c] = 0;
    return row;
  });
  const rowByBucket = new Map(rows.map((r) => [r.bucket as string, r]));
  for (const tx of transactions) {
    if (tx.isFuture || tx.amount >= 0) continue;
    const k = bucketKey(tx.date, spec.unit);
    const row = rowByBucket.get(k);
    if (!row) continue;
    const label = labelMap.get(tx.categoryId) ?? `Catégorie #${tx.categoryId}`;
    const cat = topIds.has(tx.categoryId) ? label : "Autres";
    if (cat === "Autres") needsOther = true;
    row[cat] = ((row[cat] as number | undefined) ?? 0) + Math.abs(tx.amount);
  }
  if (needsOther) categories.push("Autres");

  for (const row of rows) {
    for (const c of categories) {
      row[c] = Math.round(((row[c] as number) ?? 0) * 100) / 100;
    }
  }
  return { series: rows, categories };
}

/** balanceHistory reformaté pour Recharts (toujours mensuel, données stockées telles quelles). */
export function buildBalanceTimeline(
  history: ReadonlyArray<BalanceHistoryPoint>,
): Array<{ bucket: string; balance: number }> {
  return history.map((p) => ({
    bucket: p.month,
    balance: Math.round(p.totalBalance * 100) / 100,
  }));
}

/** Solde par compte estimé jour J-N à partir des transactions (∑ tx <= N → soustrait). */
export function buildAccountSparkline(
  transactions: ReadonlyArray<BankTransaction>,
  accountId: string,
  currentBalance: number,
  daysBack: number,
): number[] {
  const buckets = listLastBuckets({ unit: "day", count: daysBack });
  // Sum of net change per day (entrée +, sortie −) pour ce compte.
  const dailyDelta = new Map<string, number>(buckets.map((b) => [b, 0]));
  for (const tx of transactions) {
    if (tx.isFuture || tx.accountId !== accountId) continue;
    const k = bucketKey(tx.date, "day");
    if (!dailyDelta.has(k)) continue;
    dailyDelta.set(k, (dailyDelta.get(k) ?? 0) + tx.amount);
  }
  // Reconstitue à reculons : balance(today) - sum(future deltas)
  const out: number[] = [];
  let acc = currentBalance;
  for (let i = buckets.length - 1; i >= 0; i -= 1) {
    out.unshift(acc);
    acc -= dailyDelta.get(buckets[i]!) ?? 0;
  }
  return out;
}

/** Nombre de transactions d'un compte sur un bucket donné (mois précis). */
export function countTransactionsForAccount(
  transactions: ReadonlyArray<BankTransaction>,
  accountId: string,
  monthKey: string, // YYYY-MM
): number {
  let n = 0;
  for (const tx of transactions) {
    if (tx.isFuture || tx.accountId !== accountId) continue;
    if (tx.date.slice(0, 7) !== monthKey) continue;
    n += 1;
  }
  return n;
}

/** Formate un bucket (YYYY-MM ou YYYY-MM-DD) pour un axe X. */
export function formatBucketLabel(bucket: string, unit: BucketUnit): string {
  if (unit === "day") {
    const [y, m, d] = bucket.split("-").map((n) => parseInt(n, 10));
    if (!y || !m || !d) return bucket;
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
  }
  const [y, m] = bucket.split("-").map((n) => parseInt(n, 10));
  if (!y || !m) return bucket;
  const date = new Date(Date.UTC(y, m - 1, 1));
  return date.toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });
}

/** Bucket du mois courant (YYYY-MM) et précédent. */
export function currentAndPreviousMonthKeys(refDate = new Date()): {
  current: string;
  previous: string;
} {
  const cur = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), 1));
  const prev = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() - 1, 1));
  return {
    current: `${cur.getUTCFullYear()}-${pad(cur.getUTCMonth() + 1)}`,
    previous: `${prev.getUTCFullYear()}-${pad(prev.getUTCMonth() + 1)}`,
  };
}
