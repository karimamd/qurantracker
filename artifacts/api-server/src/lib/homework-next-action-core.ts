import type { DayGoalTrackState } from "./day-goal-core";

export interface HomeworkActionPage {
  homeworkId: number;
  homeworkTitle: string;
  pageNumber: number;
  type: string;
  quality: string | null;
  weekCount: number;
  lastReadAt: string | null;
  active: boolean;
}

/** Candidates arrive in displayed homework order, then page order. */
export function chooseHomeworkNextAction(
  pages: HomeworkActionPage[],
  tracks: DayGoalTrackState[],
  settings: {
    actionGoalOrder: string[];
    homeworkDailyReadGoal: number | null;
    homeworkHifzDailyReadGoal: number | null;
    homeworkRevisionDailyReadGoal: number | null;
    homeworkWeeklyReadGoal: number;
  },
): { page: HomeworkActionPage; reason: "daily-read" | "incomplete" | "review" } | null {
  if (!pages.length) return null;
  const order = [...new Set([...settings.actionGoalOrder, "homework", "homeworkHifz", "homeworkRevision"])];
  const pending = tracks.filter(t => t.key.startsWith("homework") && t.target > 0 && t.done < t.target)
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  for (const track of pending) {
    const type = track.key === "homeworkHifz" ? "memorize" : track.key === "homeworkRevision" ? "revise" : null;
    const configured = track.key === "homeworkHifz" ? settings.homeworkHifzDailyReadGoal :
      track.key === "homeworkRevision" ? settings.homeworkRevisionDailyReadGoal : settings.homeworkDailyReadGoal;
    const eligible = pages.filter(p => p.active && (!type || p.type === type) &&
      (configured !== null || p.weekCount < settings.homeworkWeeklyReadGoal));
    const next = eligible.reduce<HomeworkActionPage | null>((best, p) =>
      !best || p.weekCount < best.weekCount ||
      (p.weekCount === best.weekCount && p.pageNumber < best.pageNumber) ? p : best, null);
    if (next) return { page: next, reason: "daily-read" };
  }
  // Null/ungraded is incomplete too; never skip an unstarted page.
  const incomplete = pages.find(p => p.quality !== "good" && p.quality !== "excellent");
  if (incomplete) return { page: incomplete, reason: "incomplete" };
  // Never read comes first; stable input order resolves equal timestamps.
  const oldest = pages.reduce((best, p) =>
    (p.lastReadAt ? Date.parse(p.lastReadAt) : -Infinity) <
    (best.lastReadAt ? Date.parse(best.lastReadAt) : -Infinity) ? p : best);
  return { page: oldest, reason: "review" };
}
