import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseHomeworkNextAction as choose, type HomeworkActionPage } from "./homework-next-action-core";
import type { DayGoalTrackState } from "./day-goal-core";

const settings = {
  actionGoalOrder: [] as string[], homeworkDailyReadGoal: 4,
  homeworkHifzDailyReadGoal: 2, homeworkRevisionDailyReadGoal: 2, homeworkWeeklyReadGoal: 3,
};
const page = (pageNumber: number, patch: Partial<HomeworkActionPage> = {}): HomeworkActionPage => ({
  pageNumber, homeworkId: 1, homeworkTitle: "Test", type: "memorize",
  quality: "good", weekCount: 2, lastReadAt: "2026-11-20T12:00:00Z", active: true, ...patch,
});
const track = (key: DayGoalTrackState["key"] = "homework", done = 0): DayGoalTrackState =>
  ({ key, target: 4, done, nextPage: 1 });

test("daily goal first: least weekly reads and lowest page tie, not incomplete status", () => {
  const result = choose([page(1, { quality: "hard", weekCount: 5 }), page(7), page(4)], [track()], settings);
  assert.equal(result?.reason, "daily-read");
  assert.equal(result?.page.pageNumber, 4);
});
test("explicit daily goal still offers reads after the weekly quota is met", () => {
  assert.equal(choose([page(2, { weekCount: 8 })], [track()], settings)?.reason, "daily-read");
});
test("daily goal met or disabled selects first incomplete in supplied homework order", () => {
  const pages = [page(20, { homeworkId: 1 }), page(25, { quality: "hard" }), page(1, { homeworkId: 2, quality: "relearn" })];
  for (const tracks of [[track("homework", 4)], []]) {
    const next = choose(pages, tracks, settings);
    assert.equal(next?.reason, "incomplete");
    assert.equal(next?.page.pageNumber, 25);
  }
});
test("ungraded is incomplete; good and excellent are complete", () => {
  const next = choose([page(1, { quality: "excellent" }), page(2, { quality: null }), page(3, { quality: "hard" })], [], settings);
  assert.equal(next?.page.pageNumber, 2);
});
test("all complete falls back to longest since last actual read, not highest page", () => {
  const next = choose([page(30), page(2, { lastReadAt: "2026-10-01T12:00:00Z" }), page(90)], [], settings);
  assert.equal(next?.reason, "review");
  assert.equal(next?.page.pageNumber, 2);
});
test("never read precedes dated reads, and ties preserve homework order", () => {
  assert.equal(choose([page(9), page(7, { lastReadAt: null }), page(1, { lastReadAt: null })], [], settings)?.page.pageNumber, 7);
});
test("separate goals honor type, completion, and saved goal priority", () => {
  const pages = [page(1), page(9, { type: "revise" })];
  assert.equal(choose(pages, [track("homeworkHifz", 4), track("homeworkRevision")], settings)?.page.pageNumber, 9);
  assert.equal(choose(pages, [track("homeworkHifz"), track("homeworkRevision")],
    { ...settings, actionGoalOrder: ["homeworkRevision", "homeworkHifz"] })?.page.pageNumber, 9);
});
test("an unrelated pending category does not redirect outside this homework", () => {
  assert.equal(choose([page(1, { quality: "relearn" })], [track("homeworkRevision")], settings)?.reason, "incomplete");
});
test("overdue homework reads cannot falsely advance today's active homework goal", () => {
  assert.equal(choose([page(1, { active: false })], [track()], settings)?.reason, "review");
});
test("automatic daily share still respects the remaining weekly need", () => {
  assert.equal(choose([page(1, { weekCount: 3 })], [track()], { ...settings, homeworkDailyReadGoal: null })?.reason, "review");
});
test("empty homework has no action, and selection never mutates progress", () => {
  assert.equal(choose([], [], settings), null);
  const pages = [page(9), page(1)];
  const before = JSON.stringify(pages);
  choose(pages, [track()], settings);
  assert.equal(JSON.stringify(pages), before);
});
