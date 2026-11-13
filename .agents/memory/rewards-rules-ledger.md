---
name: Rewards rules ledger semantics
description: How user-defined reward rules write points to the ledger; read before changing rule evaluation, backups, or reward history.
---
Points come from user-editable rules evaluated server-side against live metrics, not from per-action hooks.

- Daily rules upsert one ledger row per rule per day (today only); the row is deleted when today's points fall to 0, so undo rolls back. Past days are frozen — editing a rule affects today onward.
- One-time goals insert once and are never revoked. Deleting a rule keeps earned points; pausing a daily rule removes today's points.
- Legacy point settings are converted to rules exactly once per user (settings flag), and the legacy ledger metric keys stay as history.
- Ledger metric for a rule embeds the rule id, so backup import must remap ids; events of deleted rules get a non-numeric key so they can never attach to a future rule.
- Activity rewards must count every recorded recitation, even when the page and status are identical. Quality-specific activity rewards use each attempt's quality; net status improvement still uses distinct pages.
  **Why:** the user expects three same-page, same-status Reader marks to earn three activity points, matching homework's three recorded reads.
- Scope setup is always an exception: assigning initial statuses must never earn rewards, including overall/status thresholds, streaks, or ordered-coverage rewards. Later genuine recitations remain eligible.
  **Why:** the user explicitly said "setting up scope shouldn't count into rewards points and always should be an exception".
  **How to apply:** preserve the setup/activity distinction across backups and account migration; merely skipping reward sync on submission is insufficient because later reward reads recalculate eligibility.

**Why:** the user wanted rewards "customizable, manageable (add or delete easily)", including goals on overall dashboard metrics (on-track %, overdue pages) that drift with time — so evaluation also runs on rewards-page reads, not just on actions.
**How to apply:** any new action that changes a metric must call the rules sync and invalidate both the rewards summary and rules queries on the client.

Earnings from before the detailed points log were stored only as per-rule daily totals, not individual award timestamps. Keep these visibly labeled as combined historical totals.

**Why:** the user requested a granular log, but reconstructing individual old awards would invent records that were never saved.
**How to apply:** preserve the distinction through backups and future history changes; do not present older daily totals as individual activity awards.
