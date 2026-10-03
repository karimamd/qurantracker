---
name: Reminder email scheduling
description: Why daily reminder emails need a user-created Scheduled Deployment, and the known delivery blockers.
---
The main app is an autoscale deployment, which scales to zero, so an in-process timer would miss sends. The reminder job only runs if a Replit Scheduled Deployment runs the bundled CLI daily, before 23:59 UTC (digests are computed per UTC day). The agent cannot create that deployment from code; the user adds it in the Publishing pane.

**Why:** On 2026-10-03 production had one opted-in account and zero send-ledger rows. The job had never run.

**How to apply:** If the user says reminders aren't arriving, check the production send ledger first. No rows means nothing is triggering the job. `failed` rows hold the Resend error in lastError.

Other blockers seen:
- The Resend connection is API-key type. The user once saved a non-API-key value, and Resend returned 400 "API key is invalid". Only the user can replace it.
- The sandbox sender onboarding@resend.dev only delivers to the Resend account owner's address. Other users need a verified domain in Resend, plus RESEND_FROM_EMAIL updated to use it.
