import { test } from "node:test";
import assert from "node:assert/strict";
import { computeHomeworkPacing, type PacingPage } from "./homework-pacing-core";

const now = new Date("2026-11-26T12:00:00Z");
const recent = new Date("2026-11-25T12:00:00Z");
const today = new Date("2026-11-26T10:00:00Z");
const old = new Date("2026-11-18T12:00:00Z");
const dueDate = new Date("2026-11-28T00:00:00Z");
function pages(count: number): PacingPage[] {
  return Array.from({ length: count }, (_, i) => ({
    pageNumber: i + 1, dueDate,
    before: { quality: "hard", at: recent }, current: { quality: "hard", at: recent },
  }));
}
test("six unfinished pages over three inclusive days requires two today", () => {
  assert.deepEqual(computeHomeworkPacing(true, pages(6), now),
    { enabled: true, target: 2, done: 0, remaining: 6, nextPage: 1 });
});
test("rounds up and disabled goal has no target or next action", () => {
  assert.equal(computeHomeworkPacing(true, pages(7), now).target, 3);
  assert.equal(computeHomeworkPacing(false, pages(7), now).target, 0);
  assert.equal(computeHomeworkPacing(false, pages(7), now).nextPage, null);
});
test("completing pages advances progress without reducing today's target", () => {
  const p = pages(6);
  p[0].current = { quality: "good", at: today };
  let result = computeHomeworkPacing(true, p, now);
  assert.equal(result.target, 2); assert.equal(result.done, 1); assert.equal(result.nextPage, 2);
  p[1].current = { quality: "excellent", at: today };
  result = computeHomeworkPacing(true, p, now);
  assert.equal(result.target, 2); assert.equal(result.done, 2); assert.equal(result.nextPage, null);
});
test("ungraded and stale green pages need work, recently green pages do not", () => {
  const p = pages(4);
  p[0].before = p[0].current = null;
  p[1].before = p[1].current = { quality: "good", at: old };
  p[2].before = p[2].current = { quality: "excellent", at: recent };
  p[3].before = p[3].current = { quality: "good", at: recent };
  assert.equal(computeHomeworkPacing(true, p, now).remaining, 2);
  assert.equal(computeHomeworkPacing(true, p, now).target, 1);
});
test("newer Hard supersedes an older green status and undo can remove progress", () => {
  const p = pages(3);
  p[0].current = { quality: "good", at: today };
  assert.equal(computeHomeworkPacing(true, p, now).done, 1);
  p[0].current = { quality: "hard", at: today };
  assert.equal(computeHomeworkPacing(true, p, now).done, 0);
});
test("due today uses one day, overdue assignments are excluded", () => {
  const p = pages(3).map(p => ({ ...p, dueDate: new Date("2026-11-26T00:00:00Z") }));
  assert.equal(computeHomeworkPacing(true, p, now).target, 3);
  assert.equal(computeHomeworkPacing(true, p, new Date("2026-11-27T00:00:00Z")).target, 0);
});
test("recalculates the next day based on remaining work", () => {
  const p = pages(6);
  p[0].before = p[0].current = { quality: "good", at: today };
  p[1].before = p[1].current = { quality: "good", at: today };
  const result = computeHomeworkPacing(true, p, new Date("2026-11-27T12:00:00Z"));
  assert.equal(result.target, 2); assert.equal(result.done, 0); assert.equal(result.remaining, 4);
});
test("overlapping pages count once using the earliest deadline", () => {
  const p = pages(3);
  p.push({ ...p[0], dueDate: new Date("2026-11-26T00:00:00Z") });
  const result = computeHomeworkPacing(true, p, now);
  assert.equal(result.remaining, 3);
  assert.equal(result.target, 2); // one due today plus ceil(2 / 3)
  assert.equal(result.nextPage, 1);
});
test("setup estimates never count as recently achieved green", () => {
  const p = pages(1);
  p[0].before = p[0].current = { quality: "good", at: recent, setup: true };
  assert.equal(computeHomeworkPacing(true, p, now).remaining, 1);
});
test("empty homework produces no actionable target", () => {
  assert.equal(computeHomeworkPacing(true, [], now).target, 0);
});
test("a green status older than seven days during today is still counted after renewal", () => {
  const p = pages(1);
  p[0].before = p[0].current = { quality: "good", at: new Date("2026-11-19T09:00:00Z") };
  assert.equal(computeHomeworkPacing(true, p, now).target, 1);
  p[0].current = { quality: "good", at: today };
  const result = computeHomeworkPacing(true, p, now);
  assert.equal(result.target, 1); assert.equal(result.done, 1);
});
test("fixing a regression today retains its target and credits completion", () => {
  const p = pages(1);
  p[0].before = { quality: "good", at: recent };
  p[0].neededToday = true;
  p[0].current = { quality: "good", at: today };
  assert.equal(computeHomeworkPacing(true, p, now).target, 1);
  assert.equal(computeHomeworkPacing(true, p, now).done, 1);
});
