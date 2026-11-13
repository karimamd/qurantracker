import { db, rewardEventsTable, rewardHistoryTable, rewardRulesTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export const REWARDS_LOCK_NAMESPACE = 0x72_77_64_73;

/**
 * Reconcile signed history with the balance ledger under the rewards lock.
 * Existing daily totals become explicitly historical entries; subsequent
 * increments and reductions each get their own row. No balance is changed.
 */
export async function reconcileRewardHistory(tx: Transaction, userId: string, existing = false) {
  const events = await tx.select().from(rewardEventsTable).where(eq(rewardEventsTable.userId, userId));
  const totals = await tx.select({
      metric: rewardHistoryTable.metric,
      sourceRef: rewardHistoryTable.sourceRef,
      points: sql<number>`sum(${rewardHistoryTable.points})::int`,
      label: sql<string | null>`(array_agg(${rewardHistoryTable.label} order by ${rewardHistoryTable.id} desc))[1]`,
      rewardMetric: sql<string | null>`(array_agg(${rewardHistoryTable.rewardMetric} order by ${rewardHistoryTable.id} desc))[1]`,
    }).from(rewardHistoryTable).where(eq(rewardHistoryTable.userId, userId))
      .groupBy(rewardHistoryTable.metric, rewardHistoryTable.sourceRef);
  const rules = await tx.select().from(rewardRulesTable).where(eq(rewardRulesTable.userId, userId));
  const key = (metric: string, sourceRef: string) => JSON.stringify([metric, sourceRef]);
  const previous = new Map(totals.map(row => [key(row.metric, row.sourceRef), row]));
  const current = new Map(events.map(row => [key(row.metric, row.sourceRef), row]));
  const ruleMap = new Map(rules.map(rule => [`rule:${rule.id}`, rule]));
  const entries: (typeof rewardHistoryTable.$inferInsert)[] = [];
  for (const k of new Set([...previous.keys(), ...current.keys()])) {
    const before = previous.get(k);
    const after = current.get(k);
    const delta = (after?.points ?? 0) - Number(before?.points ?? 0);
    if (!delta) continue;
    const metric = after?.metric ?? before!.metric;
    const rule = ruleMap.get(metric);
    const historical = existing && !before;
    entries.push({
      userId, metric, sourceRef: after?.sourceRef ?? before!.sourceRef,
      label: after?.label ?? rule?.name ?? before?.label ?? null,
      rewardMetric: rule?.metric ?? before?.rewardMetric ?? null,
      points: delta, historical,
      occurredAt: historical ? after!.earnedAt : new Date(),
    });
  }
  if (entries.length) await tx.insert(rewardHistoryTable).values(entries);
}
