import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeStreak,
  multiplierFor,
  nextTierFor,
  normaliseTiers,
  shiftDayKey,
  streakBonusPoints,
  type RecordedStatus,
} from "./goal-streaks-core";

const TODAY = "2026-11-14";
const days = (entries: Array<[number, RecordedStatus]>) =>
  new Map(entries.map(([offset, s]) => [shiftDayKey(TODAY, -offset), s]));
const tiers = [{ minDays: 7, multiplier: 2 }, { minDays: 3, multiplier: 1.5 }];

test("shiftDayKey crosses month boundaries", () => {
  assert.equal(shiftDayKey("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDayKey("2026-12-31", 1), "2027-01-01");
});

test("streak includes today only when met", () => {
  const h = days([[1, "met"], [2, "met"]]);
  assert.equal(computeStreak(h, TODAY, "met"), 3);
  assert.equal(computeStreak(h, TODAY, "unmet"), 2);
  assert.equal(computeStreak(h, TODAY, "off"), 2);
});

test("off days are skipped, missing days break the streak", () => {
  assert.equal(computeStreak(days([[1, "met"], [2, "off"], [3, "met"], [5, "met"]]), TODAY, "met"), 3);
  assert.equal(computeStreak(new Map(), TODAY, "met"), 1);
});

test("highest reached tier applies", () => {
  assert.equal(multiplierFor(tiers, 2), 1);
  assert.equal(multiplierFor(tiers, 3), 1.5);
  assert.equal(multiplierFor(tiers, 6), 1.5);
  assert.equal(multiplierFor(tiers, 30), 2);
  assert.deepEqual(nextTierFor(tiers, 3), { minDays: 7, multiplier: 2 });
  assert.equal(nextTierFor(tiers, 7), null);
});

test("a missed yesterday resets the multiplier regardless of an older long streak", () => {
  const history = days(Array.from({ length: 10 }, (_, i) => [i + 2, "met"] as [number, RecordedStatus]));
  const streak = computeStreak(history, TODAY, "unmet");
  assert.equal(streak, 0);
  assert.equal(multiplierFor(tiers, streak), 1);
  assert.equal(streakBonusPoints(10, multiplierFor(tiers, streak)), 0);
  const restarted = computeStreak(history, TODAY, "met");
  assert.equal(restarted, 1);
  assert.equal(multiplierFor(tiers, restarted), 1);
});

test("multipliers advance only when the current streak actually reaches each tier", () => {
  for (const [previousDays, before, after] of [[2, 1, 1.5], [6, 1.5, 2]]) {
    const history = days(Array.from({ length: previousDays }, (_, i) => [i + 1, "met"] as [number, RecordedStatus]));
    const pendingStreak = computeStreak(history, TODAY, "unmet");
    assert.equal(multiplierFor(tiers, pendingStreak), before);
    assert.equal(nextTierFor(tiers, pendingStreak)?.minDays, previousDays + 1);
    const metStreak = computeStreak(history, TODAY, "met");
    assert.equal(multiplierFor(tiers, metStreak), after);
  }
});

test("tiers are sorted, de-duplicated and validated", () => {
  assert.deepEqual(normaliseTiers([{ minDays: 7, multiplier: 2 }, { minDays: 3, multiplier: 1.555 }, { minDays: 1, multiplier: 3 }, { minDays: 4, multiplier: 0.5 }]),
    [{ minDays: 3, multiplier: 1.56 }, { minDays: 7, multiplier: 2 }]);
});

test("bonus is the rounded extra over the base points", () => {
  assert.equal(streakBonusPoints(5, 1.5), 3);
  assert.equal(streakBonusPoints(5, 2), 5);
  assert.equal(streakBonusPoints(0, 2), 0);
  assert.equal(streakBonusPoints(5, 1), 0);
});
