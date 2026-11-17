/**
 * Reward system tables.
 *
 * reward_events — append-only(ish) points ledger of EARNED points. Each row
 * is keyed by (userId, metric, sourceRef) so awarding is idempotent: the
 * same source action (e.g. "page 12 recited on 2026-08-16") can never
 * double-award. `sourceRef` encodes the source:
 *   - recitation:     "p<page>:<YYYY-MM-DD>"  (one per unique page per day)
 *   - statusUpgrade:  "p<page>:<YYYY-MM-DD>"  (fromQuality stores the day's
 *                     baseline quality; mid-day corrections UPDATE points)
 *   - telawaRead:     "t<telawaLogId>"        (one per read; undo deletes)
 *   - telawaGoal:     "tg:<YYYY-MM-DD>"       (once per day when goal met)
 *   - rule:<ruleId>:  "d:<YYYY-MM-DD>" (daily rules, recomputed all day)
 *                     or "once" (one-time achievement goals)
 * The four legacy metrics above are historical only — new points come from
 * user-managed reward_rules (see api-server lib/rewards.ts).
 * Points may be updated or the row deleted when the source action is
 * corrected/undone — the ledger mirrors the source-of-truth tables.
 *
 * reward_prizes — user-defined prizes with a point cost.
 * reward_redemptions — history of collected prizes (spent points). Balance
 * = SUM(reward_events.points) - SUM(reward_redemptions.cost).
 */
import { pgTable, serial, integer, text, boolean, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const rewardEventsTable = pgTable("reward_events", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  // "recitation" | "statusUpgrade" | "telawaRead" | "telawaGoal"
  metric: text("metric").notNull(),
  points: integer("points").notNull(),
  sourceRef: text("source_ref").notNull(),
  // For statusUpgrade: the page quality BEFORE the day's first recitation,
  // so mid-day quality corrections recompute levels from the same baseline.
  fromQuality: text("from_quality"),
  // Snapshot of the rule's display label for rule:<id> events so history
  // stays readable after the rule is renamed or deleted.
  label: text("label"),
  earnedAt: timestamp("earned_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userMetricSourceUnique: uniqueIndex("reward_events_user_metric_source_unique").on(table.userId, table.metric, table.sourceRef),
  userIdx: index("reward_events_user_idx").on(table.userId),
  userEarnedIdx: index("reward_events_user_earned_idx").on(table.userId, table.earnedAt),
}));

/**
 * reward_rules — user-managed earning rules evaluated against live metrics.
 *   - kind "perUnit":   points × today's value of a daily count metric.
 *   - kind "threshold": fixed points when `metric <comparator> target` holds;
 *     frequency "daily" re-checks each day (revoked same-day if it stops
 *     holding), "once" awards a one-time achievement that is never revoked.
 */
export const rewardRulesTable = pgTable("reward_rules", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  name: text("name"),
  kind: text("kind").notNull(), // "perUnit" | "threshold"
  metric: text("metric").notNull(),
  comparator: text("comparator").notNull().default("gte"), // "gte" | "lte"
  target: integer("target").notNull().default(0),
  points: integer("points").notNull(),
  frequency: text("frequency").notNull().default("daily"), // "daily" | "once"
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userIdx: index("reward_rules_user_idx").on(table.userId),
}));

export const rewardPrizeBucketsTable = pgTable("reward_prize_buckets", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userIdx: index("reward_prize_buckets_user_idx").on(table.userId),
}));

export const rewardPrizesTable = pgTable("reward_prizes", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  name: text("name").notNull(),
  cost: integer("cost").notNull(),
  bucketId: integer("bucket_id").references(() => rewardPrizeBucketsTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userIdx: index("reward_prizes_user_idx").on(table.userId),
}));

export const rewardRedemptionsTable = pgTable("reward_redemptions", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  // Snapshot of the prize at redemption time (prize may be edited/deleted later).
  prizeId: integer("prize_id"),
  prizeName: text("prize_name").notNull(),
  cost: integer("cost").notNull(),
  redeemedAt: timestamp("redeemed_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userIdx: index("reward_redemptions_user_idx").on(table.userId),
}));

export const insertRewardEventSchema = createInsertSchema(rewardEventsTable).omit({ id: true, createdAt: true });
export type InsertRewardEvent = z.infer<typeof insertRewardEventSchema>;
export type RewardEvent = typeof rewardEventsTable.$inferSelect;
export type RewardRule = typeof rewardRulesTable.$inferSelect;
export type RewardPrize = typeof rewardPrizesTable.$inferSelect;
export type RewardRedemption = typeof rewardRedemptionsTable.$inferSelect;
