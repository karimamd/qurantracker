import test from "node:test";
import assert from "node:assert/strict";
import { selectNextTafsir } from "./tafsir-queue";

test("selects the first never-read ayah in Quran order, within scope only", () => {
  const result = selectNextTafsir([9, 3, 4, 3], [
    { globalAyahNumber: 3, lastReadAt: "2026-01-01T00:00:00Z" },
    { globalAyahNumber: 1, lastReadAt: "2025-01-01T00:00:00Z" },
  ]);
  assert.equal(result.nextAyahNumber, 4);
  assert.equal(result.unreadAyahs, 2);
  assert.equal(result.scopeAyahs, 3);
  assert.equal(result.nextIsReread, false);
});

test("once all read, selects oldest latest reading, not oldest historical entry", () => {
  const result = selectNextTafsir([1, 2, 3], [
    { globalAyahNumber: 1, lastReadAt: "2025-01-01T00:00:00Z" },
    { globalAyahNumber: 1, lastReadAt: "2026-03-01T00:00:00Z" },
    { globalAyahNumber: 2, lastReadAt: "2026-02-01T00:00:00Z" },
    { globalAyahNumber: 3, lastReadAt: "2026-02-01T00:00:00Z" },
  ]);
  assert.equal(result.nextAyahNumber, 2);
  assert.equal(result.nextIsReread, true);
  assert.equal(result.nextLastReadAt, "2026-02-01T00:00:00.000Z");
  assert.equal(result.unreadAyahs, 0);
});

test("empty scope has no recommendation even with reading history", () => {
  assert.deepEqual(selectNextTafsir([], [{ globalAyahNumber: 1, lastReadAt: new Date() }]), {
    scopeAyahs: 0, unreadAyahs: 0, nextAyahNumber: null, nextIsReread: false, nextLastReadAt: null,
  });
});
