---
name: Goal streaks and multipliers
description: How per-goal streaks are recorded and how streak multipliers pay out; read before changing goal metrics, reward sync, or streak display.
---
Every daily goal (day, Khatmah, in-scope, homework, tafseer, Tadabbor) has a streak of consecutive met days. One global, user-editable tier list (default 3 days ×1.5, 7 days ×2) multiplies that day's goal-reached rule points.

- Today's status is recorded only by the rewards sync (met/off upsert, unmet deletes). Past days are frozen. Off days (target 0) are skipped; any other missing day breaks the streak, including days the app was never opened.
- Pre-feature history is seeded at read time only from goal-reached points already in the ledger; nothing else is reconstructed (no stored past targets).
- The bonus is a separate ledger row per goal per day (no rule id, so backups need no remap) so it appears in the points log; the label snapshot encodes multiplier and streak length for display.
- All *GoalReached metrics come from one goal-status computation; don't reintroduce per-source goal flags or the streak record and rewards can disagree.
- Multipliers use only the current streak number, never a projected streak including an unmet today. A missed previous day resets the streak to zero and multiplier to ×1; reaching today then starts at day 1. Show ×1 explicitly, not a future tier in its place.
  **Why:** the user explicitly required the multiplier to reset after a missed day and change only based on the daily streak number.
- Actions should clearly show each goal's reaching reward × its current multiplier before the goal, similar to Rewards, to motivate completing it.
  **Why:** the user requested this reward presentation on Actions.

**Why:** the user asked for streaks on all goals with configurable multipliers ("3 days 1.5x, 7+ days 2x") that show in the logs, with the streak beside each goal and the multiplier in small text below.
**How to apply:** a new daily goal needs a goal key, a *GoalReached metric, backup enum entries, and a badge in Actions.
