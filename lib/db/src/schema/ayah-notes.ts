/**
 * ayah_notes — the user's personal commentary on a single ayah.
 *
 * One note per (userId, globalAyahNumber); saving again overwrites it and
 * an empty save deletes the row. `content` is a tiny markdown subset
 * (`**bold**` and `- ` bullet lines) rendered as React elements — never as
 * raw HTML. `pageNumber` is denormalised from the Mushaf index so the
 * Reader can list a page's notes with a single indexed query.
 */
import { pgTable, serial, integer, text, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/** Hard cap on a single note, enforced by the API and backup import. */
export const AYAH_NOTE_MAX_LENGTH = 10000;

export const ayahNotesTable = pgTable("ayah_notes", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  globalAyahNumber: integer("global_ayah_number").notNull(),
  pageNumber: integer("page_number").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userAyahUnique: uniqueIndex("ayah_notes_user_ayah_unique").on(table.userId, table.globalAyahNumber),
  userPageIdx: index("ayah_notes_user_page_idx").on(table.userId, table.pageNumber),
}));

export const insertAyahNoteSchema = createInsertSchema(ayahNotesTable).omit({ id: true, createdAt: true });
export type InsertAyahNote = z.infer<typeof insertAyahNoteSchema>;
export type AyahNote = typeof ayahNotesTable.$inferSelect;
