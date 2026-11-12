/**
 * /api/ayah-notes — the user's personal commentary per ayah.
 *
 * One note per (user, ayah). The page number is derived server-side from
 * the Mushaf page→ayah map so clients only ever address notes by global
 * ayah number, and the Reader can list a page's notes in ayah order with a
 * single indexed query. Content is stored verbatim (a markdown subset the
 * client renders as React elements); the server never interprets it.
 */
import { Router, type IRouter } from "express";
import { db, ayahNotesTable, pageProgressTable } from "@workspace/db";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  ListAyahNotesQueryParams,
  SaveAyahNoteParams,
  SaveAyahNoteBody,
  DeleteAyahNoteParams,
  GetTadabborTodayResponse,
} from "@workspace/api-zod";
import pageAyahsData from "../lib/page-ayahs.json" with { type: "json" };
import { requireAuth } from "../middlewares/requireAuth";
import { getTadabborProgress } from "../lib/tadabbor-progress";
import { selectNextTafsir } from "../lib/tafsir-queue";
import { syncRewardRules } from "../lib/rewards";

const router: IRouter = Router();

const ayahToPage = new Map<number, number>();
for (const [page, ayahs] of Object.entries(pageAyahsData as Record<string, number[]>)) {
  for (const a of ayahs) ayahToPage.set(a, Number(page));
}

function toDto(row: typeof ayahNotesTable.$inferSelect) {
  return {
    globalAyahNumber: row.globalAyahNumber,
    pageNumber: row.pageNumber,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

router.get("/tadabbor/today", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const [progress, pages, notes] = await Promise.all([
    getTadabborProgress(userId),
    db.select({ pageNumber: pageProgressTable.pageNumber }).from(pageProgressTable)
      .where(and(eq(pageProgressTable.userId, userId), eq(pageProgressTable.inScope, true))),
    db.select({ globalAyahNumber: ayahNotesTable.globalAyahNumber, lastReadAt: ayahNotesTable.updatedAt })
      .from(ayahNotesTable).where(eq(ayahNotesTable.userId, userId)),
  ]);
  const scopeAyahs = pages.flatMap(p => (pageAyahsData as Record<string, number[]>)[String(p.pageNumber)] ?? []);
  res.json(GetTadabborTodayResponse.parse({ ...progress, ...selectNextTafsir(scopeAyahs, notes) }));
});

router.get("/ayah-notes", requireAuth, async (req, res): Promise<void> => {
  const parsed = ListAyahNotesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const rows = await db
    .select()
    .from(ayahNotesTable)
    .where(and(eq(ayahNotesTable.userId, req.userId!), eq(ayahNotesTable.pageNumber, parsed.data.pageNumber)))
    .orderBy(asc(ayahNotesTable.globalAyahNumber));
  res.json(rows.map(toDto));
});

router.put("/ayah-notes/:globalAyahNumber", requireAuth, async (req, res): Promise<void> => {
  const params = SaveAyahNoteParams.safeParse(req.params);
  const body = SaveAyahNoteBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: (params.error ?? body.error)?.message });
    return;
  }
  const content = body.data.content.trim();
  if (!content) {
    res.status(400).json({ error: "Note content must not be empty" });
    return;
  }
  const { globalAyahNumber } = params.data;
  const pageNumber = ayahToPage.get(globalAyahNumber);
  if (!pageNumber) {
    res.status(400).json({ error: "Unknown ayah" });
    return;
  }
  const [row] = await db
    .insert(ayahNotesTable)
    .values({ userId: req.userId!, globalAyahNumber, pageNumber, content })
    .onConflictDoUpdate({
      target: [ayahNotesTable.userId, ayahNotesTable.globalAyahNumber],
      set: {
        content,
        pageNumber,
        // A retry or unchanged save must not create today's activity.
        updatedAt: sql`case when ${ayahNotesTable.content} is distinct from ${content}
          then now() else ${ayahNotesTable.updatedAt} end`,
      },
    })
    .returning();
  await syncRewardRules(req.userId!);
  res.json(toDto(row));
});

router.delete("/ayah-notes/:globalAyahNumber", requireAuth, async (req, res): Promise<void> => {
  const params = DeleteAyahNoteParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  await db
    .delete(ayahNotesTable)
    .where(and(eq(ayahNotesTable.userId, req.userId!), eq(ayahNotesTable.globalAyahNumber, params.data.globalAyahNumber)));
  await syncRewardRules(req.userId!);
  res.status(204).end();
});

export default router;
