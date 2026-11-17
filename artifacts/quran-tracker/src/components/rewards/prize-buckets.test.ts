import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { effectiveBucket, reorderPrizeBucket, isConflict } from "./prize-buckets";

const known = new Set([10, 20]);
const items = [
  { id: 1, bucketId: 10 }, { id: 2, bucketId: null }, { id: 3, bucketId: 20 },
  { id: 4, bucketId: 10 }, { id: 5, bucketId: 99 }, { id: 6, bucketId: 20 },
];

test("old prizes, cleared buckets and missing bucket metadata remain discoverable", () => {
  assert.equal(effectiveBucket(undefined, known), null);
  assert.equal(effectiveBucket(null, known), null);
  assert.equal(effectiveBucket(99, known), null);
  assert.equal(effectiveBucket(10, known), 10);
});

test("reordering filtered rewards preserves all other bucket slots", () => {
  assert.deepEqual(reorderPrizeBucket(items, 10, known, [4, 1]), [4, 2, 3, 1, 5, 6]);
  assert.deepEqual(reorderPrizeBucket(items, 20, known, [6, 3]), [1, 2, 6, 4, 5, 3]);
  assert.deepEqual(reorderPrizeBucket(items, null, known, [5, 2]), [1, 5, 3, 4, 2, 6]);
});

test("stale or invalid reorder payloads never drop or duplicate prizes", () => {
  for (const ids of [[4], [4, 4], [4, 3], [4, 1, 7], []]) {
    assert.deepEqual(reorderPrizeBucket(items, 10, known, ids), items.map(p => p.id));
  }
  const moved = items.map(p => p.id === 1 ? { ...p, bucketId: 20 } : p);
  assert.deepEqual(reorderPrizeBucket(moved, 10, known, [4, 1]), moved.map(p => p.id));
});

test("deleting a bucket keeps its prizes ordered among ungrouped rewards", () => {
  const remaining = new Set([20]);
  assert.deepEqual(items.filter(p => effectiveBucket(p.bucketId, remaining) === null).map(p => p.id), [1, 2, 4, 5]);
  const order = reorderPrizeBucket(items, null, remaining, [5, 4, 2, 1]);
  assert.deepEqual([...order].sort(), items.map(p => p.id).sort());
});

test("duplicate-name responses are recognized without hiding unrelated failures", () => {
  assert.equal(isConflict({ status: 409 }), true);
  for (const e of [null, "409", { status: 500 }, new Error("network")]) assert.equal(isConflict(e), false);
});

test("bucket management and safe removal copy is translated in both languages", () => {
  for (const lang of ["en", "ar"]) {
    const labels = JSON.parse(readFileSync(new URL(`../../i18n/${lang}.json`, import.meta.url), "utf8")).rewards.prizeBuckets;
    for (const key of ["manageTitle", "manageDescription", "bucketLabel", "ungrouped", "all", "create", "rename",
      "remove", "removeTitle", "removeDescription", "duplicate", "prizeChangeFailed", "prizesLoadFailed"]) {
      assert.ok(labels[key], `${lang}: ${key}`);
    }
  }
});
