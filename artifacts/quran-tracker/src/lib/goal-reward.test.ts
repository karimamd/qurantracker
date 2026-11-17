import assert from "node:assert/strict";
import { test } from "node:test";
import type { RewardRuleBase } from "@workspace/api-client-react";
import { goalRewardPreview } from "./goal-reward";

const rule = (patch: Partial<RewardRuleBase> = {}): RewardRuleBase => ({
  id: 1, kind: "threshold", metric: "dayGoalReached", comparator: "gte",
  target: 1, points: 5, frequency: "daily", enabled: true, ...patch,
});

test("shows base points × current multiplier with the server's rounding", () => {
  assert.deepEqual(goalRewardPreview([rule()], "day", 1.5), { base: 5, total: 8 });
  assert.deepEqual(goalRewardPreview([rule()], "day", 1), { base: 5, total: 5 });
  assert.deepEqual(goalRewardPreview([rule()], "day", 2), { base: 5, total: 10 });
});

test("sums only the enabled daily goal-reached threshold rewards", () => {
  assert.deepEqual(goalRewardPreview([
    rule(), rule({ points: 3 }), rule({ enabled: false, points: 100 }),
    rule({ frequency: "once", points: 200 }), rule({ kind: "perUnit", points: 50 }),
    rule({ metric: "scopeGoalReached", points: 10 }),
  ], "day", 1.5), { base: 8, total: 12 });
});

test("each goal, including the split homework goals, uses only its own reward metric", () => {
  const metrics = {
    day: "dayGoalReached", telawa: "telawaGoalReached", scope: "scopeGoalReached",
    homework: "homeworkGoalReached", tafsir: "tafsirGoalReached", tadabbor: "tadabborGoalReached",
    homeworkHifz: "homeworkHifzGoalReached", homeworkRevision: "homeworkRevisionGoalReached",
  } as const;
  const rules = Object.values(metrics).map((metric, i) => rule({ metric, points: i + 1 }));
  Object.keys(metrics).forEach((goal, i) => {
    assert.deepEqual(goalRewardPreview(rules, goal as keyof typeof metrics, 2),
      { base: i + 1, total: (i + 1) * 2 });
  });
  assert.deepEqual(goalRewardPreview([], "homework", 2), { base: 0, total: 0 });
});
