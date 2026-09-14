---
name: Reminder digests are current-day only
description: Why scheduled progress reminders must not support historical backfill with the current mutable data model.
---

Progress reminder runs are intentionally limited to the current day. Do not add a date/backfill flag unless the product first stores immutable daily snapshots of the inputs.

**Why:** Homework completion, active Khatmah and in-scope cycles, goals, and coverage all change over time. Reconstructing an old digest from current rows can include future activity, select the wrong cycle, suppress a reminder incorrectly, or send duplicate/misleading mail.

**How to apply:** Derive the digest date and idempotency key from the worker's current clock. If historical reporting becomes necessary, design snapshot storage and backfill semantics explicitly before exposing a date parameter.