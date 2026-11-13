import { pgTable, serial, text, integer, boolean, timestamp, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/** Signed earning changes, separate from the rule/day balance ledger. */
export const rewardHistoryTable = pgTable("reward_history", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  metric: text("metric").notNull(),
  sourceRef: text("source_ref").notNull(),
  rewardMetric: text("reward_metric"),
  label: text("label"),
  points: integer("points").notNull(),
  historical: boolean("historical").notNull().default(false),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, table => ({
  userDateIdx: index("reward_history_user_date_idx").on(table.userId, table.occurredAt),
}));

export const insertRewardHistorySchema = createInsertSchema(rewardHistoryTable).omit({ id: true });
export type InsertRewardHistory = z.infer<typeof insertRewardHistorySchema>;
export type RewardHistory = typeof rewardHistoryTable.$inferSelect;
