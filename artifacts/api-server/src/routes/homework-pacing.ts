import { Router, type IRouter } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, homeworkSessionsTable, homeworkItemsTable, recitationLogTable, pageProgressTable } from "@workspace/db";
import { GetHomeworkPacingResponse } from "@workspace/api-zod";
import { getSettings } from "../lib/progress-helpers";
import { requireAuth } from "../middlewares/requireAuth";
import { computeHomeworkPacing } from "../lib/homework-pacing-core";

const router: IRouter = Router();
router.get("/homework-pacing", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const settings = await getSettings(userId);
  const now = new Date();
  if (!settings.homeworkPacingEnabled) {
    res.json(GetHomeworkPacingResponse.parse(computeHomeworkPacing(false, [], now)));
    return;
  }
  const sessions = await db.select().from(homeworkSessionsTable)
    .where(eq(homeworkSessionsTable.userId, userId)).orderBy(homeworkSessionsTable.createdAt, homeworkSessionsTable.id);
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const active = sessions.filter(s => s.dueDate >= today);
  if (!active.length) {
    res.json(GetHomeworkPacingResponse.parse(computeHomeworkPacing(true, [], now)));
    return;
  }
  const items = await db.select().from(homeworkItemsTable)
    .where(and(eq(homeworkItemsTable.userId, userId), inArray(homeworkItemsTable.homeworkId, active.map(s => s.id))))
    .orderBy(homeworkItemsTable.pageNumber, homeworkItemsTable.id);
  if (!items.length) {
    res.json(GetHomeworkPacingResponse.parse(computeHomeworkPacing(true, [], now)));
    return;
  }
  const numbers = [...new Set(items.map(i => i.pageNumber))];
  const [logs, progress] = await Promise.all([
    db.select().from(recitationLogTable).where(and(eq(recitationLogTable.userId, userId),
      inArray(recitationLogTable.pageNumber, numbers))).orderBy(desc(recitationLogTable.id)),
    db.select().from(pageProgressTable).where(and(eq(pageProgressTable.userId, userId),
      inArray(pageProgressTable.pageNumber, numbers))),
  ]);
  const history = new Map<number, typeof logs>();
  for (const log of logs) {
    const list = history.get(log.pageNumber) ?? []; list.push(log); history.set(log.pageNumber, list);
  }
  const current = new Map(progress.map(p => [p.pageNumber, p]));
  const pages = active.flatMap(session => items.filter(i => i.homeworkId === session.id)
    .sort((a, b) => Number(a.type !== "memorize") - Number(b.type !== "memorize") || a.pageNumber - b.pageNumber)
    .map(item => {
      const list = history.get(item.pageNumber) ?? [];
      const previous = list.find(l => l.createdAt < today);
      const p = current.get(item.pageNumber);
      // Older backups can contain current progress without its log history.
      const before = previous
        ? { quality: previous.quality, at: previous.recitedAt, setup: previous.isScopeSetup }
        : p?.lastRecited && p.lastRecited < today
          ? { quality: p.quality, at: p.lastRecited, setup: list[0]?.isScopeSetup ?? false }
          : null;
      return {
        pageNumber: item.pageNumber, dueDate: session.dueDate,
        neededToday: list.some(l => l.createdAt >= today && !l.isScopeSetup && l.quality !== "good" && l.quality !== "excellent"),
        before,
        current: p?.lastRecited ? { quality: p.quality, at: p.lastRecited, setup: list[0]?.isScopeSetup ?? false } : null,
      };
    }));
  res.json(GetHomeworkPacingResponse.parse(computeHomeworkPacing(true, pages, now)));
});
export default router;
