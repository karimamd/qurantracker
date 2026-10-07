import assert from "node:assert/strict";
import { test } from "node:test";
import { orderedReading } from "./ordered-reading";

const today = new Date("2026-10-07T00:00:00Z");
function events(pages: number[], day = "2026-10-07") {
  return pages.map((pageNumber, id) => ({
    pageNumber, id, readAt: new Date(`${day}T10:00:${String(id).padStart(2, "0")}Z`),
  }));
}

test("early reads never become deferred credit; rereading next advances", () => {
  const result = orderedReading([10, 20, 30], events([30, 10, 10, 20]), today);
  assert.equal(result.count, 2);
  assert.equal(result.readToday, 2);
  assert.deepEqual([...result.covered], [10, 20]);
  assert.equal(orderedReading([10, 20, 30], events([30, 10, 20, 30]), today).count, 3);
});

test("previous-day coverage advances cursor but not today's count", () => {
  const result = orderedReading([10, 20, 30], [
    ...events([10], "2026-10-06"), ...events([10, 30, 20]),
  ], today);
  assert.equal(result.count, 2);
  assert.equal(result.readToday, 1);
});

test("chronology, rather than query/source order, determines credit", () => {
  const result = orderedReading([10, 20, 30], events([10, 20, 30]).reverse(), today);
  assert.equal(result.count, 3);
});

test("rotation respects its start page and wraparound; duplicates do not count", () => {
  const result = orderedReading([603, 604, 1, 2], events([604, 603, 604, 1, 1, 2, 603]), today);
  assert.equal(result.count, 4);
  assert.equal(result.readToday, 4);
});

test("undo removes coverage and empty scope earns nothing", () => {
  assert.equal(orderedReading([10, 20, 30], events([10, 20]), today).count, 2);
  assert.equal(orderedReading([10, 20, 30], events([10]), today).count, 1);
  assert.equal(orderedReading([], events([10]), today).readToday, 0);
});
