---
name: Auto-expire must key on recitedAt
description: Why the 14-day ayah-mark expiry filter uses recitedAt, and how "checks vanish after tapping" was really a server filter bug.
---

The auto-expire filter for active ayah marks must compare `recitedAt` (refreshed on every re-tap), never `createdAt`.

**Why:** Re-tapping an existing active mark refreshes the same row instead of inserting a new one, so `createdAt` stays old. With auto-expire on, a `createdAt` filter hid the mark the user had just placed. The next whole-page server response then wiped the optimistic green check. This happened in production (the user has auto-expire on and hundreds of old active "cleared" rows), and it looked like a client race. Client-side race fixes did not help.

**How to apply:** If reader marks "disappear after saving", first query production: is `auto_expire_ayah_marks` on, and are there active rows with old `created_at` but recent `recited_at`? Check the server's list response before changing client reconciliation. Any new expiry logic must use the latest-affirmation timestamp.
