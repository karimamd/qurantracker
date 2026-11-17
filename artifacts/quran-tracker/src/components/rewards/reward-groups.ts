import type { RewardMetricKey } from "@workspace/api-client-react";

export const REWARD_GROUPS = ["telawa", "recitation", "homework", "tafsir", "tadabbor", "combined", "other"] as const;
export type RewardGroup = typeof REWARD_GROUPS[number];

// Keep activity and goal metrics together. The exhaustive map also prompts
// new metrics to be classified, while unknown server metrics remain visible.
const METRIC_GROUP: Record<RewardMetricKey, RewardGroup> = {
  telawaPagesToday: "telawa",
  telawaGoalReached: "telawa",
  scopePagesToday: "telawa",
  scopeGoalReached: "telawa",
  recitedPagesToday: "recitation",
  recitedGoodPlusToday: "recitation",
  recitedExcellentToday: "recitation",
  levelsClimbedToday: "recitation",
  onTrackPercent: "recitation",
  delayedPages: "recitation",
  dueSoonPages: "recitation",
  pagesInScope: "recitation",
  excellentPages: "recitation",
  goodPlusPages: "recitation",
  streakDays: "recitation",
  dayGoalPagesToday: "combined",
  dayGoalReached: "combined",
  tafsirAyahsToday: "tafsir",
  tafsirGoalReached: "tafsir",
  tadabborNotesToday: "tadabbor",
  tadabborGoalReached: "tadabbor",
  homeworkGoalReached: "homework",
  homeworkHifzGoalReached: "homework",
  homeworkRevisionGoalReached: "homework",
};

export function rewardGroupFor(metric: string): RewardGroup {
  return Object.prototype.hasOwnProperty.call(METRIC_GROUP, metric)
    ? METRIC_GROUP[metric as RewardMetricKey]
    : "other";
}

/** Replace just this group's slots in the global order, never another group's. */
export function reorderRewardGroup(
  items: ReadonlyArray<{ id: number; metric: string }>,
  group: RewardGroup,
  reorderedIds: readonly number[],
): number[] {
  const groupIds = new Set(items.filter(item => rewardGroupFor(item.metric) === group).map(item => item.id));
  // A stale drag (e.g. after an edit/delete) must not omit or duplicate any IDs.
  if (reorderedIds.length !== groupIds.size || new Set(reorderedIds).size !== groupIds.size ||
    reorderedIds.some(id => !groupIds.has(id))) return items.map(item => item.id);
  let i = 0;
  return items.map(item => groupIds.has(item.id) ? reorderedIds[i++] : item.id);
}
