/**
 * /api/rewards/* — reward points, prizes, and redemptions.
 *
 * Points are EARNED automatically by hooks in progress/homework/telawa
 * routes (see lib/rewards.ts) and SPENT by redeeming prizes here.
 * Balance = SUM(reward_events.points) - SUM(reward_redemptions.cost).
 *
 * Redemption runs in a transaction under a per-user advisory lock so two
 * simultaneous redeems can't both pass the balance check.
 */
import { Router, type IRouter } from "express";
import { db, rewardEventsTable, rewardPrizesTable, rewardPrizeBucketsTable, rewardRedemptionsTable, rewardRulesTable, type RewardRule } from "@workspace/db";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import {
  GetRewardsSummaryResponse,
  ListRewardPrizesResponse,
  CreateRewardPrizeBody,
  ListRewardPrizesResponseItem,
  UpdateRewardPrizeParams,
  UpdateRewardPrizeBody,
  UpdateRewardPrizeResponse,
  DeleteRewardPrizeParams,
  RedeemRewardPrizeParams,
  RedeemRewardPrizeResponse,
  ListRewardRedemptionsResponse,
  ListRewardHistoryQueryParams,
  ListRewardHistoryResponse,
  ListRewardRulesResponse,
  CreateRewardRuleBody,
  UpdateRewardRuleParams,
  UpdateRewardRuleBody,
  UpdateRewardRuleResponse,
  DeleteRewardRuleParams,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { REWARDS_LOCK_NAMESPACE } from "../lib/reward-history";
import rewardPrizeBucketsRouter from "./reward-prize-buckets";
import {
  METRIC_DEFS,
  METRIC_KEYS,
  evaluateRewardRules,
  ensureRulesSeeded,
  localDayKey,
  metricSupportsPerUnit,
  ruleConditionMet,
  ruleMetricKey,
  syncRewardRules,
  type RewardMetricKey,
} from "../lib/rewards";

const router: IRouter = Router();

router.use(requireAuth);
router.use(rewardPrizeBucketsRouter);

async function computeBalance(userId: string): Promise<{ earned: number; spent: number; balance: number }> {
  const [{ earned }] = await db
    .select({ earned: sql<number>`coalesce(sum(${rewardEventsTable.points}), 0)::int` })
    .from(rewardEventsTable)
    .where(eq(rewardEventsTable.userId, userId));
  const [{ spent }] = await db
    .select({ spent: sql<number>`coalesce(sum(${rewardRedemptionsTable.cost}), 0)::int` })
    .from(rewardRedemptionsTable)
    .where(eq(rewardRedemptionsTable.userId, userId));
  return { earned: Number(earned), spent: Number(spent), balance: Number(earned) - Number(spent) };
}

router.get("/rewards/summary", async (req, res): Promise<void> => {
  const userId = req.userId!;

  // Bring today's rule points up to date (overall metrics such as delayed
  // pages drift with time, not only with user actions).
  await syncRewardRules(userId);

  const { earned, spent, balance } = await computeBalance(userId);

  // Daily earned points for the last 14 local days.
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const since = new Date(todayStart);
  since.setDate(since.getDate() - 13);

  const dailyRows = await db
    .select({
      day: sql<string>`to_char(date_trunc('day', ${rewardEventsTable.earnedAt}), 'YYYY-MM-DD')`,
      points: sql<number>`sum(${rewardEventsTable.points})::int`,
    })
    .from(rewardEventsTable)
    .where(and(eq(rewardEventsTable.userId, userId), gte(rewardEventsTable.earnedAt, since)))
    .groupBy(sql`date_trunc('day', ${rewardEventsTable.earnedAt})`);
  const dailyMap = new Map(dailyRows.map(r => [r.day, Number(r.points)]));

  const dailyPoints: Array<{ date: string; points: number }> = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(todayStart);
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    dailyPoints.push({ date: key, points: dailyMap.get(key) ?? 0 });
  }
  const todayPoints = dailyPoints[dailyPoints.length - 1]?.points ?? 0;
  const bestDayPoints = Math.max(0, ...dailyPoints.map(d => d.points));

  // Earnings breakdown by metric over the last 30 days.
  const breakdownSince = new Date(todayStart);
  breakdownSince.setDate(breakdownSince.getDate() - 29);
  const byMetricRows = await db
    .select({
      metric: rewardEventsTable.metric,
      points: sql<number>`sum(${rewardEventsTable.points})::int`,
    })
    .from(rewardEventsTable)
    .where(and(eq(rewardEventsTable.userId, userId), gte(rewardEventsTable.earnedAt, breakdownSince)))
    .groupBy(rewardEventsTable.metric);

  // Display labels for custom-rule metrics: current rule name, else the
  // most recent label snapshot stored on the ledger.
  const ruleNames = new Map(
    (await db.select({ id: rewardRulesTable.id, name: rewardRulesTable.name })
      .from(rewardRulesTable)
      .where(eq(rewardRulesTable.userId, userId)))
      .map(r => [ruleMetricKey(r.id), r.name]),
  );
  const labelRows = await db
    .selectDistinctOn([rewardEventsTable.metric], { metric: rewardEventsTable.metric, label: rewardEventsTable.label })
    .from(rewardEventsTable)
    .where(and(eq(rewardEventsTable.userId, userId), sql`${rewardEventsTable.label} is not null`))
    .orderBy(rewardEventsTable.metric, desc(rewardEventsTable.earnedAt));
  const snapshotLabels = new Map(labelRows.map(r => [r.metric, r.label]));

  res.json(
    GetRewardsSummaryResponse.parse({
      balance,
      totalEarned: earned,
      totalSpent: spent,
      todayPoints,
      bestDayPoints,
      dailyPoints,
      byMetric: byMetricRows
        .map(r => {
          const label = ruleNames.get(r.metric) ?? snapshotLabels.get(r.metric) ?? undefined;
          return { metric: r.metric, points: Number(r.points), ...(label ? { label } : {}) };
        })
        .sort((a, b) => b.points - a.points),
    }),
  );
});

router.get("/rewards/prizes", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const prizes = await db
    .select()
    .from(rewardPrizesTable)
    .where(eq(rewardPrizesTable.userId, userId))
    .orderBy(rewardPrizesTable.cost, rewardPrizesTable.id);
  res.json(ListRewardPrizesResponse.parse(prizes));
});

router.post("/rewards/prizes", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const parsed = CreateRewardPrizeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { bucketId = null, name, cost } = parsed.data;
  if (!name.trim() || !Number.isSafeInteger(cost) || (bucketId !== null && !Number.isSafeInteger(bucketId))) {
    res.status(400).json({ error: "A name, whole-number cost and valid bucket are required" });
    return;
  }
  const created = await db.transaction(async tx => {
    if (bucketId !== null) {
      const [bucket] = await tx.select({ id: rewardPrizeBucketsTable.id }).from(rewardPrizeBucketsTable)
        .where(and(eq(rewardPrizeBucketsTable.userId, userId), eq(rewardPrizeBucketsTable.id, bucketId))).for("share");
      if (!bucket) return null;
    }
    const [row] = await tx.insert(rewardPrizesTable).values({ userId, name: name.trim(), cost, bucketId }).returning();
    return row;
  });
  if (!created) {
    res.status(400).json({ error: "Bucket not found" });
    return;
  }
  res.status(201).json(ListRewardPrizesResponseItem.parse(created));
});

router.patch("/rewards/prizes/:id", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const params = UpdateRewardPrizeParams.safeParse(req.params);
  const parsed = UpdateRewardPrizeBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: (params.success ? parsed.error?.message : params.error.message) ?? "Invalid request" });
    return;
  }
  const patch: Partial<typeof rewardPrizesTable.$inferInsert> = {};
  if ((parsed.data.name !== undefined && !parsed.data.name.trim()) ||
    (parsed.data.cost !== undefined && !Number.isSafeInteger(parsed.data.cost)) ||
    (parsed.data.bucketId != null && !Number.isSafeInteger(parsed.data.bucketId))) {
    res.status(400).json({ error: "Invalid prize name, cost or bucket" });
    return;
  }
  if (parsed.data.name !== undefined) patch.name = parsed.data.name.trim();
  if (parsed.data.cost !== undefined) patch.cost = parsed.data.cost;
  if (parsed.data.bucketId !== undefined) patch.bucketId = parsed.data.bucketId;
  if (!Object.keys(patch).length) {
    res.status(400).json({ error: "No prize changes provided" });
    return;
  }
  const result = await db.transaction(async tx => {
    if (patch.bucketId != null) {
      const [bucket] = await tx.select({ id: rewardPrizeBucketsTable.id }).from(rewardPrizeBucketsTable)
        .where(and(eq(rewardPrizeBucketsTable.userId, userId), eq(rewardPrizeBucketsTable.id, patch.bucketId))).for("share");
      if (!bucket) return { invalidBucket: true as const };
    }
    const [updated] = await tx.update(rewardPrizesTable).set(patch)
      .where(and(eq(rewardPrizesTable.userId, userId), eq(rewardPrizesTable.id, params.data.id))).returning();
    return { invalidBucket: false as const, updated };
  });
  if (result.invalidBucket) {
    res.status(400).json({ error: "Bucket not found" });
    return;
  }
  const updated = result.updated;
  if (!updated) {
    res.status(404).json({ error: "Prize not found" });
    return;
  }
  res.json(UpdateRewardPrizeResponse.parse(updated));
});

router.delete("/rewards/prizes/:id", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const params = DeleteRewardPrizeParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const deleted = await db
    .delete(rewardPrizesTable)
    .where(and(eq(rewardPrizesTable.userId, userId), eq(rewardPrizesTable.id, params.data.id)))
    .returning();
  if (deleted.length === 0) {
    res.status(404).json({ error: "Prize not found" });
    return;
  }
  res.status(204).send();
});

router.post("/rewards/prizes/:id/redeem", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const params = RedeemRewardPrizeParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const result = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${REWARDS_LOCK_NAMESPACE}::int, hashtext(${userId})::int)`,
    );

    const [prize] = await tx
      .select()
      .from(rewardPrizesTable)
      .where(and(eq(rewardPrizesTable.userId, userId), eq(rewardPrizesTable.id, params.data.id)))
      .limit(1);
    if (!prize) return { status: 404 as const };

    const [{ earned }] = await tx
      .select({ earned: sql<number>`coalesce(sum(${rewardEventsTable.points}), 0)::int` })
      .from(rewardEventsTable)
      .where(eq(rewardEventsTable.userId, userId));
    const [{ spent }] = await tx
      .select({ spent: sql<number>`coalesce(sum(${rewardRedemptionsTable.cost}), 0)::int` })
      .from(rewardRedemptionsTable)
      .where(eq(rewardRedemptionsTable.userId, userId));
    const balance = Number(earned) - Number(spent);
    if (balance < prize.cost) return { status: 400 as const, balance };

    const [redemption] = await tx
      .insert(rewardRedemptionsTable)
      .values({ userId, prizeId: prize.id, prizeName: prize.name, cost: prize.cost })
      .returning();
    return { status: 200 as const, redemption, balance: balance - prize.cost };
  });

  if (result.status === 404) {
    res.status(404).json({ error: "Prize not found" });
    return;
  }
  if (result.status === 400) {
    res.status(400).json({ error: "insufficient_points" });
    return;
  }
  res.json(RedeemRewardPrizeResponse.parse({ redemption: result.redemption, balance: result.balance }));
});

router.get("/rewards/history", async (req, res): Promise<void> => {
  const parsed = ListRewardHistoryQueryParams.safeParse(req.query);
  if (!parsed.success || !Number.isSafeInteger(parsed.data.offset) || !Number.isSafeInteger(parsed.data.limit)) {
    res.status(400).json({ error: "Invalid pagination" });
    return;
  }
  const { offset, limit } = parsed.data;
  const userId = req.userId!;
  await evaluateRewardRules(userId);
  const result = await db.execute(sql`
    select * from (
      select 'earned:' || id as id,
        case when points > 0 then 'earned' else 'adjustment' end as kind,
        points, label, metric, reward_metric as "rewardMetric", historical,
        occurred_at as "occurredAt"
      from reward_history where user_id = ${userId}
      union all
      select 'spent:' || id, 'spent', -cost, prize_name, 'prize', null, false, redeemed_at
      from reward_redemptions where user_id = ${userId}
    ) entries
    order by "occurredAt" desc, id desc limit ${limit + 1} offset ${offset}
  `);
  res.json(ListRewardHistoryResponse.parse({
    items: result.rows.slice(0, limit).map(row => ({
      ...row, occurredAt: new Date(row.occurredAt as string).toISOString(),
    })),
    hasMore: result.rows.length > limit,
  }));
});

router.get("/rewards/redemptions", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const rows = await db
    .select()
    .from(rewardRedemptionsTable)
    .where(eq(rewardRedemptionsTable.userId, userId))
    .orderBy(desc(rewardRedemptionsTable.redeemedAt))
    .limit(50);
  res.json(ListRewardRedemptionsResponse.parse(rows));
});

// ---------------------------------------------------------------------------
// Earning rules
// ---------------------------------------------------------------------------

function serializeRule(r: RewardRule) {
  return {
    id: r.id,
    ...(r.name ? { name: r.name } : {}),
    kind: r.kind,
    metric: r.metric,
    comparator: r.comparator,
    target: r.target,
    points: r.points,
    frequency: r.frequency,
    enabled: r.enabled,
  };
}

type RuleShape = Pick<RewardRule, "kind" | "metric" | "comparator" | "target" | "frequency">;

/** Normalise + validate a full rule shape; returns an error string when invalid. */
function normaliseRule(rule: RuleShape): { ok: true; rule: RuleShape } | { ok: false; error: string } {
  const def = METRIC_DEFS[rule.metric as RewardMetricKey];
  if (!def) return { ok: false, error: "Unknown metric" };
  if (rule.kind === "perUnit") {
    if (!metricSupportsPerUnit(rule.metric as RewardMetricKey)) {
      return { ok: false, error: "Per-unit rules need a daily count metric" };
    }
    return { ok: true, rule: { ...rule, comparator: "gte", target: 0, frequency: "daily" } };
  }
  if (def.valueType === "boolean") {
    return { ok: true, rule: { ...rule, comparator: "gte", target: 1 } };
  }
  if (def.valueType === "percent" && rule.target > 100) {
    return { ok: false, error: "Percentage target must be between 0 and 100" };
  }
  return { ok: true, rule };
}

router.get("/rewards/rules", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const { rules, metrics } = await evaluateRewardRules(userId, { allMetrics: true });

  const dayRef = `d:${localDayKey()}`;
  const events = await db
    .select({
      metric: rewardEventsTable.metric,
      total: sql<number>`sum(${rewardEventsTable.points})::int`,
      today: sql<number>`coalesce(sum(${rewardEventsTable.points}) filter (where ${rewardEventsTable.sourceRef} = ${dayRef} or (${rewardEventsTable.sourceRef} = 'once' and ${rewardEventsTable.earnedAt} >= date_trunc('day', now()))), 0)::int`,
      once: sql<number>`count(*) filter (where ${rewardEventsTable.sourceRef} = 'once')::int`,
    })
    .from(rewardEventsTable)
    .where(and(eq(rewardEventsTable.userId, userId), sql`${rewardEventsTable.metric} like 'rule:%'`))
    .groupBy(rewardEventsTable.metric);
  const byMetric = new Map(events.map(e => [e.metric, e]));

  res.json(
    ListRewardRulesResponse.parse({
      rules: rules.map(r => {
        const value = metrics[r.metric as RewardMetricKey] ?? 0;
        const ev = byMetric.get(ruleMetricKey(r.id));
        return {
          ...serializeRule(r),
          currentValue: value,
          met: r.kind === "threshold" ? ruleConditionMet(r, value) : false,
          pointsToday: Number(ev?.today ?? 0),
          pointsTotal: Number(ev?.total ?? 0),
          achieved: r.frequency === "once" && Number(ev?.once ?? 0) > 0,
        };
      }),
      metrics: METRIC_KEYS.map(key => ({
        key,
        scope: METRIC_DEFS[key].scope,
        valueType: METRIC_DEFS[key].valueType,
        value: metrics[key],
      })),
    }),
  );
});

router.post("/rewards/rules", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const parsed = CreateRewardRuleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const norm = normaliseRule({
    kind: parsed.data.kind,
    metric: parsed.data.metric,
    comparator: parsed.data.comparator ?? "gte",
    target: parsed.data.target ?? 0,
    frequency: parsed.data.frequency ?? "daily",
  });
  if (!norm.ok) {
    res.status(400).json({ error: norm.error });
    return;
  }
  // Seed legacy defaults first so a brand-new user's first custom rule
  // doesn't suppress the conversion of their existing point settings.
  await ensureRulesSeeded(userId);
  const [created] = await db
    .insert(rewardRulesTable)
    .values({
      userId,
      name: parsed.data.name?.trim() || null,
      points: parsed.data.points,
      enabled: parsed.data.enabled ?? true,
      ...norm.rule,
    })
    .returning();
  await syncRewardRules(userId);
  res.status(201).json(UpdateRewardRuleResponse.parse(serializeRule(created)));
});

router.patch("/rewards/rules/:id", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const params = UpdateRewardRuleParams.safeParse(req.params);
  const parsed = UpdateRewardRuleBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: (params.success ? parsed.error?.message : params.error.message) ?? "Invalid request" });
    return;
  }
  const [existing] = await db
    .select()
    .from(rewardRulesTable)
    .where(and(eq(rewardRulesTable.userId, userId), eq(rewardRulesTable.id, params.data.id)))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Rule not found" });
    return;
  }
  const norm = normaliseRule({
    kind: parsed.data.kind ?? existing.kind,
    metric: parsed.data.metric ?? existing.metric,
    comparator: parsed.data.comparator ?? existing.comparator,
    target: parsed.data.target ?? existing.target,
    frequency: parsed.data.frequency ?? existing.frequency,
  });
  if (!norm.ok) {
    res.status(400).json({ error: norm.error });
    return;
  }
  const patch: Partial<typeof rewardRulesTable.$inferInsert> = { ...norm.rule };
  if (parsed.data.name !== undefined) patch.name = parsed.data.name.trim() || null;
  if (parsed.data.points !== undefined) patch.points = parsed.data.points;
  if (parsed.data.enabled !== undefined) patch.enabled = parsed.data.enabled;

  // Switching between daily and one-time accounting would leave today's
  // event under the wrong sourceRef — clear today's daily event first.
  if (existing.frequency !== norm.rule.frequency || existing.kind !== norm.rule.kind || existing.metric !== norm.rule.metric) {
    await db
      .delete(rewardEventsTable)
      .where(
        and(
          eq(rewardEventsTable.userId, userId),
          eq(rewardEventsTable.metric, ruleMetricKey(existing.id)),
          eq(rewardEventsTable.sourceRef, `d:${localDayKey()}`),
        ),
      );
  }

  const [updated] = await db
    .update(rewardRulesTable)
    .set(patch)
    .where(and(eq(rewardRulesTable.userId, userId), eq(rewardRulesTable.id, existing.id)))
    .returning();
  await syncRewardRules(userId);
  res.json(UpdateRewardRuleResponse.parse(serializeRule(updated)));
});

router.delete("/rewards/rules/:id", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const params = DeleteRewardRuleParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  // Points already earned by the rule stay in the ledger (balance doesn't
  // drop); only future evaluation stops.
  const deleted = await db
    .delete(rewardRulesTable)
    .where(and(eq(rewardRulesTable.userId, userId), eq(rewardRulesTable.id, params.data.id)))
    .returning();
  if (deleted.length === 0) {
    res.status(404).json({ error: "Rule not found" });
    return;
  }
  res.status(204).send();
});

export default router;
