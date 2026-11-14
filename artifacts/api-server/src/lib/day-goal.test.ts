import assert from "node:assert/strict";
import { test } from "node:test";
import { combineDayGoal, homeworkDayTrack, type DayGoalTrackState } from "./day-goal-core";

const track = (key: DayGoalTrackState["key"], target: number, done: number, nextPage: number | null = 10): DayGoalTrackState =>
  ({ key, target, done, nextPage });

test("goal is the sum of track targets when above the minimum", () => {
  const g = combineDayGoal([track("telawa", 5, 2, 40), track("scope", 3, 0, 7), track("homework", 2, 0, 3)], 5);
  assert.equal(g.goal, 10);
  assert.equal(g.extraNeeded, 0);
  assert.equal(g.progress, 2);
  assert.equal(g.nextTrack, "telawa");
  assert.equal(g.nextPage, 40);
});

test("minimum raises the goal; surplus on any track fills the gap but never replaces a missing track", () => {
  const g = combineDayGoal([track("telawa", 1, 4, 41), track("scope", 1, 0, 7), track("homework", 0, 0, null)], 5);
  assert.equal(g.goal, 5);
  assert.equal(g.extraNeeded, 3);
  assert.equal(g.extraDone, 3);
  assert.equal(g.progress, 4);
  assert.equal(g.reached, false);
  assert.equal(g.nextTrack, "scope");
});

test("all tracks met, minimum still open → extra on first track with a next page", () => {
  const g = combineDayGoal([track("telawa", 1, 1, 42), track("scope", 1, 1, 8), track("homework", 0, 0, null)], 5);
  assert.equal(g.progress, 2);
  assert.equal(g.nextTrack, "extra");
  assert.equal(g.nextPage, 42);
});

test("reached caps progress at the goal and clears next", () => {
  const g = combineDayGoal([track("telawa", 2, 6), track("scope", 1, 1), track("homework", 0, 0)], 5);
  assert.equal(g.progress, 5);
  assert.equal(g.reached, true);
  assert.equal(g.nextTrack, "none");
  assert.equal(g.nextPage, null);
});

test("homework: daily share of weekly need, capped by what is still missing", () => {
  // 3 pages × goal 3 = 9/week → ceil(9/7) = 2 per day.
  const t = homeworkDayTrack(3, [
    { pageNumber: 5, weekCount: 1, todayCount: 1 },
    { pageNumber: 6, weekCount: 3, todayCount: 0 },
    { pageNumber: 7, weekCount: 0, todayCount: 0 },
  ]);
  assert.equal(t.target, 2);
  assert.equal(t.done, 1);
  assert.equal(t.nextPage, 7);
  // Only one read missing all week → target 1; reads beyond the weekly need don't count.
  const almost = homeworkDayTrack(3, [
    { pageNumber: 5, weekCount: 5, todayCount: 3 },
    { pageNumber: 6, weekCount: 3, todayCount: 0 },
  ]);
  assert.equal(almost.target, 1);
  assert.equal(almost.done, 1);
  assert.equal(almost.nextPage, null);
});

test("homework: explicit daily goal is independent of weekly need and counts repeats", () => {
  const t = homeworkDayTrack(3, [
    { pageNumber: 5, weekCount: 12, todayCount: 4 },
    { pageNumber: 6, weekCount: 9, todayCount: 2 },
  ], 8);
  assert.equal(t.target, 8);
  assert.equal(t.done, 6);
  assert.equal(t.nextPage, 6);
});

test("homework: custom goal is not capped by weekly share or remaining reads", () => {
  const t = homeworkDayTrack(1, [
    { pageNumber: 8, weekCount: 1, todayCount: 1 },
    { pageNumber: 7, weekCount: 1, todayCount: 1 },
  ], 10);
  assert.equal(t.target, 10);
  assert.equal(t.done, 2);
  assert.equal(t.nextPage, 7);
});

test("homework: next page uses fewest weekly reads, not fewest reads today", () => {
  const t = homeworkDayTrack(3, [
    { pageNumber: 5, weekCount: 10, todayCount: 0 },
    { pageNumber: 8, weekCount: 2, todayCount: 2 },
  ], 8);
  assert.equal(t.nextPage, 8);
  assert.equal(t.done, 2);
  assert.equal(t.target, 8);
});

test("homework: equal weekly reads choose the earliest page regardless of today's reads", () => {
  const pages = [
    { pageNumber: 9, weekCount: 2, todayCount: 0 },
    { pageNumber: 7, weekCount: 2, todayCount: 2 },
    { pageNumber: 8, weekCount: 2, todayCount: 1 },
  ];
  assert.equal(homeworkDayTrack(3, pages, 8).nextPage, 7);
  assert.equal(homeworkDayTrack(3, pages).nextPage, 7);
  const g = combineDayGoal([homeworkDayTrack(3, pages, 8)], 0);
  assert.equal(g.nextTrack, "homework");
  assert.equal(g.nextPage, 7);
});

test("homework: no active pages never blocks the combined goal; zero disables its target", () => {
  assert.deepEqual(homeworkDayTrack(3, [], 8), { key: "homework", target: 0, done: 0, nextPage: null });
  const t = homeworkDayTrack(3, [{ pageNumber: 5, weekCount: 4, todayCount: 2 }], 0);
  assert.equal(t.target, 0);
  assert.equal(t.done, 2);
});
