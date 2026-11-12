import { pgTable, serial, integer, text, timestamp, date, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const tafsirReadsTable = pgTable("tafsir_reads", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  globalAyahNumber: integer("global_ayah_number").notNull(),
  readDay: date("read_day", { mode: "string" }).notNull(),
  readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
}, table => ({
  userAyahDayUnique: uniqueIndex("tafsir_reads_user_ayah_day_unique").on(table.userId, table.globalAyahNumber, table.readDay),
}));

export const insertTafsirReadSchema = createInsertSchema(tafsirReadsTable).omit({ id: true });
export type InsertTafsirRead = z.infer<typeof insertTafsirReadSchema>;
export type TafsirRead = typeof tafsirReadsTable.$inferSelect;
