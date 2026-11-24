/**
 * /api/settings — read/update the per-user preferences row.
 *
 * Wraps lib/progress-helpers.getSettings() so a settings row is created on
 * first read. PATCH accepts a Zod-validated partial. The row is uniquely
 * keyed by userId (see lib/db/src/schema/settings.ts), which is the safety
 * net if two parallel first-reads race into the select-then-insert in
 * getSettings — one of them will surface a unique-violation.
 *
 * Changes to {excellent,good,hard,relearn}Days take effect for FUTURE
 * recitations only — past due dates are preserved as logged. Language
 * changes are mirrored client-side by App.tsx → LanguageSync.
 */
import { Router, type IRouter } from "express";
import { db, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { UpdateSettingsBody, GetSettingsResponse, UpdateSettingsResponse } from "@workspace/api-zod";
import { getSettings } from "../lib/progress-helpers";
import { syncRewardRules } from "../lib/rewards";
import { normaliseTiers } from "../lib/goal-streaks-core";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();

router.get("/settings", requireAuth, async (req, res): Promise<void> => {
  const settings = await getSettings(req.userId!);
  res.json(GetSettingsResponse.parse(settings));
});

router.patch("/settings", requireAuth, async (req, res): Promise<void> => {
  const parsed = UpdateSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  for (const key of ["tafsirFontSize", "tadabborFontSize"] as const) {
    if (parsed.data[key] !== undefined && !Number.isInteger(parsed.data[key])) {
      res.status(400).json({ error: `${key} must be a whole number` });
      return;
    }
  }
  for (const key of ["rewardPrizeOrder", "rewardRuleOrder"] as const) {
    const order = parsed.data[key];
    if (order && (order.some(id => !Number.isSafeInteger(id)) || new Set(order).size !== order.length)) {
      res.status(400).json({ error: `${key} must contain distinct whole-number IDs` });
      return;
    }
  }
  if (parsed.data.actionGoalOrder && new Set(parsed.data.actionGoalOrder).size !== parsed.data.actionGoalOrder.length) {
    res.status(400).json({ error: "actionGoalOrder must contain distinct goal keys" });
    return;
  }
  if (parsed.data.goalStreakTiers !== undefined) {
    const tiers = parsed.data.goalStreakTiers;
    if (tiers.some(t => !Number.isInteger(t.minDays)) || new Set(tiers.map(t => t.minDays)).size !== tiers.length) {
      res.status(400).json({ error: "goalStreakTiers need distinct whole-number day counts" });
      return;
    }
    parsed.data.goalStreakTiers = normaliseTiers(tiers);
  }
  if (parsed.data.tafsirDailyGoal !== undefined && !Number.isInteger(parsed.data.tafsirDailyGoal)) {
    res.status(400).json({ error: "tafsirDailyGoal must be a whole number" });
    return;
  }
  if (parsed.data.tadabborDailyGoal !== undefined && !Number.isInteger(parsed.data.tadabborDailyGoal)) {
    res.status(400).json({ error: "tadabborDailyGoal must be a whole number" });
    return;
  }
  for (const key of ["homeworkDailyReadGoal", "homeworkHifzDailyReadGoal", "homeworkRevisionDailyReadGoal"] as const) {
    if (parsed.data[key] != null && !Number.isInteger(parsed.data[key])) {
      res.status(400).json({ error: `${key} must be a whole number` });
      return;
    }
  }

  // Cross-field guard: when both thresholds are supplied together,
  // enforce hardMax >= goodMax server-side so the quality ladder is
  // always well-ordered regardless of what the client sends.
  const { mistakesGoodMax, mistakesHardMax } = parsed.data;
  if (
    mistakesGoodMax !== undefined &&
    mistakesHardMax !== undefined &&
    mistakesHardMax < mistakesGoodMax
  ) {
    res.status(400).json({
      error: "mistakesHardMax must be >= mistakesGoodMax",
    });
    return;
  }

  const current = await getSettings(req.userId!);
  const [updated] = await db
    .update(settingsTable)
    .set(parsed.data)
    .where(eq(settingsTable.id, current.id))
    .returning();

  // Settings such as the Telawa daily goal or spaced-repetition day
  // buffers feed reward metrics (goal reached, delayed pages) — re-evaluate
  // today's rule points. Non-fatal like all reward writes.
  await syncRewardRules(req.userId!);

  res.json(UpdateSettingsResponse.parse(updated));
});

export default router;
