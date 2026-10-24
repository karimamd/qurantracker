import { test } from "node:test";
import assert from "node:assert/strict";
import { countRecitationActivity } from "./recitation-activity";

test("three identical recitations each earn activity credit", () => {
  const attempts = Array.from({ length: 3 }, () => ({
    pageNumber: 10,
    quality: "good",
  }));
  assert.deepEqual(countRecitationActivity(attempts), {
    recitedPagesToday: 3,
    recitedGoodPlusToday: 3,
    recitedExcellentToday: 0,
  });
});

test("quality-specific credit uses each attempt, not the page's final quality", () => {
  const attempts = ["excellent", "excellent", "good", "hard", "relearn"].map(
    quality => ({ pageNumber: 10, quality }),
  );
  assert.deepEqual(countRecitationActivity(attempts), {
    recitedPagesToday: 5,
    recitedGoodPlusToday: 3,
    recitedExcellentToday: 2,
  });
});

test("removing an attempt removes only its activity credit", () => {
  const attempts = [
    { quality: "excellent" },
    { quality: "good" },
    { quality: "excellent" },
  ];
  assert.deepEqual(countRecitationActivity(attempts.slice(0, -1)), {
    recitedPagesToday: 2,
    recitedGoodPlusToday: 2,
    recitedExcellentToday: 1,
  });
});

test("no attempts means no activity credit", () => {
  assert.deepEqual(countRecitationActivity([]), {
    recitedPagesToday: 0,
    recitedGoodPlusToday: 0,
    recitedExcellentToday: 0,
  });
});

test("scope setup never counts, including excellent statuses and repeated setup", () => {
  assert.deepEqual(countRecitationActivity([
    { quality: "excellent", isScopeSetup: true },
    { quality: "excellent", isScopeSetup: true },
    { quality: "good", isScopeSetup: true },
  ]), {
    recitedPagesToday: 0,
    recitedGoodPlusToday: 0,
    recitedExcellentToday: 0,
  });
});

test("real repeated recitations still count alongside setup baselines", () => {
  assert.deepEqual(countRecitationActivity([
    { quality: "excellent", isScopeSetup: true },
    { quality: "good" },
    { quality: "good", isScopeSetup: false },
    { quality: "good", isScopeSetup: false },
  ]), {
    recitedPagesToday: 3,
    recitedGoodPlusToday: 3,
    recitedExcellentToday: 0,
  });
});
