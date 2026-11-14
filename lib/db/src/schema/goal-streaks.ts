/**
 * goal_streak_days — one row per (user, goal, server-local day) recording
 * whether a daily goal was met ("met") or not applicable ("off", target 0).
 *
 * Written only for TODAY by the rewards sync (api-server lib/rewards.ts):
 * met/off upserts, and the row is deleted if the goal becomes unmet again
 * the same day (undo). Past days are frozen. A missing past day breaks the
 * streak; "off" days are skipped without breaking it.
 *
 * Goal keys: day | telawa | scope | homework | tafsir | tadabbor.
 */
import { pgTable, serial, text, date, uniqueIndex } from "drizzle-orm/pg-core";

export const goalStreakDaysTable = pgTable("goal_streak_days", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  goal: text("goal").notNull(),
  day: date("day", { mode: "string" }).notNull(),
  status: text("status").notNull(), // "met" | "off"
}, table => ({
  userGoalDayUnique: uniqueIndex("goal_streak_days_user_goal_day_unique").on(table.userId, table.goal, table.day),
}));

export type GoalStreakDay = typeof goalStreakDaysTable.$inferSelect;
