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
import { db, ayahNotesTable } from "@workspace/db";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  ListAyahNotesQueryParams,
  SaveAyahNoteParams,
  SaveAyahNoteBody,
  DeleteAyahNoteParams,
} from "@workspace/api-zod";
import pageAyahsData from "../lib/page-ayahs.json" with { type: "json" };
import { requireAuth } from "../middlewares/requireAuth";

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
      set: { content, pageNumber, updatedAt: sql`now()` },
    })
    .returning();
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
  res.status(204).end();
});

export default router;
