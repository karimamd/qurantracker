import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { RewardMetricKey } from "../../../../../lib/api-client-react/src/generated/api.schemas";
import { REWARD_GROUPS, rewardGroupFor, reorderRewardGroup } from "./reward-groups";

test("every API metric has an activity, with goal rewards beside their activities", () => {
  for (const metric of Object.values(RewardMetricKey)) {
    assert.notEqual(rewardGroupFor(metric), "other", `${metric} needs an explicit category`);
  }
  for (const [activity, goal] of [
    ["telawaPagesToday", "telawaGoalReached"],
    ["scopePagesToday", "scopeGoalReached"],
    ["tafsirAyahsToday", "tafsirGoalReached"],
    ["tadabborNotesToday", "tadabborGoalReached"],
    ["dayGoalPagesToday", "dayGoalReached"],
  ]) assert.equal(rewardGroupFor(activity), rewardGroupFor(goal));
  assert.equal(rewardGroupFor("homeworkGoalReached"), "homework");
  assert.equal(rewardGroupFor("recitedPagesToday"), "recitation");
  assert.equal(rewardGroupFor("levelsClimbedToday"), "recitation");
  assert.equal(rewardGroupFor("onTrackPercent"), "recitation");
});

test("unknown metrics are visible under Other, including object property names", () => {
  for (const metric of ["futureGoalReached", "", "toString", "constructor", "__proto__"]) {
    assert.equal(rewardGroupFor(metric), "other");
  }
});

test("all activity headings and descriptions are translated in English and Arabic", () => {
  for (const language of ["en", "ar"]) {
    const messages = JSON.parse(readFileSync(new URL(`../../i18n/${language}.json`, import.meta.url), "utf8"));
    for (const group of REWARD_GROUPS) {
      assert.ok(messages.rewards.groups[group].title, `${language}: ${group} heading`);
      assert.ok(messages.rewards.groups[group].description, `${language}: ${group} description`);
    }
    assert.ok(messages.rewards.groups.navigation);
    assert.ok(messages.rewards.groups.addToGroup);
  }
});

const items = [
  { id: 1, metric: "telawaPagesToday" },
  { id: 2, metric: "tafsirAyahsToday" },
  { id: 3, metric: "telawaGoalReached" },
  { id: 4, metric: "recitedPagesToday" },
  { id: 5, metric: "tafsirGoalReached" },
  { id: 6, metric: "scopeGoalReached" },
  { id: 7, metric: "newMetric" },
];

test("group reorder preserves every other group's global slots and relative order", () => {
  const ids = reorderRewardGroup(items, "telawa", [6, 1, 3]);
  assert.deepEqual(ids, [6, 2, 1, 4, 5, 3, 7]);
  assert.deepEqual([...ids].sort(), items.map(item => item.id).sort());
  const byId = new Map(items.map(item => [item.id, item]));
  const saved = ids.map(id => byId.get(id)!);
  assert.deepEqual(saved.filter(item => rewardGroupFor(item.metric) === "telawa").map(item => item.id), [6, 1, 3]);
  assert.deepEqual(reorderRewardGroup(saved, "tafsir", [5, 2]), [6, 5, 1, 4, 2, 3, 7]);
});

test("invalid or stale group reorders never lose or duplicate IDs", () => {
  for (const ids of [[3, 1], [3, 1, 1], [3, 1, 2], [3, 1, 6, 9]]) {
    assert.deepEqual(reorderRewardGroup(items, "telawa", ids), items.map(item => item.id));
  }
  assert.deepEqual(reorderRewardGroup(items, "homework", []), items.map(item => item.id));
});

test("new rules and rules edited into another group remain in the complete order", () => {
  const changed = [...items.map(item => item.id === 3 ? { ...item, metric: "tafsirGoalReached" } : item),
    { id: 8, metric: "telawaPagesToday" }];
  assert.deepEqual(reorderRewardGroup(changed, "telawa", [8, 6, 1]), [8, 2, 3, 4, 5, 6, 7, 1]);
  for (const group of REWARD_GROUPS) {
    const ids = changed.filter(item => rewardGroupFor(item.metric) === group).map(item => item.id).reverse();
    const updated = reorderRewardGroup(changed, group, ids);
    assert.equal(new Set(updated).size, changed.length);
    assert.deepEqual([...updated].sort(), changed.map(item => item.id).sort());
  }
});
