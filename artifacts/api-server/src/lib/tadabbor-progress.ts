import { db, ayahNotesTable } from "@workspace/db";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { getSettings } from "./progress-helpers";

/** Existing notes are one per ayah. Only actual content changes refresh updatedAt. */
export async function getTadabborProgress(userId: string) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const [settings, [count]] = await Promise.all([
    getSettings(userId),
    db.select({ value: sql<number>`count(*)::int` }).from(ayahNotesTable).where(and(
      eq(ayahNotesTable.userId, userId),
      gte(ayahNotesTable.updatedAt, start),
      lt(ayahNotesTable.updatedAt, end),
    )),
  ]);
  const todayCount = Number(count.value);
  return {
    todayCount,
    dailyGoal: settings.tadabborDailyGoal,
    goalReached: settings.tadabborDailyGoal > 0 && todayCount >= settings.tadabborDailyGoal,
  };
}
