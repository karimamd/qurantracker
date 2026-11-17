import type { GoalStreakKey, RewardRuleBase } from "@workspace/api-client-react";

const GOAL_METRIC: Record<GoalStreakKey, string> = {
  day: "dayGoalReached",
  telawa: "telawaGoalReached",
  scope: "scopeGoalReached",
  homework: "homeworkGoalReached",
  homeworkHifz: "homeworkHifzGoalReached",
  homeworkRevision: "homeworkRevisionGoalReached",
  tafsir: "tafsirGoalReached",
  tadabbor: "tadabborGoalReached",
};

/** Match the server's daily goal bonus base and rounding, not activity rewards. */
export function goalRewardPreview(rules: RewardRuleBase[], goal: GoalStreakKey, multiplier: number) {
  const base = rules
    .filter(rule => rule.enabled && rule.kind === "threshold" &&
      rule.frequency === "daily" && rule.metric === GOAL_METRIC[goal])
    .reduce((sum, rule) => sum + rule.points, 0);
  return { base, total: Math.round(base * multiplier) };
}
