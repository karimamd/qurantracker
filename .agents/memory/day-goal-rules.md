---
name: Day goal rules
description: How the combined day goal (Actions tab) is computed and why; read before changing day-goal math, targets, or the Reader toast.
---
Day goal = max(minimum, Khatmah target + in-scope target + homework daily share). Each track counts only up to its own target; surplus pages fill only the gap the minimum adds, so a heavy Khatmah day can never stand in for skipped homework.

**Why:** the user wanted one goal that covers all three reading tracks, with an adjustable minimum (default 5). The "surplus only fills the minimum gap" rule was my interpretation, chosen so each track stays required.

**How to apply:**
- Homework daily share = min(reads still missing before today, ceil(pages × weekly goal ÷ 7)). Today's homework done counts only reads a page still needed.
- No day-goal bonus rule is auto-seeded. The toast shows a bonus only if the user created a `dayGoalReached` rule.
- The Reader toast covers the Khatmah, in-scope and day goals (user asked for all three). It fires only on a false→true flip after an action on that screen, never on load; several flips in one action merge into one toast. The baseline must come from a fresh fetch because the persisted cache can hold an older day's state.
- The day-goal query isn't invalidated by every screen, so consumers use staleTime 0 / refetchOnMount "always".
