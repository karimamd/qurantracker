---
name: Day goal rules
description: How the combined day goal (Actions tab) is computed and why; read before changing day-goal math, targets, or the Reader toast.
---
Day goal = max(minimum, Khatmah target + in-scope target + homework daily target). Each track counts only up to its own target; surplus pages fill only the gap the minimum adds, so a heavy Khatmah day can never stand in for skipped homework.

Homework pacing is a separate optional daily quality goal. Every page without a Good or Excellent status set within the last seven days needs work, including ungraded pages and old green statuses.

**Why:** the user requested deadline-based pacing and explicitly selected “all without recent green status,” not only recent Hard/Relearn pages.

**How to apply:** round unfinished pages divided by inclusive days remaining up; keep the daily target from shrinking as pages become green, and recalculate for the following day. Keep it configurable in Settings and within Actions' ordered single-button goals, separate from homework read quotas. Overlapping assignments share a page at its earliest deadline; overdue assignments no longer pace future practice.

**Why:** the user wanted one goal that covers all three reading tracks, with an adjustable minimum (default 5). The "surplus only fills the minimum gap" rule was my interpretation, chosen so each track stays required.

**How to apply:**
- By default, homework daily share = min(reads still missing before today, ceil(pages × weekly goal ÷ 7)). Today's homework done counts only reads a page still needed.
- The user requested an independently configurable daily homework goal, without changing the weekly per-page targets. With an explicit daily target, count all today's reads/recitations of active homework pages, including repeats after weekly quotas are met. No active homework means target 0.
  **Why:** the user did not want the weekly page targets to determine their daily practice goal.
- Edit the daily homework reading target only in Settings; Actions displays progress and reading actions, not a goal editor.
  **Why:** the user explicitly said goal configuration belongs in Settings for consistency with the other goals.
- The homework reading link in Actions chooses the active homework page with the fewest weekly homework reads, breaking ties by lowest page number, not by today's reads.
  **Why:** the user requested least-read homework first and earliest page number on ties.
- Every goal shown in Actions must be configurable in Settings, with a link from Actions to change it there.
  **Why:** the user requested consistent configuration for all goals, not just homework.
  **How to apply:** include active Khatmah and in-scope overrides, not merely their shared default, alongside homework, daily minimum, tafseer and Tadabbor goals.
- Show Tafseer and Tadabbor as detail rows in the same Actions card as the reading/homework goals. There must be only one big green next-action button across all goal types; its choice follows the user's saved goal order and skips completed goals.
  **Why:** the user explicitly requested one button for reading, reciting, Tafseer, Tadabbor and the other goals, with the rest as details.
  **How to apply:** changing priority must change both the visible detail order and the next action. Keep the priority of disabled goals when switching modes; configuration still belongs in Settings.
- The ordered Actions goal panel belongs only on Actions. Dashboard must retain its own overview cards, not duplicate Actions.
  **Why:** the user corrected the earlier duplication, saying it was not meant.
- Homework daily goals must offer one overall goal or independent Hifz and Revision goals (or Off), with configuration in Settings. Only the selected, configured goals belong on Actions; organize daily-goal settings by activity.
  **Why:** the user requested a choice between overall and split homework goals and asked to hide unset goals.
  **How to apply:** preserve inactive targets when switching modes. Active pages shared by Hifz and Revision qualify for both split goals, but only once for the overall goal, as specified in the approved plan.
- No day-goal bonus rule is auto-seeded. The toast shows a bonus only if the user created a `dayGoalReached` rule.
- The Reader toast covers the Khatmah, in-scope and day goals (user asked for all three). It fires only on a false→true flip after an action on that screen, never on load; several flips in one action merge into one toast. The baseline must come from a fresh fetch because the persisted cache can hold an older day's state.
- The day-goal query isn't invalidated by every screen, so consumers use staleTime 0 / refetchOnMount "always".
- Homework next-action buttons prioritize the configured **daily** homework goals, not weekly per-page completion. After reading goals are met, choose the first incomplete page in homework order; when none remain, revisit the page longest since its last actual read or recitation.
  **Why:** the user explicitly chose daily goals and clarified that “furthest read page” means longest time since last read, not highest page number.
  **How to apply:** a detail-page button stays within that homework; the main homework button can choose across sessions. Preserve the existing least-weekly-reads/lowest-page tie rule for unfinished daily reading goals.
