import { Router, type IRouter } from "express";
import { and, eq, inArray, max } from "drizzle-orm";
import {
  db, homeworkSessionsTable, homeworkItemsTable, pageProgressTable,
  recitationLogTable, telawaLogTable, telawaScopeLogTable,
} from "@workspace/db";
import { GetHomeworkNextActionQueryParams, GetHomeworkNextActionResponse } from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { getSettings, getWeeklyReadCounts } from "../lib/progress-helpers";
import { getHomeworkReadingSnapshot } from "./telawa-scope";
import { homeworkGoalTracks } from "../lib/day-goal-core";
import { chooseHomeworkNextAction } from "../lib/homework-next-action-core";

const router: IRouter = Router();
router.get("/homework-next-action", requireAuth, async (req, res): Promise<void> => {
  const parsed = GetHomeworkNextActionQueryParams.safeParse(req.query);
  if (!parsed.success || (parsed.data.homeworkId !== undefined && !Number.isSafeInteger(parsed.data.homeworkId))) {
    res.status(400).json({ error: "Invalid homework identifier" });
    return;
  }
  const userId = req.userId!;
  const homeworkId = parsed.data.homeworkId;
  const [settings, snapshot, sessions] = await Promise.all([
    getSettings(userId),
    getHomeworkReadingSnapshot(userId),
    db.select().from(homeworkSessionsTable)
      .where(and(eq(homeworkSessionsTable.userId, userId),
        homeworkId === undefined ? undefined : eq(homeworkSessionsTable.id, homeworkId)))
      .orderBy(homeworkSessionsTable.createdAt, homeworkSessionsTable.id),
  ]);
  if (homeworkId !== undefined && sessions.length === 0) {
    res.status(404).json({ error: "Homework session not found" });
    return;
  }
  const none = { pageNumber: null, homeworkId: null, homeworkTitle: "", reason: "none", hideReaderOnJump: settings.hideReaderOnJump };
  if (!sessions.length) {
    res.json(GetHomeworkNextActionResponse.parse(none));
    return;
  }
  const rows = await db.select({
    homeworkId: homeworkItemsTable.homeworkId,
    pageNumber: homeworkItemsTable.pageNumber,
    type: homeworkItemsTable.type,
    quality: pageProgressTable.quality,
  }).from(homeworkItemsTable).leftJoin(pageProgressTable,
    and(eq(pageProgressTable.userId, userId), eq(pageProgressTable.pageNumber, homeworkItemsTable.pageNumber)))
    .where(and(eq(homeworkItemsTable.userId, userId), inArray(homeworkItemsTable.homeworkId, sessions.map(s => s.id))))
    .orderBy(homeworkItemsTable.pageNumber, homeworkItemsTable.id);
  if (!rows.length) {
    res.json(GetHomeworkNextActionResponse.parse(none));
    return;
  }
  const pageNumbers = [...new Set(rows.map(r => r.pageNumber))];
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const [todayCounts, recited, read, scopeRead] = await Promise.all([
    getWeeklyReadCounts(userId, snapshot.pages.map(p => p.pageNumber), todayStart),
    db.select({ pageNumber: recitationLogTable.pageNumber, at: max(recitationLogTable.recitedAt) })
      .from(recitationLogTable).where(and(eq(recitationLogTable.userId, userId),
        inArray(recitationLogTable.pageNumber, pageNumbers), eq(recitationLogTable.isScopeSetup, false)))
      .groupBy(recitationLogTable.pageNumber),
    db.select({ pageNumber: telawaLogTable.pageNumber, at: max(telawaLogTable.readAt) })
      .from(telawaLogTable).where(and(eq(telawaLogTable.userId, userId), inArray(telawaLogTable.pageNumber, pageNumbers)))
      .groupBy(telawaLogTable.pageNumber),
    db.select({ pageNumber: telawaScopeLogTable.pageNumber, at: max(telawaScopeLogTable.readAt) })
      .from(telawaScopeLogTable).where(and(eq(telawaScopeLogTable.userId, userId), inArray(telawaScopeLogTable.pageNumber, pageNumbers)))
      .groupBy(telawaScopeLogTable.pageNumber),
  ]);
  const latest = new Map<number, string>();
  for (const r of [...recited, ...read, ...scopeRead]) {
    if (!r.at) continue;
    const at = new Date(r.at).toISOString();
    if (!latest.has(r.pageNumber) || at > latest.get(r.pageNumber)!) latest.set(r.pageNumber, at);
  }
  const weeks = new Map(snapshot.pages.map(p => [p.pageNumber, p.weekCount]));
  const now = Date.now();
  const candidates = sessions.flatMap(session => rows.filter(r => r.homeworkId === session.id)
    .sort((a, b) => Number(a.type !== "memorize") - Number(b.type !== "memorize") || a.pageNumber - b.pageNumber)
    .map(r => ({
    ...r, homeworkTitle: session.title,
    active: now < session.dueDate.getTime() + 24 * 60 * 60 * 1000,
    weekCount: weeks.get(r.pageNumber) ?? 0,
    lastReadAt: latest.get(r.pageNumber) ?? null,
  })));
  const tracks = homeworkGoalTracks(settings, snapshot.weeklyGoal,
    snapshot.pages.map(p => ({ ...p, todayCount: todayCounts.get(p.pageNumber) ?? 0 })));
  const chosen = chooseHomeworkNextAction(candidates, tracks, settings);
  res.json(GetHomeworkNextActionResponse.parse(chosen ? {
    pageNumber: chosen.page.pageNumber, homeworkId: chosen.page.homeworkId,
    homeworkTitle: chosen.page.homeworkTitle, reason: chosen.reason, hideReaderOnJump: settings.hideReaderOnJump,
  } : none));
});
export default router;
