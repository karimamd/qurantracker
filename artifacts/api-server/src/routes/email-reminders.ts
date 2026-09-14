/**
 * Public one-click unsubscribe endpoint for reminder emails.
 *
 * The signed token carries only a Clerk user id and an expiry.  This endpoint
 * has no enable operation and never creates a settings row, so a random or
 * expired link cannot opt anyone in.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq } from "drizzle-orm";
import { db, settingsTable } from "@workspace/db";
import { logger } from "../lib/logger";
import { verifyDisableToken } from "../lib/email-progress-reminders";

const router: IRouter = Router();

async function disableReminders(req: Request, res: Response): Promise<void> {
  const token = typeof req.query.token === "string"
    ? req.query.token
    : typeof req.body?.token === "string"
      ? req.body.token
      : "";
  const verified = verifyDisableToken(token);
  if (!verified || verified.userId.startsWith("guest_")) {
    res.status(400).type("text/plain").send("This reminder link is invalid or expired.");
    return;
  }

  const [updated] = await db
    .update(settingsTable)
    .set({ emailProgressRemindersEnabled: false })
    .where(and(eq(settingsTable.userId, verified.userId), eq(settingsTable.emailProgressRemindersEnabled, true)))
    .returning({ id: settingsTable.id });

  logger.info(
    { userId: verified.userId, changed: Boolean(updated) },
    "Progress reminder disable link used",
  );
  res
    .status(200)
    .type("text/html")
    .send("<!doctype html><title>Reminders disabled</title><p>Progress reminders are disabled. / تم إيقاف تذكيرات التقدم.</p>");
}

router.get("/email-reminders/disable", disableReminders);
router.post("/email-reminders/disable", disableReminders);

export default router;