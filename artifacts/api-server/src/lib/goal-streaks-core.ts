/**
 * Pure goal-streak math (no DB), shared by lib/goal-streaks.ts and tests.
 *
 * A streak counts consecutive days on which a daily goal was met. "Off" days
 * (the goal's target was 0) are skipped without breaking the streak; any
 * other missing past day breaks it. Today counts only once it is met — until
 * then the streak shown runs through yesterday.
 */
export const GOAL_KEYS = ["day", "telawa", "scope", "homework", "homeworkHifz", "homeworkRevision", "tafsir", "tadabbor"] as const;
export type GoalKey = (typeof GOAL_KEYS)[number];
export type GoalStatus = "met" | "unmet" | "off";
export type RecordedStatus = "met" | "off";

export interface StreakTier {
  minDays: number;
  multiplier: number;
}

export const DEFAULT_STREAK_TIERS: StreakTier[] = [
  { minDays: 3, multiplier: 1.5 },
  { minDays: 7, multiplier: 2 },
];

/** Goal-reached reward metric each goal feeds (and its streak bonus mirrors). */
export const GOAL_METRIC: Record<GoalKey, string> = {
  day: "dayGoalReached",
  telawa: "telawaGoalReached",
  scope: "scopeGoalReached",
  homework: "homeworkGoalReached",
  homeworkHifz: "homeworkHifzGoalReached",
  homeworkRevision: "homeworkRevisionGoalReached",
  tafsir: "tafsirGoalReached",
  tadabbor: "tadabborGoalReached",
};

/** Ledger metric for a goal's streak bonus (sourceRef "d:<day>"). */
export function streakBonusMetric(goal: GoalKey): string {
  return `streakBonus:${goal}`;
}

export const MAX_STREAK_DAYS = 400;

/** Day key for `d` shifted by `offset` days, in server-local time. */
export function shiftDayKey(dayKey: string, offset: number): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const date = new Date(y, m - 1, d + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Consecutive met days ending today (when met) or yesterday. */
export function computeStreak(days: Map<string, RecordedStatus>, today: string, todayStatus: GoalStatus): number {
  let streak = todayStatus === "met" ? 1 : 0;
  for (let i = 1; i <= MAX_STREAK_DAYS; i++) {
    const status = days.get(shiftDayKey(today, -i));
    if (status === "met") streak++;
    else if (status !== "off") break;
  }
  return streak;
}

/** Tiers sorted ascending by minDays, de-duplicated (last wins). */
export function normaliseTiers(tiers: readonly StreakTier[] | null | undefined): StreakTier[] {
  const byDays = new Map<number, number>();
  for (const t of tiers ?? []) {
    if (Number.isInteger(t.minDays) && t.minDays >= 2 && Number.isFinite(t.multiplier) && t.multiplier >= 1) {
      byDays.set(t.minDays, Math.round(t.multiplier * 100) / 100);
    }
  }
  return [...byDays.entries()].sort((a, b) => a[0] - b[0]).map(([minDays, multiplier]) => ({ minDays, multiplier }));
}

/** Multiplier for a streak length: the highest tier reached, else 1. */
export function multiplierFor(tiers: readonly StreakTier[], streak: number): number {
  let m = 1;
  for (const t of normaliseTiers(tiers)) if (streak >= t.minDays) m = t.multiplier;
  return m;
}

export function nextTierFor(tiers: readonly StreakTier[], streak: number): StreakTier | null {
  return normaliseTiers(tiers).find(t => t.minDays > streak) ?? null;
}

/** Extra points on top of `base` for a multiplier (never negative). */
export function streakBonusPoints(base: number, multiplier: number): number {
  return Math.max(0, Math.round(base * multiplier) - base);
}

/** Label snapshot stored on bonus ledger rows: "<multiplier>:<streak>". */
export function streakBonusLabel(multiplier: number, streak: number): string {
  return `${multiplier}:${streak}`;
}
