import { db, tafsirReadsTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { getSettings } from "./progress-helpers";

export function tafsirDayKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export async function getTafsirProgress(userId: string, globalAyahNumber?: number) {
  const today = tafsirDayKey();
  const [settings, [count], [ayah]] = await Promise.all([
    getSettings(userId),
    db.select({ value: sql<number>`count(distinct ${tafsirReadsTable.globalAyahNumber})::int` })
      .from(tafsirReadsTable)
      .where(and(eq(tafsirReadsTable.userId, userId), eq(tafsirReadsTable.readDay, today))),
    globalAyahNumber == null ? Promise.resolve([]) : db.select({
      lastReadAt: sql<Date | string | null>`max(${tafsirReadsTable.readAt})`,
      readToday: sql<boolean>`coalesce(bool_or(${tafsirReadsTable.readDay} = ${today}), false)`,
    }).from(tafsirReadsTable)
      .where(and(eq(tafsirReadsTable.userId, userId), eq(tafsirReadsTable.globalAyahNumber, globalAyahNumber))),
  ]);
  const todayCount = Number(count.value);
  return {
    globalAyahNumber: globalAyahNumber ?? 1,
    lastReadAt: ayah?.lastReadAt ? new Date(ayah.lastReadAt).toISOString() : null,
    readToday: ayah?.readToday ?? false,
    todayCount,
    dailyGoal: settings.tafsirDailyGoal,
    goalReached: settings.tafsirDailyGoal > 0 && todayCount >= settings.tafsirDailyGoal,
  };
}
