/**
 * Pure day-goal math (no DB), shared by lib/day-goal.ts and its tests.
 * See lib/day-goal.ts for the rules.
 */
export type DayGoalTrackKey = "telawa" | "scope" | "homework" | "homeworkHifz" | "homeworkRevision";
export type DayGoalNextTrack = DayGoalTrackKey | "extra" | "none";

export interface DayGoalTrackState {
  key: DayGoalTrackKey;
  target: number;
  done: number;
  nextPage: number | null;
}

export interface HomeworkReadPage {
  pageNumber: number;
  weekCount: number;
  todayCount: number;
  types: string[];
}

/** Input pages are unique; category membership can overlap without duplicating
 * a page within a goal. Disabled and inactive tracks cannot fill minimum gaps. */
export function homeworkGoalTracks(
  settings: {
    homeworkGoalMode: string;
    homeworkDailyReadGoal: number | null;
    homeworkHifzDailyReadGoal: number | null;
    homeworkRevisionDailyReadGoal: number | null;
  },
  weeklyGoal: number,
  pages: HomeworkReadPage[],
): DayGoalTrackState[] {
  if (settings.homeworkGoalMode === "off") return [];
  if (settings.homeworkGoalMode === "separate") {
    return ([
      ["homeworkHifz", "memorize", settings.homeworkHifzDailyReadGoal],
      ["homeworkRevision", "revise", settings.homeworkRevisionDailyReadGoal],
    ] as const).flatMap(([key, type, target]) => {
      if (!target || target <= 0) return [];
      const track = homeworkDayTrack(weeklyGoal, pages.filter(p => p.types.includes(type)), target);
      return track.target > 0 ? [{ ...track, key }] : [];
    });
  }
  if (settings.homeworkDailyReadGoal === 0) return [];
  const track = homeworkDayTrack(weeklyGoal, pages, settings.homeworkDailyReadGoal);
  return track.target > 0 ? [track] : [];
}

export interface DayGoalState {
  goal: number;
  progress: number;
  reached: boolean;
  minimum: number;
  extraNeeded: number;
  extraDone: number;
  tracks: DayGoalTrackState[];
  nextTrack: DayGoalNextTrack;
  nextPage: number | null;
}

/** Pure combination step (exported for tests). Track order = action priority. */
export function combineDayGoal(tracks: DayGoalTrackState[], minimum: number): DayGoalState {
  const sumTargets = tracks.reduce((s, t) => s + t.target, 0);
  const goal = Math.max(Math.max(0, minimum), sumTargets);
  const extraNeeded = goal - sumTargets;
  const counted = tracks.reduce((s, t) => s + Math.min(t.done, t.target), 0);
  const surplus = tracks.reduce((s, t) => s + Math.max(0, t.done - t.target), 0);
  const extraDone = Math.min(extraNeeded, surplus);
  const progress = counted + extraDone;
  const reached = goal > 0 && progress >= goal;

  let nextTrack: DayGoalNextTrack = "none";
  let nextPage: number | null = null;
  if (!reached && goal > 0) {
    const open = tracks.find(t => t.done < t.target && t.nextPage != null);
    if (open) {
      nextTrack = open.key;
      nextPage = open.nextPage;
    } else if (extraDone < extraNeeded) {
      // All track targets met (or blocked) — any track's next page fills the
      // minimum; follow the same priority order.
      const any = tracks.find(t => t.nextPage != null);
      if (any) {
        nextTrack = "extra";
        nextPage = any.nextPage;
      }
    }
  }

  return { goal, progress, reached, minimum, extraNeeded, extraDone, tracks, nextTrack, nextPage };
}

/**
 * Homework's daily share: an even split of the weekly need (pages × weekly
 * goal ÷ 7, rounded up), capped by what is still missing this week. Today's
 * done = reads today on pages that still needed them before today.
 * An explicit dailyGoal instead counts all today's homework reads and
 * recitations, independently of the weekly quota.
 */
export function homeworkDayTrack(
  weeklyGoal: number,
  pages: Array<{ pageNumber: number; weekCount: number; todayCount: number }>,
  dailyGoal: number | null = null,
): DayGoalTrackState {
  if (pages.length === 0) return { key: "homework", target: 0, done: 0, nextPage: null };
  if (dailyGoal !== null) {
    // An explicit daily goal is independent of the weekly per-page quota.
    // Include repeats, and keep offering a page even when all weekly quotas
    // have been met. Choose the fewest homework reads this week, then the
    // earliest page number, independently of today's counts.
    const next = pages.reduce((best, page) =>
      page.weekCount < best.weekCount ||
      (page.weekCount === best.weekCount && page.pageNumber < best.pageNumber) ? page : best);
    return {
      key: "homework",
      target: Math.max(0, dailyGoal),
      done: pages.reduce((sum, page) => sum + page.todayCount, 0),
      nextPage: next.pageNumber,
    };
  }
  let missingBeforeToday = 0;
  let done = 0;
  for (const p of pages) {
    const before = Math.max(0, p.weekCount - p.todayCount);
    const need = Math.max(0, weeklyGoal - before);
    missingBeforeToday += need;
    done += Math.min(p.todayCount, need);
  }
  const target = Math.min(missingBeforeToday, Math.ceil((pages.length * weeklyGoal) / 7));
  // Same choice as the dashboard's homework card: least-read page under goal,
  // lowest page number on ties.
  let next: (typeof pages)[number] | undefined;
  for (const p of pages) {
    if (p.weekCount >= weeklyGoal) continue;
    if (!next || p.weekCount < next.weekCount || (p.weekCount === next.weekCount && p.pageNumber < next.pageNumber)) next = p;
  }
  return { key: "homework", target, done, nextPage: next?.pageNumber ?? null };
}
