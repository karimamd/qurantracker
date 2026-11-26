import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildActionGoals, nextActionGoal, normaliseActionGoalOrder, moveActionGoal, DEFAULT_ACTION_GOAL_ORDER,
} from "./action-goals";
import type { DayGoal, TafsirToday } from "@workspace/api-client-react";

function day(overrides: Partial<DayGoal> = {}): DayGoal {
  return {
    goal: 5, progress: 0, reached: false, minimum: 5, extraNeeded: 0, extraDone: 0,
    tracks: [
      { key: "telawa", target: 2, done: 0, nextPage: 21, bonusPoints: 0 },
      { key: "scope", target: 2, done: 0, nextPage: 42, bonusPoints: 0 },
      { key: "homework", target: 1, done: 0, nextPage: 9, bonusPoints: 0 },
    ], nextTrack: "telawa", nextPage: 21, todayPoints: 0, bonusPoints: 0, ...overrides,
  };
}
function study(overrides: Partial<TafsirToday> = {}): TafsirToday {
  return {
    todayCount: 0, dailyGoal: 2, goalReached: false, scopeAyahs: 10, unreadAyahs: 10,
    nextAyahNumber: 81, nextIsReread: false, nextLastReadAt: null, ...overrides,
  };
}

test("pacing goal is optional and uses the same ordering and primary action", () => {
  const pacing = { enabled: true, target: 2, done: 0, remaining: 6, nextPage: 10 };
  const goals = buildActionGoals({ day: day(), pacing, order: ["homeworkPacing"] });
  assert.equal(nextActionGoal(goals)?.key, "homeworkPacing");
  assert.match(nextActionGoal(goals)!.href!, /reader\/10/);
  assert.equal(buildActionGoals({ pacing: { ...pacing, enabled: false } }).length, 0);
  assert.equal(buildActionGoals({ pacing: { ...pacing, target: 0 } })[0]?.reached, true);
  assert.equal(nextActionGoal(buildActionGoals({ pacing: { ...pacing, done: 2, nextPage: null } })), undefined);
});

test("every saved priority is normalized without losing or duplicating inactive goals", () => {
  assert.deepEqual(normaliseActionGoalOrder(["tafsir", "bad", "tafsir", "telawa"]).slice(0, 2), ["tafsir", "telawa"]);
  assert.equal(normaliseActionGoalOrder(["tafsir"]).length, 9);
  assert.deepEqual(new Set(normaliseActionGoalOrder()), new Set(DEFAULT_ACTION_GOAL_ORDER));
});

test("one combined list orders page practice, Tafseer and Tadabbor by the chosen priority", () => {
  const goals = buildActionGoals({ day: day(), tafsir: study(), tadabbor: study(), order: ["tadabbor", "homework", "tafsir", "scope", "telawa"] });
  assert.deepEqual(goals.map(g => g.key), ["tadabbor", "homework", "tafsir", "scope", "telawa"]);
  assert.equal(nextActionGoal(goals)?.href, "/ayahs/81?notes=1");
  assert.equal(nextActionGoal(buildActionGoals({ day: day(), tafsir: study(), order: ["tafsir"] }))?.href, "/ayahs/81?tafsir=1");
});

test("the primary action skips completed goals, including study goals with a next suggestion", () => {
  const goals = buildActionGoals({
    day: day(), tafsir: study({ todayCount: 2, goalReached: true }), tadabbor: study(),
    order: ["tafsir", "homework", "tadabbor"],
  });
  assert.equal(goals[0].key, "tafsir");
  assert.equal(nextActionGoal(goals)?.key, "homework");
  assert.equal(nextActionGoal(goals)?.href, "/reader/9?hide=1");
});

test("completed, disabled and unconfigured goals cannot become the next action", () => {
  assert.deepEqual(buildActionGoals({ tafsir: study({ dailyGoal: 0 }), tadabbor: study({ dailyGoal: 0 }) }), []);
  assert.equal(nextActionGoal(buildActionGoals({ tafsir: study({ goalReached: true, todayCount: 2 }) })), undefined);
  assert.equal(nextActionGoal(buildActionGoals({ tadabbor: study() }))?.key, "tadabbor");
  assert.deepEqual(buildActionGoals({ day: day({ tracks: [], goal: 0, minimum: 0 }) }), []);
});

test("reordering visible rows preserves disabled and inactive homework goal positions", () => {
  const moved = moveActionGoal([], ["telawa", "scope", "tafsir"], "tafsir", -1);
  assert.deepEqual(moved, ["telawa", "tafsir", "homework", "homeworkHifz", "homeworkRevision", "homeworkPacing", "extra", "scope", "tadabbor"]);
  assert.deepEqual(moveActionGoal(moved, ["telawa", "scope", "tafsir"], "telawa", -1), moved);
  assert.deepEqual(moveActionGoal(moved, ["telawa", "scope", "tafsir"], "scope", 1), moved);
});

test("split homework goals follow priority and retain their own least-read page recommendations", () => {
  const split = day({ tracks: [
    { key: "homeworkHifz", target: 3, done: 1, nextPage: 65, bonusPoints: 0 },
    { key: "homeworkRevision", target: 2, done: 0, nextPage: 28, bonusPoints: 0 },
    { key: "telawa", target: 0, done: 0, nextPage: 50, bonusPoints: 0 },
  ] });
  const goals = buildActionGoals({ day: split, order: ["homeworkRevision", "homeworkHifz"], hideOnJump: false });
  assert.deepEqual(goals.map(g => g.key), ["homeworkRevision", "homeworkHifz"]);
  assert.equal(nextActionGoal(goals)?.href, "/reader/28");
});

test("minimum extra pages do not falsely claim that an unfinished track will add surplus", () => {
  const blocked = buildActionGoals({ day: day({ extraNeeded: 2 }), order: ["extra"] });
  assert.equal(blocked[0].key, "extra");
  assert.equal(blocked[0].href, null);
  assert.equal(nextActionGoal(blocked)?.key, "telawa");
  const ready = buildActionGoals({ day: day({
    extraNeeded: 2,
    tracks: [
      { key: "telawa", target: 2, done: 2, nextPage: 23, bonusPoints: 0 },
      { key: "scope", target: 2, done: 0, nextPage: 42, bonusPoints: 0 },
    ],
  }), order: ["extra", "scope"] });
  assert.equal(nextActionGoal(ready)?.key, "extra");
  assert.equal(nextActionGoal(ready)?.href, "/reader/23?hide=1");
});

test("unset scope gets a setup action instead of a broken ayah or reader link", () => {
  const goals = buildActionGoals({ tafsir: study({ nextAyahNumber: null, scopeAyahs: 0, unreadAyahs: 0 }) });
  assert.equal(nextActionGoal(goals)?.href, "/scope/setup");
});

test("moving an already-completed detail row never changes any progress or reward counts", () => {
  const input = day();
  const before = JSON.stringify(input);
  buildActionGoals({ day: input, tafsir: study(), order: ["homework"] });
  assert.equal(JSON.stringify(input), before);
});

test("the ordered goals panel belongs only on Actions, above its rewards summary", () => {
  const actions = readFileSync(new URL("../pages/actions.tsx", import.meta.url), "utf8");
  const dashboard = readFileSync(new URL("../pages/dashboard.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../components/daily-goals.tsx", import.meta.url), "utf8");
  assert.match(actions, /<DailyGoals\s*\/>/);
  assert.ok(actions.indexOf("<DailyGoals") < actions.indexOf("<RewardsSummaryCard"));
  assert.doesNotMatch(dashboard, /DailyGoals/);
  assert.match(dashboard, /<RewardsSummaryCard\s*\/>/);
  assert.doesNotMatch(panel, /<TafsirGoalWidget/);
  assert.equal((panel.match(/data-testid="day-goal-next"/g) ?? []).length, 1);
});
