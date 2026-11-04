---
name: Scope-setup baselines are backdated and not activity
description: Rules for recitation_log rows with isScopeSetup=true (onboarding / My Scope estimates)
---
Scope-setup rows carry a *backdated* recitedAt (user's rough "last recited" estimate). They must never count as real activity: exclude them from rewards, homework completion, streak, daily chart and the activity feed. Keep them in the progress-over-time chart (historical status replay).

When deciding "was the page's current status set by setup?", order logs by id (write order), not recitedAt — a re-run setup can be backdated before a real recitation.

**Why:** user rule "setting up scope shouldn't count into rewards points and always should be an exception"; backdated rows otherwise produce fake streaks and chart spikes.
**How to apply:** any new query over recitation_log that represents user activity must filter isScopeSetup=false.
