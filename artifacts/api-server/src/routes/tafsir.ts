import { Router, type IRouter } from "express";
import { db, tafsirReadsTable } from "@workspace/db";
import { GetTafsirReadParams, MarkTafsirReadParams, GetTafsirReadResponse, MarkTafsirReadResponse } from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { getTafsirProgress, tafsirDayKey } from "../lib/tafsir-progress";
import { syncRewardRules } from "../lib/rewards";

const router: IRouter = Router();
router.use("/tafsir", requireAuth);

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
