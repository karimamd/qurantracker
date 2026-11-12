import { Router, type IRouter } from "express";
import { db, tafsirReadsTable, pageProgressTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { GetTafsirReadParams, MarkTafsirReadParams, GetTafsirReadResponse, MarkTafsirReadResponse, GetTafsirTodayResponse } from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { getTafsirProgress, tafsirDayKey } from "../lib/tafsir-progress";
import { syncRewardRules } from "../lib/rewards";
import { selectNextTafsir } from "../lib/tafsir-queue";
import pageAyahs from "../lib/page-ayahs.json" with { type: "json" };

const router: IRouter = Router();
router.use("/tafsir", requireAuth);

router.get("/tafsir/today", async (req, res): Promise<void> => {
  const userId = req.userId!;
  const [progress, pages, reads] = await Promise.all([
    getTafsirProgress(userId),
    db.select({ pageNumber: pageProgressTable.pageNumber }).from(pageProgressTable)
      .where(and(eq(pageProgressTable.userId, userId), eq(pageProgressTable.inScope, true))),
    db.select({
      globalAyahNumber: tafsirReadsTable.globalAyahNumber,
      lastReadAt: sql<string>`max(${tafsirReadsTable.readAt})`,
    }).from(tafsirReadsTable).where(eq(tafsirReadsTable.userId, userId))
      .groupBy(tafsirReadsTable.globalAyahNumber),
  ]);
  const scopeAyahs = pages.flatMap(p => (pageAyahs as Record<string, number[]>)[String(p.pageNumber)] ?? []);
  res.json(GetTafsirTodayResponse.parse({
    todayCount: progress.todayCount,
    dailyGoal: progress.dailyGoal,
    goalReached: progress.goalReached,
    ...selectNextTafsir(scopeAyahs, reads),
  }));
});

router.get("/tafsir/reads/:globalAyahNumber", async (req, res): Promise<void> => {
  const parsed = GetTafsirReadParams.refine(p => Number.isInteger(p.globalAyahNumber), "Ayah number must be a whole number").safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  res.json(GetTafsirReadResponse.parse(await getTafsirProgress(req.userId!, parsed.data.globalAyahNumber)));
});

router.post("/tafsir/reads/:globalAyahNumber", async (req, res): Promise<void> => {
  const parsed = MarkTafsirReadParams.refine(p => Number.isInteger(p.globalAyahNumber), "Ayah number must be a whole number").safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const now = new Date();
  await db.insert(tafsirReadsTable).values({
    userId: req.userId!,
    globalAyahNumber: parsed.data.globalAyahNumber,
    readDay: tafsirDayKey(now),
    readAt: now,
  }).onConflictDoUpdate({
    target: [tafsirReadsTable.userId, tafsirReadsTable.globalAyahNumber, tafsirReadsTable.readDay],
    set: { readAt: now },
  });
  await syncRewardRules(req.userId!);
  res.json(MarkTafsirReadResponse.parse(await getTafsirProgress(req.userId!, parsed.data.globalAyahNumber)));
});

export default router;
