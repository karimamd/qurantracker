import type { ActionGoalKey, DayGoal, TafsirToday, HomeworkPacing } from "@workspace/api-client-react";
import { readerUrl } from "./reader-url";

export const DEFAULT_ACTION_GOAL_ORDER: readonly ActionGoalKey[] = [
  "telawa", "scope", "homework", "homeworkHifz", "homeworkRevision", "homeworkPacing", "extra", "tafsir", "tadabbor",
];

/** Retain inactive goals so changing homework mode never discards a priority. */
export function normaliseActionGoalOrder(saved: readonly string[] = []): ActionGoalKey[] {
  const known = new Set<string>(DEFAULT_ACTION_GOAL_ORDER);
  return [...new Set([...saved.filter(key => known.has(key)), ...DEFAULT_ACTION_GOAL_ORDER])] as ActionGoalKey[];
}

export interface ActionGoalDetail {
  key: ActionGoalKey;
  target: number;
  done: number;
  reached: boolean;
  href: string | null;
  nextPage: number | null;
  study?: TafsirToday;
}

export function orderActionGoals<T extends { key: ActionGoalKey }>(goals: readonly T[], saved: readonly string[]): T[] {
  const order = normaliseActionGoalOrder(saved);
  return [...goals].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

/** Move visible rows while preserving the saved positions of disabled goals. */
export function moveActionGoal(saved: readonly string[], visible: readonly ActionGoalKey[], key: ActionGoalKey, delta: -1 | 1): ActionGoalKey[] {
  const order = normaliseActionGoalOrder(saved);
  const enabled = new Set(visible);
  const items = order.filter(item => enabled.has(item));
  const from = items.indexOf(key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= items.length) return order;
  const neighbor = items[to];
  const first = order.indexOf(key);
  const second = order.indexOf(neighbor);
  [order[first], order[second]] = [order[second], order[first]];
  return order;
}

export function buildActionGoals({
  day, tafsir, tadabbor, pacing, hideOnJump = true, order = [],
}: {
  day?: DayGoal;
  tafsir?: TafsirToday;
  tadabbor?: TafsirToday;
  pacing?: HomeworkPacing;
  hideOnJump?: boolean;
  order?: readonly string[];
}): ActionGoalDetail[] {
  const goals: ActionGoalDetail[] = (day?.tracks ?? []).filter(track => track.target > 0).map(track => ({
    key: track.key, target: track.target, done: Math.min(track.done, track.target),
    reached: track.done >= track.target, nextPage: track.nextPage,
    href: track.nextPage != null ? readerUrl(track.nextPage, hideOnJump)
      : track.key === "telawa" ? "/telawa" : track.key === "scope" ? "/scope/setup" : "/homework",
  }));
  if (day && day.extraNeeded > 0) {
    // Extra credit comes only from surplus on a track. Don't send the user to
    // an unfinished track and falsely imply it will immediately fill the gap.
    const page = day.nextTrack === "extra" && day.nextPage != null ? day.nextPage
      : day.tracks.find(track => track.done >= track.target && track.nextPage != null)?.nextPage ?? null;
    goals.push({
      key: "extra", target: day.extraNeeded, done: day.extraDone,
      reached: day.extraDone >= day.extraNeeded, nextPage: page,
      href: page != null ? readerUrl(page, hideOnJump) : null,
    });
  }
  for (const [key, study] of [["tafsir", tafsir], ["tadabbor", tadabbor]] as const) {
    if (!study || study.dailyGoal <= 0) continue;
    goals.push({
      key, target: study.dailyGoal, done: study.todayCount, reached: study.goalReached,
      nextPage: null, study,
      href: study.nextAyahNumber != null
        ? `/ayahs/${study.nextAyahNumber}?${key === "tafsir" ? "tafsir" : "notes"}=1`
        : "/scope/setup",
    });
  }
  if (pacing?.enabled) {
    goals.push({
      key: "homeworkPacing", target: pacing.target, done: pacing.done,
      reached: pacing.done >= pacing.target, nextPage: pacing.nextPage,
      href: pacing.nextPage != null ? readerUrl(pacing.nextPage, hideOnJump) : null,
    });
  }
  return orderActionGoals(goals, order);
}

/** The single main CTA follows the same order as the visible detail rows. */
export function nextActionGoal(goals: readonly ActionGoalDetail[]): ActionGoalDetail | undefined {
  return goals.find(goal => !goal.reached && goal.href !== null);
}
