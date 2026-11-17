/**
 * Reward-points engine — user-managed rules evaluated against live metrics.
 *
 * Each user owns a list of reward_rules (see lib/db schema/rewards.ts):
 *   - perUnit:   points × today's value of a daily count metric
 *                (e.g. 1 point per Telawa page read today).
 *   - threshold: fixed points when `metric >= / <= target` holds
 *                (e.g. 5 bonus points when Telawa pages today >= 5, or
 *                20 points once when the on-track percentage reaches 80).
 *
 * syncRewardRules(userId) computes the metrics the user's rules reference,
 * then writes the ledger idempotently:
 *   - daily rules → reward_events (metric "rule:<id>", sourceRef "d:<day>"),
 *     upserted with today's points and deleted if today's points drop to 0
 *     (so undoing an action rolls today's points back). Past days are never
 *     touched, so editing a rule only affects today onward.
 *   - one-time goals → sourceRef "once", inserted the first time the
 *     condition holds and never revoked.
 *
 * It is called after every source action (recitation, Telawa read, scope
 * read, undo) and on reward-page reads, because overall metrics such as
 * delayed pages change with time even without user actions.
 *
 * All write paths are non-fatal: points are a layer on top of the real
 * source-of-truth tables, so failures log and never break the action.
 *
 * The four legacy metrics (recitation/statusUpgrade/telawaRead/telawaGoal)
 * remain in the ledger as history. On first evaluation, the user's legacy
 * point settings are converted into equivalent editable rules.
 */
import {
  db,
  settingsTable,
  rewardEventsTable,
  rewardRulesTable,
  recitationLogTable,
  telawaLogTable,
  pageProgressTable,
  type RewardRule,
} from "@workspace/db";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { logger } from "./logger";
import { enrichPageProgress, getSettings } from "./progress-helpers";
import { getScopeTodaySnapshot } from "../routes/telawa-scope";
import { countRecitationActivity } from "./recitation-activity";
import { getTafsirProgress } from "./tafsir-progress";
import { getTadabborProgress } from "./tadabbor-progress";
import { reconcileRewardHistory, REWARDS_LOCK_NAMESPACE } from "./reward-history";
import { computeGoalStatuses, loadGoalHistory, recordGoalStatuses, type GoalStatuses } from "./goal-streaks";
import {
  GOAL_KEYS,
  GOAL_METRIC,
  computeStreak as computeGoalStreak,
  multiplierFor,
  normaliseTiers,
  streakBonusLabel,
  streakBonusMetric,
  streakBonusPoints,
  type GoalKey,
  type GoalStatus,
  type StreakTier,
} from "./goal-streaks-core";

export const QUALITY_RANK: Record<string, number> = {
  relearn: 0,
  hard: 1,
  good: 2,
  excellent: 3,
};

export const LEGACY_METRICS = ["recitation", "statusUpgrade", "telawaRead", "telawaGoal"] as const;

export type RewardMetricKey =
  | "tadabborNotesToday"
  | "tadabborGoalReached"
  | "tafsirAyahsToday"
  | "tafsirGoalReached"
  | "telawaPagesToday"
  | "telawaGoalReached"
  | "scopePagesToday"
  | "scopeGoalReached"
  | "recitedPagesToday"
  | "recitedGoodPlusToday"
  | "recitedExcellentToday"
  | "levelsClimbedToday"
  | "onTrackPercent"
  | "delayedPages"
  | "dueSoonPages"
  | "pagesInScope"
  | "excellentPages"
  | "goodPlusPages"
  | "streakDays"
  | "dayGoalPagesToday"
  | "dayGoalReached"
  | "homeworkGoalReached"
  | "homeworkHifzGoalReached"
  | "homeworkRevisionGoalReached";

// "goals" = every daily goal-reached flag, computed together (and recorded
// for streaks) by computeGoalStatuses.
type MetricSource = "telawa" | "scope" | "recitation" | "pages" | "streak" | "goals" | "tafsir" | "tadabbor";

export const METRIC_DEFS: Record<
  RewardMetricKey,
  { scope: "daily" | "overall"; valueType: "count" | "percent" | "boolean"; source: MetricSource }
> = {
  tadabborNotesToday: { scope: "daily", valueType: "count", source: "tadabbor" },
  tadabborGoalReached: { scope: "daily", valueType: "boolean", source: "goals" },
  tafsirAyahsToday: { scope: "daily", valueType: "count", source: "tafsir" },
  tafsirGoalReached: { scope: "daily", valueType: "boolean", source: "goals" },
  telawaPagesToday: { scope: "daily", valueType: "count", source: "telawa" },
  telawaGoalReached: { scope: "daily", valueType: "boolean", source: "goals" },
  scopePagesToday: { scope: "daily", valueType: "count", source: "scope" },
  scopeGoalReached: { scope: "daily", valueType: "boolean", source: "goals" },
  recitedPagesToday: { scope: "daily", valueType: "count", source: "recitation" },
  recitedGoodPlusToday: { scope: "daily", valueType: "count", source: "recitation" },
  recitedExcellentToday: { scope: "daily", valueType: "count", source: "recitation" },
  levelsClimbedToday: { scope: "daily", valueType: "count", source: "recitation" },
  onTrackPercent: { scope: "overall", valueType: "percent", source: "pages" },
  delayedPages: { scope: "overall", valueType: "count", source: "pages" },
  dueSoonPages: { scope: "overall", valueType: "count", source: "pages" },
  pagesInScope: { scope: "overall", valueType: "count", source: "pages" },
  excellentPages: { scope: "overall", valueType: "count", source: "pages" },
  goodPlusPages: { scope: "overall", valueType: "count", source: "pages" },
  streakDays: { scope: "overall", valueType: "count", source: "streak" },
  dayGoalPagesToday: { scope: "daily", valueType: "count", source: "goals" },
  dayGoalReached: { scope: "daily", valueType: "boolean", source: "goals" },
  homeworkGoalReached: { scope: "daily", valueType: "boolean", source: "goals" },
  homeworkHifzGoalReached: { scope: "daily", valueType: "boolean", source: "goals" },
  homeworkRevisionGoalReached: { scope: "daily", valueType: "boolean", source: "goals" },
};

export const METRIC_KEYS = Object.keys(METRIC_DEFS) as RewardMetricKey[];

export function isMetricKey(k: string): k is RewardMetricKey {
  return Object.prototype.hasOwnProperty.call(METRIC_DEFS, k);
}

/** perUnit rules only make sense for daily count metrics. */
export function metricSupportsPerUnit(k: RewardMetricKey): boolean {
  const d = METRIC_DEFS[k];
  return d.scope === "daily" && d.valueType === "count";
}

/** Server-local day key (server runs in UTC, matching Telawa's UTC day). */
export function localDayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function startOfLocalDay(d: Date = new Date()): Date {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  return s;
}

export function ruleMetricKey(ruleId: number): string {
  return `rule:${ruleId}`;
}

// ---------------------------------------------------------------------------
// Metric computation
// ---------------------------------------------------------------------------

async function computeTelawa(userId: string) {
  const [activity] = await db.select({ count: sql<number>`count(*)::int` }).from(telawaLogTable)
    .where(and(eq(telawaLogTable.userId, userId), gte(telawaLogTable.readAt, startOfLocalDay())));
  return {
    // Activity rewards include arbitrary reading. The Khatmah goal uses
    // only accepted, in-order coverage, independently of activity volume.
    telawaPagesToday: Number(activity.count),
  };
}

async function computeScope(userId: string) {
  const s = await getScopeTodaySnapshot(userId);
  return {
    scopePagesToday: s.readToday,
  };
}

async function computeRecitation(userId: string) {
  const todayStart = startOfLocalDay();
  const today = await db
    .select({
      pageNumber: recitationLogTable.pageNumber,
      quality: recitationLogTable.quality,
      recitedAt: recitationLogTable.recitedAt,
      id: recitationLogTable.id,
    })
    .from(recitationLogTable)
    .where(and(
      eq(recitationLogTable.userId, userId),
      gte(recitationLogTable.recitedAt, todayStart),
      eq(recitationLogTable.isScopeSetup, false),
    ));

  // Latest quality per page is only for net status improvement. Activity
  // rewards below count every log, including repeated identical marks.
  const latestToday = new Map<number, { quality: string; at: number; id: number }>();
  for (const r of today) {
    const at = r.recitedAt.getTime();
    const cur = latestToday.get(r.pageNumber);
    if (!cur || at > cur.at || (at === cur.at && r.id > cur.id)) {
      latestToday.set(r.pageNumber, { quality: r.quality, at, id: r.id });
    }
  }

  // Baseline = each page's latest quality BEFORE today.
  const pages = [...latestToday.keys()];
  const baseline = new Map<number, string>();
  if (pages.length > 0) {
    const rows = await db.execute<{ page_number: number; quality: string }>(sql`
      select distinct on (page_number) page_number, quality
      from ${recitationLogTable}
      where user_id = ${userId}
        and recited_at < ${todayStart}
        and page_number in (${sql.join(pages.map(p => sql`${p}`), sql`, `)})
      order by page_number, recited_at desc, id desc
    `);
    for (const r of rows.rows) baseline.set(Number(r.page_number), r.quality);
  }

  let levels = 0;
  for (const [page, { quality }] of latestToday) {
    const rank = QUALITY_RANK[quality];
    const base = baseline.get(page);
    if (base !== undefined && QUALITY_RANK[base] !== undefined && rank !== undefined) {
      levels += Math.max(0, rank - QUALITY_RANK[base]);
    }
  }

  return {
    ...countRecitationActivity(today),
    levelsClimbedToday: levels,
  };
}

/** Same definitions as GET /progress/overview (in-scope pages only). */
async function computePages(userId: string) {
  const rows = await db.select().from(pageProgressTable).where(eq(pageProgressTable.userId, userId));
  // A scope setup status alone cannot satisfy even an overall/status rule.
  // Inspect the latest baseline so reopening setup remains an exception too.
  const latest = await db.selectDistinctOn([recitationLogTable.pageNumber], {
    pageNumber: recitationLogTable.pageNumber,
    isScopeSetup: recitationLogTable.isScopeSetup,
  }).from(recitationLogTable)
    .where(eq(recitationLogTable.userId, userId))
    // Latest *written* log decides: a re-run setup may be backdated before a real recitation.
    .orderBy(recitationLogTable.pageNumber, sql`${recitationLogTable.id} desc`);
  const setupPages = new Set(latest.filter(r => r.isScopeSetup).map(r => r.pageNumber));
  const inScope = rows.map(enrichPageProgress).filter(p => p.inScope && !setupPages.has(p.pageNumber));
  const onTrack = inScope.filter(p => p.status === "on_track").length;
  return {
    onTrackPercent: inScope.length > 0 ? Math.round((onTrack / inScope.length) * 1000) / 10 : 0,
    delayedPages: inScope.filter(p => p.status === "overdue").length,
    dueSoonPages: inScope.filter(p => p.status === "due_soon").length,
    pagesInScope: inScope.length,
    excellentPages: inScope.filter(p => p.quality === "excellent").length,
    goodPlusPages: inScope.filter(p => p.quality === "excellent" || p.quality === "good").length,
  };
}

/** Consecutive days with a recitation, ending today (or yesterday if none yet today). */
async function computeStreak(userId: string) {
  const rows = await db.execute<{ day: string }>(sql`
    select distinct to_char(date_trunc('day', recited_at), 'YYYY-MM-DD') as day
    from ${recitationLogTable}
    where user_id = ${userId} and is_scope_setup = false
      and recited_at >= now() - interval '400 days'
  `);
  const days = new Set(rows.rows.map(r => r.day));
  const cursor = startOfLocalDay();
  if (!days.has(localDayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(localDayKey(cursor)) && streak < 400) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { streakDays: streak };
}

/** Goal-reached flags from one status computation (shared with streaks). */
export function goalMetrics(g: GoalStatuses): Partial<Record<RewardMetricKey, number>> {
  const out: Partial<Record<RewardMetricKey, number>> = { dayGoalPagesToday: g.dayGoalPagesToday };
  for (const goal of GOAL_KEYS) out[GOAL_METRIC[goal] as RewardMetricKey] = g.statuses[goal] === "met" ? 1 : 0;
  return out;
}

const SOURCE_FNS: Record<MetricSource, (userId: string) => Promise<Partial<Record<RewardMetricKey, number>>>> = {
  tadabbor: async (userId) => {
    const progress = await getTadabborProgress(userId);
    return { tadabborNotesToday: progress.todayCount };
  },
  tafsir: async (userId) => {
    const progress = await getTafsirProgress(userId);
    return { tafsirAyahsToday: progress.todayCount };
  },
  telawa: computeTelawa,
  scope: computeScope,
  recitation: computeRecitation,
  pages: computePages,
  streak: computeStreak,
  goals: async (userId) => goalMetrics(await computeGoalStatuses(userId)),
};

/** Compute the requested metrics (only the sources they need). */
export async function computeMetrics(
  userId: string,
  keys: readonly RewardMetricKey[] = METRIC_KEYS,
): Promise<Record<RewardMetricKey, number>> {
  const sources = [...new Set(keys.map(k => METRIC_DEFS[k].source))];
  const parts = await Promise.all(sources.map(s => SOURCE_FNS[s](userId)));
  const out = {} as Record<RewardMetricKey, number>;
  for (const k of METRIC_KEYS) out[k] = 0;
  for (const p of parts) Object.assign(out, p);
  return out;
}

// ---------------------------------------------------------------------------
// Rule evaluation
// ---------------------------------------------------------------------------

export function ruleConditionMet(rule: Pick<RewardRule, "kind" | "metric" | "comparator" | "target">, value: number): boolean {
  if (rule.kind !== "threshold") return value > 0;
  if (isMetricKey(rule.metric) && METRIC_DEFS[rule.metric].valueType === "boolean") return value >= 1;
  return rule.comparator === "lte" ? value <= rule.target : value >= rule.target;
}

/** Points the rule is worth today given the metric value (0 = nothing). */
export function rulePointsFor(rule: RewardRule, value: number): number {
  if (rule.kind === "perUnit") return Math.max(0, Math.floor(value)) * rule.points;
  return ruleConditionMet(rule, value) ? rule.points : 0;
}

/** User-requested note and goal defaults; deletion or disabling is permanent. */
async function ensureTadabborRulesSeeded(userId: string): Promise<void> {
  const settings = await getSettings(userId);
  if (!settings.tadabborRewardsSeeded) {
    await db.transaction(async tx => {
      const [claimed] = await tx.update(settingsTable).set({ tadabborRewardsSeeded: true })
        .where(and(eq(settingsTable.userId, userId), eq(settingsTable.tadabborRewardsSeeded, false)))
        .returning();
      if (!claimed) return;
      const existing = await tx.select({ metric: rewardRulesTable.metric }).from(rewardRulesTable)
        .where(and(eq(rewardRulesTable.userId, userId),
          inArray(rewardRulesTable.metric, ["tadabborNotesToday", "tadabborGoalReached"])));
      const seeds = [
        { userId, kind: "perUnit", metric: "tadabborNotesToday", points: 1 },
        { userId, kind: "threshold", metric: "tadabborGoalReached", comparator: "gte", target: 1, frequency: "daily", points: 5 },
      ].filter(seed => !existing.some(rule => rule.metric === seed.metric));
      if (seeds.length) await tx.insert(rewardRulesTable).values(seeds);
    });
  }
}

/**
 * Convert legacy settings once. Run before adding Tadabbor defaults so the
 * newly seeded note rules cannot accidentally suppress legacy conversion.
 */
export async function ensureRulesSeeded(userId: string): Promise<void> {
  const settings = await getSettings(userId);
  if (settings.rewardRulesSeeded) return;
  await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(settingsTable)
      .set({ rewardRulesSeeded: true })
      .where(and(eq(settingsTable.userId, userId), eq(settingsTable.rewardRulesSeeded, false)))
      .returning();
    if (!claimed) return;
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(rewardRulesTable)
      .where(eq(rewardRulesTable.userId, userId));
    if (Number(n) > 0) return;

    const seeds: Array<typeof rewardRulesTable.$inferInsert> = [];
    if (claimed.pointsRecitation > 0) {
      seeds.push({ userId, kind: "perUnit", metric: "recitedPagesToday", points: claimed.pointsRecitation });
    }
    if (claimed.pointsStatusUpgrade > 0) {
      seeds.push({ userId, kind: "perUnit", metric: "levelsClimbedToday", points: claimed.pointsStatusUpgrade });
    }
    if (claimed.pointsTelawaRead > 0) {
      seeds.push({ userId, kind: "perUnit", metric: "telawaPagesToday", points: claimed.pointsTelawaRead });
    }
    if (claimed.pointsTelawaGoal > 0) {
      seeds.push({
        userId,
        kind: "threshold",
        metric: "telawaGoalReached",
        comparator: "gte",
        target: 1,
        frequency: "daily",
        points: claimed.pointsTelawaGoal,
      });
    }
    if (seeds.length > 0) await tx.insert(rewardRulesTable).values(seeds);

    await tx
      .delete(rewardEventsTable)
      .where(
        and(
          eq(rewardEventsTable.userId, userId),
          inArray(rewardEventsTable.metric, [...LEGACY_METRICS]),
          gte(rewardEventsTable.earnedAt, startOfLocalDay()),
        ),
      );
  });
}

export interface GoalStreakState {
  status: GoalStatus;
  /** Consecutive met days, including today only when met. */
  streak: number;
  /** Multiplier for the current streak, including today only when met. */
  multiplier: number;
  bonus: number;
}

/**
 * Evaluate all enabled rules for today and write the ledger. Returns the
 * computed metric values (all metrics when `allMetrics`, otherwise only
 * those referenced by rules) so callers can render progress without a
 * second computation.
 *
 * Also records today's status of every daily goal (for streaks) and writes
 * each goal's streak bonus: when a goal is met with a streak that reaches a
 * configured tier, its enabled daily goal-reached rules' points are
 * multiplied. The extra points are a separate ledger row
 * ("streakBonus:<goal>", "d:<day>") so they show up in the points log, and
 * — like any daily rule — they are recomputed all day and removed on undo.
 */
export async function evaluateRewardRules(
  userId: string,
  opts: { allMetrics?: boolean } = {},
): Promise<{
  rules: RewardRule[];
  metrics: Record<RewardMetricKey, number>;
  tiers: StreakTier[];
  goals: Record<GoalKey, GoalStreakState>;
}> {
  await ensureRulesSeeded(userId);
  await ensureTadabborRulesSeeded(userId);
  const settings = await getSettings(userId);
  const tiers = normaliseTiers(settings.goalStreakTiers);
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(${REWARDS_LOCK_NAMESPACE}::int, hashtext(${userId})::int)`);
    await reconcileRewardHistory(tx, userId, true);
    const rules = await tx
      .select()
      .from(rewardRulesTable)
      .where(eq(rewardRulesTable.userId, userId))
      .orderBy(rewardRulesTable.id);
    const enabled = rules.filter(r => r.enabled && isMetricKey(r.metric));
    // Goal statuses are always computed: streaks are tracked for every goal,
    // whether or not a rule rewards it.
    const keys = (opts.allMetrics ? METRIC_KEYS : [...new Set(enabled.map(r => r.metric as RewardMetricKey))])
      .filter(k => METRIC_DEFS[k].source !== "goals");
    const [goalStatuses, computed] = await Promise.all([computeGoalStatuses(userId), computeMetrics(userId, keys)]);
    const metrics = { ...computed, ...goalMetrics(goalStatuses) } as Record<RewardMetricKey, number>;

    const now = new Date();
    const today = localDayKey(now);
    const dayRef = `d:${today}`;

    // Paused daily rules stop counting for today as well.
    const paused = rules.filter(r => !r.enabled && r.frequency !== "once").map(r => ruleMetricKey(r.id));
    if (paused.length > 0) {
      await tx
        .delete(rewardEventsTable)
        .where(
          and(
            eq(rewardEventsTable.userId, userId),
            inArray(rewardEventsTable.metric, paused),
            eq(rewardEventsTable.sourceRef, dayRef),
          ),
        );
    }

    for (const rule of enabled) {
      const value = metrics[rule.metric as RewardMetricKey];
      const points = rulePointsFor(rule, value);
      const metric = ruleMetricKey(rule.id);

      if (rule.kind === "threshold" && rule.frequency === "once") {
        if (points > 0) {
          await tx
            .insert(rewardEventsTable)
            .values({ userId, metric, points, sourceRef: "once", label: rule.name, earnedAt: now })
            .onConflictDoNothing();
        }
        continue;
      }

      if (points > 0) {
        await tx
          .insert(rewardEventsTable)
          .values({ userId, metric, points, sourceRef: dayRef, label: rule.name, earnedAt: now })
          .onConflictDoUpdate({
            target: [rewardEventsTable.userId, rewardEventsTable.metric, rewardEventsTable.sourceRef],
            set: { points, label: rule.name },
          });
      } else {
        await tx
          .delete(rewardEventsTable)
          .where(
            and(
              eq(rewardEventsTable.userId, userId),
              eq(rewardEventsTable.metric, metric),
              eq(rewardEventsTable.sourceRef, dayRef),
            ),
          );
      }
    }

    // ---- Goal streaks and streak bonuses ----
    await recordGoalStatuses(tx, userId, today, goalStatuses.statuses);
    const history = await loadGoalHistory(tx, userId, today);
    const goals = {} as Record<GoalKey, GoalStreakState>;
    for (const goal of GOAL_KEYS) {
      const status = goalStatuses.statuses[goal];
      const streak = computeGoalStreak(history.get(goal)!, today, status);
      const multiplier = multiplierFor(tiers, streak);
      let bonus = 0;
      if (status === "met" && multiplier > 1) {
        const base = enabled
          .filter(r => r.kind === "threshold" && r.frequency === "daily" && r.metric === GOAL_METRIC[goal])
          .reduce((sum, r) => sum + rulePointsFor(r, metrics[r.metric as RewardMetricKey]), 0);
        bonus = streakBonusPoints(base, multiplier);
      }
      const metric = streakBonusMetric(goal);
      if (bonus > 0) {
        const label = streakBonusLabel(multiplier, streak);
        await tx
          .insert(rewardEventsTable)
          .values({ userId, metric, points: bonus, sourceRef: dayRef, label, earnedAt: now })
          .onConflictDoUpdate({
            target: [rewardEventsTable.userId, rewardEventsTable.metric, rewardEventsTable.sourceRef],
            set: { points: bonus, label },
          });
      } else {
        await tx
          .delete(rewardEventsTable)
          .where(and(
            eq(rewardEventsTable.userId, userId),
            eq(rewardEventsTable.metric, metric),
            eq(rewardEventsTable.sourceRef, dayRef),
          ));
      }
      goals[goal] = { status, streak, multiplier, bonus };
    }

    await reconcileRewardHistory(tx, userId);
    return { rules, metrics, tiers, goals };
  });
}

/** Fire-and-forget-safe wrapper for action hooks. Never throws. */
export async function syncRewardRules(userId: string): Promise<void> {
  try {
    await evaluateRewardRules(userId);
  } catch (err) {
    logger.warn({ err, userId }, "syncRewardRules failed");
  }
}
