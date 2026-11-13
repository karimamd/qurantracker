/**
 * Combined day goal = Telawa daily target + in-scope reading daily target +
 * the configured daily homework goal (or its weekly-derived share),
 * raised to settings.dailyGoalMinimum
 * when the three add up to less.
 *
 * Each track counts toward the goal up to its own target, so every track has
 * to be done. Pages beyond a track's target only fill the gap the minimum
 * adds. Telawa and in-scope reading use their accepted, in-order counts (see
 * ordered-reading); homework counts today's reads of active homework pages.
 * In automatic mode only, reads are capped by the remaining weekly need.
 */
import { getTelawaTodaySnapshot } from "../routes/telawa";
import { getHomeworkReadingSnapshot, getScopeTodaySnapshot } from "../routes/telawa-scope";
import { getSettings, getWeeklyReadCounts } from "./progress-helpers";
import { combineDayGoal, homeworkDayTrack, type DayGoalState, type DayGoalTrackState } from "./day-goal-core";

export type { DayGoalState } from "./day-goal-core";

export async function computeDayGoal(userId: string): Promise<DayGoalState> {
  const [settings, telawa, scope, homework] = await Promise.all([
    getSettings(userId),
    getTelawaTodaySnapshot(userId),
    getScopeTodaySnapshot(userId),
    getHomeworkReadingSnapshot(userId),
  ]);

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayCounts = await getWeeklyReadCounts(userId, homework.pages.map(p => p.pageNumber), todayStart);

  const tracks: DayGoalTrackState[] = [
    { key: "telawa", target: Math.max(0, telawa.pagesPerDay), done: telawa.readToday, nextPage: telawa.nextPage },
    {
      key: "scope",
      target: scope.totalInScope > 0 ? Math.max(0, scope.pagesPerDay) : 0,
      done: scope.readToday,
      nextPage: scope.nextPage,
    },
    homeworkDayTrack(
      Math.max(1, homework.weeklyGoal),
      homework.pages.map(p => ({ pageNumber: p.pageNumber, weekCount: p.weekCount, todayCount: todayCounts.get(p.pageNumber) ?? 0 })),
      settings.homeworkDailyReadGoal,
    ),
  ];

  return combineDayGoal(tracks, settings.dailyGoalMinimum ?? 5);
}
