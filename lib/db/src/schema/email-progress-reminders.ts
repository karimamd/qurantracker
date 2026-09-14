/**
 * The send ledger for the opt-in daily progress reminder.
 *
 * This is intentionally not part of the portable user backup: it is
 * delivery bookkeeping, not user data.  A date is represented as a UTC
 * YYYY-MM-DD string so the unique key is stable regardless of the worker's
 * local timezone.
 */
import { pgTable, serial, text, integer, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const emailProgressReminderSendsTable = pgTable("email_progress_reminder_sends", {
  id: serial("id").primaryKey(),
  // Nullable for compatibility with the existing orphan-claim migration.
  // New rows are only ever created for a signed-in Clerk user.
  userId: text("user_id"),
  digestDate: text("digest_date").notNull(),
  status: text("status").notNull().default("pending"),
  attemptCount: integer("attempt_count").notNull().default(0),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userDateUnique: uniqueIndex("email_progress_reminder_user_date_unique")
    .on(table.userId, table.digestDate),
  userIdx: index("email_progress_reminder_user_idx").on(table.userId),
}));

export const insertEmailProgressReminderSendSchema = createInsertSchema(
  emailProgressReminderSendsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertEmailProgressReminderSend = z.infer<
  typeof insertEmailProgressReminderSendSchema
>;
export type EmailProgressReminderSend =
  typeof emailProgressReminderSendsTable.$inferSelect;