/**
 * Goal streaks — DB side. See goal-streaks-core.ts for the streak rules and
 * lib/db schema/goal-streaks.ts for the per-day status table.
 *
 * Only today's status is ever written (by the rewards sync). History before
 * this table existed is seeded at read time from goal-reached reward points
 * already in the ledger (daily goal rules and the legacy Telawa goal) —
 * nothing else is reconstructed, because past targets were never stored.
 */
import { db, goalStreakDaysTable, rewardEventsTable, rewardRulesTable } from "@workspace/db";
import { and, eq, gt, gte, inArray, like, sql } from "drizzle-orm";
import { computeDayGoal } from "./day-goal";
import { getTafsirProgress } from "./tafsir-progress";
import { getTadabborProgress } from "./tadabbor-progress";
import {
  GOAL_KEYS,
  GOAL_METRIC,
  MAX_STREAK_DAYS,
  shiftDayKey,
  type GoalKey,
  type GoalStatus,
  type RecordedStatus,
} from "./goal-streaks-core";

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface GoalStatuses {
  statuses: Record<GoalKey, GoalStatus>;
  dayGoalPagesToday: number;
}

function statusOf(target: number, met: boolean): GoalStatus {
  if (target <= 0) return "off";
  return met ? "met" : "unmet";
}

/** Today's status for every daily goal (single source for *GoalReached metrics). */
export async function computeGoalStatuses(userId: string): Promise<GoalStatuses> {
  const [dayGoal, tafsir, tadabbor] = await Promise.all([
    computeDayGoal(userId),
    getTafsirProgress(userId),
    getTadabborProgress(userId),
  ]);
  const track = (key: "telawa" | "scope" | "homework" | "homeworkHifz" | "homeworkRevision") => {
    const t = dayGoal.tracks.find(tr => tr.key === key);
    return t ? statusOf(t.target, t.done >= t.target) : "off";
  };
  return {
    statuses: {
      day: statusOf(dayGoal.goal, dayGoal.reached),
      telawa: track("telawa"),
      scope: track("scope"),
      homework: track("homework"),
      homeworkHifz: track("homeworkHifz"),
      homeworkRevision: track("homeworkRevision"),
      tafsir: statusOf(tafsir.dailyGoal, tafsir.goalReached),
      tadabbor: statusOf(tadabbor.dailyGoal, tadabbor.goalReached),
    },
    dayGoalPagesToday: dayGoal.progress,
  };
}

/** Write today's statuses: met/off upsert, unmet deletes (same-day undo). */
export async function recordGoalStatuses(tx: Executor, userId: string, today: string, statuses: Record<GoalKey, GoalStatus>) {
  const unmet = GOAL_KEYS.filter(g => statuses[g] === "unmet");
  if (unmet.length) {
    await tx.delete(goalStreakDaysTable).where(and(
      eq(goalStreakDaysTable.userId, userId),
      eq(goalStreakDaysTable.day, today),
      inArray(goalStreakDaysTable.goal, unmet),
    ));
  }
  const recorded = GOAL_KEYS.filter(g => statuses[g] !== "unmet");
  if (recorded.length) {
    await tx.insert(goalStreakDaysTable)
      .values(recorded.map(goal => ({ userId, goal, day: today, status: statuses[goal] })))
      .onConflictDoUpdate({
        target: [goalStreakDaysTable.userId, goalStreakDaysTable.goal, goalStreakDaysTable.day],
        set: { status: sql`excluded.status` },
      });
  }
}

/** Past days' recorded statuses per goal (recorded rows win over ledger seeds). */
export async function loadGoalHistory(tx: Executor, userId: string, today: string): Promise<Map<GoalKey, Map<string, RecordedStatus>>> {
  const since = shiftDayKey(today, -MAX_STREAK_DAYS - 1);
  const goalByMetric = new Map(GOAL_KEYS.map(g => [GOAL_METRIC[g], g]));
  const [rows, rules, legacy] = await Promise.all([
    tx.select({ goal: goalStreakDaysTable.goal, day: goalStreakDaysTable.day, status: goalStreakDaysTable.status })
      .from(goalStreakDaysTable)
      .where(and(eq(goalStreakDaysTable.userId, userId), gte(goalStreakDaysTable.day, since))),
    tx.select({ id: rewardRulesTable.id, metric: rewardRulesTable.metric })
      .from(rewardRulesTable)
      .where(and(
        eq(rewardRulesTable.userId, userId),
        eq(rewardRulesTable.kind, "threshold"),
        inArray(rewardRulesTable.metric, [...goalByMetric.keys()]),
      )),
    tx.select({ sourceRef: rewardEventsTable.sourceRef })
      .from(rewardEventsTable)
      .where(and(eq(rewardEventsTable.userId, userId), eq(rewardEventsTable.metric, "telawaGoal"), gt(rewardEventsTable.points, 0))),
  ]);
  const ruleGoal = new Map(rules.map(r => [`rule:${r.id}`, goalByMetric.get(r.metric)!]));
  const ruleEvents = ruleGoal.size
    ? await tx.select({ metric: rewardEventsTable.metric, sourceRef: rewardEventsTable.sourceRef })
      .from(rewardEventsTable)
      .where(and(
        eq(rewardEventsTable.userId, userId),
        inArray(rewardEventsTable.metric, [...ruleGoal.keys()]),
        like(rewardEventsTable.sourceRef, "d:%"),
        gt(rewardEventsTable.points, 0),
      ))
    : [];

  const out = new Map<GoalKey, Map<string, RecordedStatus>>(GOAL_KEYS.map(g => [g, new Map()]));
  const seed = (goal: GoalKey | undefined, day: string) => {
    if (goal && day < today && day >= since && !out.get(goal)!.has(day)) out.get(goal)!.set(day, "met");
  };
  for (const r of rows) {
    if (r.day < today && out.has(r.goal as GoalKey)) {
      out.get(r.goal as GoalKey)!.set(r.day, r.status === "off" ? "off" : "met");
    }
  }
  for (const e of ruleEvents) seed(ruleGoal.get(e.metric), e.sourceRef.slice(2));
  for (const e of legacy) seed("telawa", e.sourceRef.replace(/^tg:/, ""));
  return out;
}
