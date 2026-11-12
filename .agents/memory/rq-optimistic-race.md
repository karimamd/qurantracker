---
name: React Query optimistic-update race in Reader
description: How rapid mark taps caused clears to flash off, and the pendingMarkCount fix.
---

## The pattern (applies to any screen with rapid optimistic mutations)

When `persistAdd` / `persistRemove` fire, each one:
1. Applies an optimistic local-state update immediately.
2. Calls `addActiveMistake.mutate(...)` / `removeActiveMistake.mutate(...)`.
3. In `onSuccess`, writes the server's authoritative response to the cache via `queryClient.setQueryData(...)`.

The seed `useEffect` watches `activeMistakes` (the React Query cache entry) and re-derives the local `clearedAyahs` / `mistakeAyahs` / `linkAyahs` sets from it.

**Bug**: When two marks fire in rapid succession (A then B):
- A's `onSuccess` fires first and writes A-only server data to cache.
- The seed effect runs, replaces local state with A-only data — wiping B's optimistic update.
- B's mark visually disappears until B's own `onSuccess` arrives.

## Guard: pending-operation counter

```tsx
const pendingMarkCount = useRef(0);
```

- Increment **before** each `mutate` call in `persistAdd` and `persistRemove`.
- Decrement in **both** `onSuccess` and `onError` (use `Math.max(0, prev - 1)` to prevent going negative on edge cases).
- In the seed effect: `if (pendingMarkCount.current > 0) return;`

**Why:** Seeding while a save is pending can erase newer optimistic marks. A counter is necessary but not sufficient: concurrent whole-page responses can arrive out of order, so the last response does not necessarily contain the latest statuses.

## Completion and ordering rules

Use `mutateAsync` promises or hook-level mutation callbacks for per-operation bookkeeping. Do not increment a counter for every tap but decrement it in per-call `mutate` callbacks.

**Why:** TanStack MutationObserver per-call callbacks only fire for the latest observed call when mutations overlap. Earlier calls may succeed without running their callbacks, leaving counters stuck and caches unreconciled.

**How to apply:** Serialize marks and explicit clears in the same mutation scope so the server follows tap order. Ignore intermediate whole-page response snapshots while newer taps are pending. Apply the final response only after all saves for that page settle; retain optimistic page snapshots when navigating during a save.

Reader statuses should remain visible until explicitly cleared or replaced with a different correctness status on that same Ayah. Linking is independent of text correctness.

**Why:** The user explicitly requested that marking one mistake must not remove other Ayahs' green checks and that each Ayah's latest status remains visible unless cleared.

**How to apply:** Re-tapping a correctness status records it again. Linking is the explicit exception: the user requires a second click/touch to remove its color and active mistake entry. A correctness change affects only that Ayah; link toggles and page clearing must share the mark queue so older pending saves cannot restore cleared statuses.

**Why not `isPending` on the mutation hook?** `useMutation`'s `isPending` reflects only the most-recent call on that hook instance. With rapid calls, it drops to `false` when the first call resolves, even if subsequent calls are still in-flight. A ref counter is reliable across all concurrent calls.

## Companion rules (learned when porting the pattern to the Ayah detail screen)

1. **Operation-scoped rollback, never full-snapshot rollback.** On mutation error, undo only that tap's delta against the *latest* local state. Restoring a full pre-tap snapshot lets an older failing request revert newer successful taps (lost update).
2. **Read toggle decisions from a ref mirror, not the render closure.** Keep a `localMarksRef` updated in lockstep with the state; rapid taps within one render otherwise all see the same stale set and make wrong add/remove decisions.
3. **Force re-seed on identity change.** When the screen navigates to a different ayah/page, reset `pendingMarkCount` to 0 and seed unconditionally — otherwise pending mutations from the previous item block seeding and its marks bleed onto the new one.

## Where this applies in the codebase

- `artifacts/quran-tracker/src/pages/reader.tsx` — reader marking and page-state reconciliation.
- `artifacts/quran-tracker/src/pages/ayah-detail.tsx` — `setMark`, `localMarksRef`, seed effect keyed by `globalAyahNumber`.
