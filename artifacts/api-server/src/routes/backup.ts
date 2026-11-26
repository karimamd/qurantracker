/**
 * /api/backup — lightweight self-serve import / export of every portable
 * user-owned row across the app's data tables. Delivery bookkeeping (such as
 * the email reminder send ledger) is deliberately excluded. Acts as a
 * zero-config alternative to the deferred
 * Google Drive integration: the user clicks Export → gets a JSON file → can
 * later Import to restore on this device, another device, or a brand-new
 * account (signed-in or guest).
 *
 * Wire shape (BackupSchema below) keeps a stable `version: 1` envelope so
 * future schema migrations can branch on it without breaking older exports.
 *
 * Import semantics:
 *   - Atomically REPLACES every user-scoped row with the file contents
 *     inside a single transaction. There is no merge — partial files would
 *     silently delete data the user expected to keep, which is worse than a
 *     loud overwrite. The client confirms before posting.
 *   - Server-managed ids (page_progress.id, recitation_log.id, ...) are
 *     re-issued by the DB on insert. Cross-table references that still need
 *     to survive the round-trip — homework_items.homeworkId →
 *     homework_sessions.id, telawa_log.khatmahId → telawa_khatmah.id — are
 *     remapped from the export's old ids to the new ids issued at import.
 *   - Date fields arrive as ISO strings via JSON; `z.coerce.date()` rebuilds
 *     them into JS Dates so Drizzle's `withTimezone: true` columns stay
 *     unambiguous.
 *
 * Export skips empty arrays from the response shape entirely so a brand-new
 * user's backup is still small and readable.
 */
import express, { Router, type IRouter } from "express";
import { z } from "zod/v4";
import { REWARDS_LOCK_NAMESPACE } from "../lib/reward-history";
import {
  db,
  settingsTable,
  pageProgressTable,
  recitationLogTable,
  ayahMistakesTable,
  ayahNotesTable,
  tafsirReadsTable,
  goalStreakDaysTable,
  homeworkSessionsTable,
  homeworkItemsTable,
  telawaKhatmahTable,
  telawaLogTable,
  telawaScopeCycleTable,
  telawaScopeLogTable,
  rewardEventsTable,
  rewardHistoryTable,
  rewardPrizesTable,
  rewardPrizeBucketsTable,
  rewardRulesTable,
  rewardRedemptionsTable,
  AYAH_NOTE_MAX_LENGTH,
} from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
import { getSettings } from "../lib/progress-helpers";

const router: IRouter = Router();

const BACKUP_VERSION = 1 as const;

/**
 * Per-user advisory lock for the import transaction. Same pattern used by
 * routes/telawa.ts — namespace + hashtext(userId) gives a deterministic
 * (int, int) key that serializes import against any concurrent recite /
 * homework / telawa write for the same user. "bkup" in hex.
 */
const BACKUP_LOCK_NAMESPACE = 0x62_6b_75_70;

/** Constrained domain enums shared across the backup payload. */
const QualityEnum = z.enum(["excellent", "good", "hard", "relearn"]);
const LanguageEnum = z.enum(["en", "ar"]);
const MistakeTypeEnum = z.enum(["memorization", "link"]);
const HomeworkItemTypeEnum = z.enum(["memorize", "revise"]);

/** A timestamp that may arrive as an ISO string (fresh export) or as null. */
const tsNullable = z.preprocess(
  (v) => (v === null || v === undefined || v === "" ? null : v),
  z.coerce.date().nullable(),
);
const ts = z.coerce.date();

/** Mushaf page bound shared across all per-page schemas (1..604). */
const pageNumber = z.number().int().min(1).max(604);

const SettingsImport = z.object({
  excellentDays: z.number().int().min(1).max(3650),
  goodDays: z.number().int().min(1).max(3650),
  hardDays: z.number().int().min(1).max(3650),
  relearnDays: z.number().int().min(1).max(3650),
  language: LanguageEnum,
  telawaPagesPerDay: z.number().int().min(1).max(604),
  readerFontSize: z.number().int().min(14).max(64),
  ayahViewFontSize: z.number().int().min(14).max(96),
  tafsirFontSize: z.number().int().min(14).max(64).optional(),
  tadabborFontSize: z.number().int().min(14).max(64).optional(),
  // Optional for backward-compat: backups taken before the bottom-nav
  // customization feature shipped won't carry this field.
  bottomNavKeys: z
    .array(
      z.enum([
        "homework", "dashboard", "telawa", "reader", "mistakes",
        "juz", "rub", "surah", "pages", "ayahs",
        "recite", "welcome", "settings",
      ]),
    )
    .max(5)
    .optional(),
  // All three optional for backward compatibility with backups taken
  // before the auto-assign-from-ayahs feature shipped — older files
  // simply restore as the schema defaults (false / 2 / 6).
  autoAssignPageFromAyahs: z.boolean().optional(),
  mistakesGoodMax: z.number().int().min(0).max(100).optional(),
  mistakesHardMax: z.number().int().min(0).max(100).optional(),
  // Optional for backward compatibility — older backups omit this field
  // and restore with the schema default (false).
  autoExpireAyahMarks: z.boolean().optional(),
  // Optional for backward compatibility — older backups omit this field
  // and restore with the schema default (3).
  homeworkWeeklyReadGoal: z.number().int().min(1).max(50).optional(),
  homeworkDailyReadGoal: z.number().int().min(0).max(200).nullable().optional(),
  homeworkGoalMode: z.enum(["overall", "separate", "off"]).optional(),
  homeworkPacingEnabled: z.boolean().optional(),
  homeworkHifzDailyReadGoal: z.number().int().min(0).max(200).nullable().optional(),
  homeworkRevisionDailyReadGoal: z.number().int().min(0).max(200).nullable().optional(),
  // Optional for backward compatibility — older backups restore with the
  // schema default (5).
  dailyGoalMinimum: z.number().int().min(0).max(200).optional(),
  tafsirDailyGoal: z.number().int().min(0).max(6236).optional(),
  tadabborDailyGoal: z.number().int().min(0).max(6236).optional(),
  tadabborRewardsSeeded: z.boolean().optional(),
  actionGoalOrder: z.array(z.enum(["telawa", "scope", "homework", "homeworkHifz", "homeworkRevision", "homeworkPacing", "extra", "tafsir", "tadabbor"])).max(9)
    .refine(keys => new Set(keys).size === keys.length, "Goal order must contain distinct keys").optional(),
  rewardPrizeOrder: z.array(z.number().int().positive()).max(5000).optional(),
  rewardRuleOrder: z.array(z.number().int().positive()).max(5000).optional(),
  // Optional for backward compatibility — older backups restore the default tiers.
  goalStreakTiers: z.array(z.object({
    minDays: z.number().int().min(2).max(365),
    multiplier: z.number().min(1).max(10),
  })).max(10).optional(),
  // Optional for backward compatibility — older backups omit this field
  // and restore with the schema default (true).
  duePagesSectionCollapsed: z.boolean().optional(),
  // Optional for backward compatibility. Restoring a backup preserves the
  // user's explicit opt-in; old backups remain opted out by default.
  emailProgressRemindersEnabled: z.boolean().optional(),
  // Optional for backward compatibility — older backups predate the
  // reward system and restore with the schema defaults (2/1/1/2).
  pointsRecitation: z.number().int().min(0).max(1000).optional(),
  pointsStatusUpgrade: z.number().int().min(0).max(1000).optional(),
  pointsTelawaRead: z.number().int().min(0).max(1000).optional(),
  pointsTelawaGoal: z.number().int().min(0).max(1000).optional(),
  // Absent in older backups → false, so legacy point values are converted
  // into reward rules on first load after restore.
  rewardRulesSeeded: z.boolean().optional(),
});

const RewardEventImport = z.object({
  // Legacy metric keys, "rule:<oldRuleId>" (remapped on import), or a
  // goal's "streakBonus:<goal>" (no id, restored as-is).
  metric: z.union([
    z.enum(["recitation", "statusUpgrade", "telawaRead", "telawaGoal"]),
    z.string().regex(/^rule:[\w-]+$/).max(64),
    z.enum(["day", "telawa", "scope", "homework", "homeworkHifz", "homeworkRevision", "tafsir", "tadabbor"].map(g => `streakBonus:${g}`) as [string, ...string[]]),
  ]),
  label: z.string().max(200).nullable().optional(),
  points: z.number().int(),
  sourceRef: z.string().min(1).max(200),
  fromQuality: QualityEnum.nullable().optional(),
  earnedAt: ts,
});

const RewardRuleImport = z.object({
  /** Old id — referenced by RewardEventImport.metric "rule:<id>" for remap. */
  id: z.number().int(),
  name: z.string().max(120).nullable().optional(),
  kind: z.enum(["perUnit", "threshold"]),
  metric: z.string().min(1).max(64),
  comparator: z.enum(["gte", "lte"]),
  target: z.number().int().min(0).max(100000),
  points: z.number().int().min(1).max(10000),
  frequency: z.enum(["daily", "once"]),
  enabled: z.boolean(),
  createdAt: ts.optional(),
});

const RewardPrizeImport = z.object({
  /** Old id — referenced by RewardRedemptionImport.prizeId for remap. */
  id: z.number().int(),
  name: z.string().min(1).max(200),
  cost: z.number().int().min(1),
  bucketId: z.number().int().positive().nullable().optional(),
  createdAt: ts.optional(),
});

const RewardPrizeBucketImport = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1).max(80),
  createdAt: ts.optional(),
});

const RewardRedemptionImport = z.object({
  prizeId: z.number().int().nullable().optional(),
  prizeName: z.string().min(1).max(200),
  cost: z.number().int().min(0),
  redeemedAt: ts,
});

const PageProgressImport = z.object({
  pageNumber,
  customName: z.string().nullable().optional(),
  inScope: z.boolean(),
  quality: QualityEnum.nullable().optional(),
  mistakes: z.number().int().min(0).nullable().optional(),
  lastRecited: tsNullable.optional(),
  dueDate: tsNullable.optional(),
});

const RecitationLogImport = z.object({
  pageNumber,
  quality: QualityEnum,
  isScopeSetup: z.boolean().default(false),
  mistakes: z.number().int().min(0).nullable().optional(),
  recitedAt: ts,
  dueDate: tsNullable.optional(),
});

const AyahMistakeImport = z.object({
  pageNumber,
  surahNumber: z.number().int().min(1).max(114),
  ayahNumberInSurah: z.number().int().min(1).max(286),
  globalAyahNumber: z.number().int().min(1).max(6236),
  mistakeType: MistakeTypeEnum,
  recitedAt: ts,
  resolvedAt: tsNullable.optional(),
});

const AyahNoteImport = z.object({
  globalAyahNumber: z.number().int().min(1).max(6236),
  pageNumber,
  content: z.string().min(1).max(AYAH_NOTE_MAX_LENGTH),
  createdAt: ts.optional(),
  updatedAt: ts.optional(),
});

const HomeworkSessionImport = z.object({
  /** Old id from the source database — kept only to remap items. */
  id: z.number().int(),
  title: z.string().min(1).max(500),
  dueDate: ts,
});

const HomeworkItemImport = z.object({
  /** References HomeworkSessionImport.id within the same payload. */
  homeworkId: z.number().int(),
  pageNumber,
  type: HomeworkItemTypeEnum,
  completed: z.boolean(),
  quality: QualityEnum.nullable().optional(),
  completedAt: tsNullable.optional(),
});

const TelawaKhatmahImport = z.object({
  /** Old id — referenced by TelawaLogImport.khatmahId for remap. */
  id: z.number().int(),
  startPage: pageNumber,
  cycleNumber: z.number().int().min(1),
  pagesPerDay: z.number().int().min(1).max(604).nullable().optional(),
  startedAt: ts,
  completedAt: tsNullable.optional(),
});

const TelawaLogImport = z.object({
  pageNumber,
  cycleNumber: z.number().int().min(1),
  /** Refers to TelawaKhatmahImport.id, or null for legacy rows. */
  khatmahId: z.number().int().nullable().optional(),
  readAt: ts,
});

const TelawaScopeCycleImport = z.object({
  /** Old id — referenced by TelawaScopeLogImport.cycleId for remap. */
  id: z.number().int(),
  cycleNumber: z.number().int().min(1),
  pagesPerDay: z.number().int().min(1).max(604).nullable().optional(),
  startedAt: ts,
  completedAt: tsNullable.optional(),
});

const TelawaScopeLogImport = z.object({
  pageNumber,
  cycleNumber: z.number().int().min(1),
  /** Refers to TelawaScopeCycleImport.id, or null. */
  cycleId: z.number().int().nullable().optional(),
  readAt: ts,
});

const BackupSchema = z.object({
  version: z.literal(BACKUP_VERSION),
  exportedAt: ts.optional(),
  settings: SettingsImport.optional(),
  pageProgress: z.array(PageProgressImport).default([]),
  recitationLog: z.array(RecitationLogImport).default([]),
  ayahMistakes: z.array(AyahMistakeImport).default([]),
  homeworkSessions: z.array(HomeworkSessionImport).default([]),
  homeworkItems: z.array(HomeworkItemImport).default([]),
  telawaKhatmah: z.array(TelawaKhatmahImport).default([]),
  telawaLog: z.array(TelawaLogImport).default([]),
  // Optional for backward compatibility — older backups predate the
  // in-scope round-robin track and simply restore as empty.
  telawaScopeCycle: z.array(TelawaScopeCycleImport).default([]),
  telawaScopeLog: z.array(TelawaScopeLogImport).default([]),
  // Optional for backward compatibility — older backups predate the
  // reward system and simply restore as empty.
  rewardRules: z.array(RewardRuleImport).default([]),
  rewardEvents: z.array(RewardEventImport).default([]),
  rewardHistory: z.array(z.object({
    metric: z.string().min(1),
    sourceRef: z.string().min(1),
    rewardMetric: z.string().nullable().optional(),
    label: z.string().nullable().optional(),
    points: z.number().int(),
    historical: z.boolean(),
    occurredAt: ts,
  })).default([]),
  rewardPrizes: z.array(RewardPrizeImport).default([]),
  rewardPrizeBuckets: z.array(RewardPrizeBucketImport).default([]),
  rewardRedemptions: z.array(RewardRedemptionImport).default([]),
  // Optional for backward compatibility — older backups predate notes.
  ayahNotes: z.array(AyahNoteImport).default([]),
  tafsirReads: z.array(z.object({
    globalAyahNumber: z.number().int().min(1).max(6236),
    readDay: z.iso.date(),
    readAt: ts,
  })).default([]),
  // Optional for backward compatibility — older backups predate goal streaks.
  goalStreakDays: z.array(z.object({
    goal: z.enum(["day", "telawa", "scope", "homework", "homeworkHifz", "homeworkRevision", "tafsir", "tadabbor"]),
    day: z.iso.date(),
    status: z.enum(["met", "off"]),
  })).default([]),
});

router.get("/backup/export", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;

  const [settings, pageProgress, recitationLog, ayahMistakes, homeworkSessions, homeworkItems, telawaKhatmah, telawaLog, telawaScopeCycle, telawaScopeLog, rewardEvents, rewardPrizes, rewardRedemptions, rewardRules, ayahNotes, tafsirReads, rewardHistory, goalStreakDays, rewardPrizeBuckets] =
    await Promise.all([
      getSettings(userId),
      db.select().from(pageProgressTable).where(eq(pageProgressTable.userId, userId)),
      db.select().from(recitationLogTable).where(eq(recitationLogTable.userId, userId)),
      db.select().from(ayahMistakesTable).where(eq(ayahMistakesTable.userId, userId)),
      db.select().from(homeworkSessionsTable).where(eq(homeworkSessionsTable.userId, userId)),
      db.select().from(homeworkItemsTable).where(eq(homeworkItemsTable.userId, userId)),
      db.select().from(telawaKhatmahTable).where(eq(telawaKhatmahTable.userId, userId)),
      db.select().from(telawaLogTable).where(eq(telawaLogTable.userId, userId)),
      db.select().from(telawaScopeCycleTable).where(eq(telawaScopeCycleTable.userId, userId)),
      db.select().from(telawaScopeLogTable).where(eq(telawaScopeLogTable.userId, userId)),
      db.select().from(rewardEventsTable).where(eq(rewardEventsTable.userId, userId)),
      db.select().from(rewardPrizesTable).where(eq(rewardPrizesTable.userId, userId)),
      db.select().from(rewardRedemptionsTable).where(eq(rewardRedemptionsTable.userId, userId)),
      db.select().from(rewardRulesTable).where(eq(rewardRulesTable.userId, userId)),
      db.select().from(ayahNotesTable).where(eq(ayahNotesTable.userId, userId)),
      db.select().from(tafsirReadsTable).where(eq(tafsirReadsTable.userId, userId)),
      db.select().from(rewardHistoryTable).where(eq(rewardHistoryTable.userId, userId)),
      db.select().from(goalStreakDaysTable).where(eq(goalStreakDaysTable.userId, userId)),
      db.select().from(rewardPrizeBucketsTable).where(eq(rewardPrizeBucketsTable.userId, userId)),
    ]);

  const payload = {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: {
      excellentDays: settings.excellentDays,
      goodDays: settings.goodDays,
      hardDays: settings.hardDays,
      relearnDays: settings.relearnDays,
      language: settings.language,
      telawaPagesPerDay: settings.telawaPagesPerDay,
      readerFontSize: settings.readerFontSize,
      ayahViewFontSize: settings.ayahViewFontSize,
      tafsirFontSize: settings.tafsirFontSize,
      tadabborFontSize: settings.tadabborFontSize,
      bottomNavKeys: settings.bottomNavKeys,
      autoAssignPageFromAyahs: settings.autoAssignPageFromAyahs,
      mistakesGoodMax: settings.mistakesGoodMax,
      mistakesHardMax: settings.mistakesHardMax,
      autoExpireAyahMarks: settings.autoExpireAyahMarks,
      homeworkWeeklyReadGoal: settings.homeworkWeeklyReadGoal,
      homeworkDailyReadGoal: settings.homeworkDailyReadGoal,
      homeworkGoalMode: settings.homeworkGoalMode,
      homeworkPacingEnabled: settings.homeworkPacingEnabled,
      homeworkHifzDailyReadGoal: settings.homeworkHifzDailyReadGoal,
      homeworkRevisionDailyReadGoal: settings.homeworkRevisionDailyReadGoal,
      dailyGoalMinimum: settings.dailyGoalMinimum,
      tafsirDailyGoal: settings.tafsirDailyGoal,
      tadabborDailyGoal: settings.tadabborDailyGoal,
      tadabborRewardsSeeded: settings.tadabborRewardsSeeded,
      actionGoalOrder: settings.actionGoalOrder,
      rewardPrizeOrder: settings.rewardPrizeOrder,
      rewardRuleOrder: settings.rewardRuleOrder,
      goalStreakTiers: settings.goalStreakTiers,
      duePagesSectionCollapsed: settings.duePagesSectionCollapsed,
      emailProgressRemindersEnabled: settings.emailProgressRemindersEnabled,
      pointsRecitation: settings.pointsRecitation,
      pointsStatusUpgrade: settings.pointsStatusUpgrade,
      pointsTelawaRead: settings.pointsTelawaRead,
      pointsTelawaGoal: settings.pointsTelawaGoal,
      rewardRulesSeeded: settings.rewardRulesSeeded,
    },
    pageProgress: pageProgress.map((r) => ({
      pageNumber: r.pageNumber,
      customName: r.customName,
      inScope: r.inScope,
      quality: r.quality,
      mistakes: r.mistakes,
      lastRecited: r.lastRecited,
      dueDate: r.dueDate,
    })),
    recitationLog: recitationLog.map((r) => ({
      pageNumber: r.pageNumber,
      quality: r.quality,
      isScopeSetup: r.isScopeSetup,
      mistakes: r.mistakes,
      recitedAt: r.recitedAt,
      dueDate: r.dueDate,
    })),
    ayahMistakes: ayahMistakes.map((r) => ({
      pageNumber: r.pageNumber,
      surahNumber: r.surahNumber,
      ayahNumberInSurah: r.ayahNumberInSurah,
      globalAyahNumber: r.globalAyahNumber,
      mistakeType: r.mistakeType,
      recitedAt: r.recitedAt,
      resolvedAt: r.resolvedAt,
    })),
    // Keep the original id so items can reference their parent session inside
    // the same export. Server reissues new ids on import; we remap.
    homeworkSessions: homeworkSessions.map((r) => ({
      id: r.id,
      title: r.title,
      dueDate: r.dueDate,
    })),
    homeworkItems: homeworkItems.map((r) => ({
      homeworkId: r.homeworkId,
      pageNumber: r.pageNumber,
      type: r.type,
      completed: r.completed,
      quality: r.quality,
      completedAt: r.completedAt,
    })),
    telawaKhatmah: telawaKhatmah.map((r) => ({
      id: r.id,
      startPage: r.startPage,
      cycleNumber: r.cycleNumber,
      pagesPerDay: r.pagesPerDay,
      startedAt: r.startedAt,
      completedAt: r.completedAt,
    })),
    telawaLog: telawaLog.map((r) => ({
      pageNumber: r.pageNumber,
      cycleNumber: r.cycleNumber,
      khatmahId: r.khatmahId,
      readAt: r.readAt,
    })),
    telawaScopeCycle: telawaScopeCycle.map((r) => ({
      id: r.id,
      cycleNumber: r.cycleNumber,
      pagesPerDay: r.pagesPerDay,
      startedAt: r.startedAt,
      completedAt: r.completedAt,
    })),
    telawaScopeLog: telawaScopeLog.map((r) => ({
      pageNumber: r.pageNumber,
      cycleNumber: r.cycleNumber,
      cycleId: r.cycleId,
      readAt: r.readAt,
    })),
    rewardRules: rewardRules.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      metric: r.metric,
      comparator: r.comparator,
      target: r.target,
      points: r.points,
      frequency: r.frequency,
      enabled: r.enabled,
      createdAt: r.createdAt,
    })),
    rewardHistory: rewardHistory.map(({ metric, sourceRef, rewardMetric, label, points, historical, occurredAt }) => ({
      metric, sourceRef, rewardMetric, label, points, historical, occurredAt,
    })),
    rewardEvents: rewardEvents.map((r) => ({
      metric: r.metric,
      label: r.label,
      points: r.points,
      sourceRef: r.sourceRef,
      fromQuality: r.fromQuality,
      earnedAt: r.earnedAt,
    })),
    rewardPrizeBuckets: rewardPrizeBuckets.map(({ id, name, createdAt }) => ({ id, name, createdAt })),
    rewardPrizes: rewardPrizes.map((r) => ({
      id: r.id,
      name: r.name,
      cost: r.cost,
      bucketId: r.bucketId,
      createdAt: r.createdAt,
    })),
    rewardRedemptions: rewardRedemptions.map((r) => ({
      prizeId: r.prizeId,
      prizeName: r.prizeName,
      cost: r.cost,
      redeemedAt: r.redeemedAt,
    })),
    tafsirReads: tafsirReads.map(r => ({
      globalAyahNumber: r.globalAyahNumber,
      readDay: r.readDay,
      readAt: r.readAt,
    })),
    goalStreakDays: goalStreakDays.map(({ goal, day, status }) => ({ goal, day, status })),
    ayahNotes: ayahNotes.map((r) => ({
      globalAyahNumber: r.globalAyahNumber,
      pageNumber: r.pageNumber,
      content: r.content,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
  };

  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="quran-tracker-backup-${stamp}.json"`,
  );
  res.status(200).send(JSON.stringify(payload, null, 2));
});

// Route-level body parser with a generous cap. The default 100kb on
// app.use(express.json()) trips well before a real user's recitation_log /
// telawa_log finishes serializing — bumping to 50 MB comfortably covers
// years of daily activity (each row is on the order of ~120 bytes JSON).
const importBodyParser = express.json({ limit: "50mb" });

router.post("/backup/import", requireAuth, importBodyParser, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const parsed = BackupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid backup file", details: parsed.error.message });
    return;
  }
  const data = parsed.data;

  try {
    const counts = await db.transaction(async (tx) => {
      // Per-user advisory lock — serializes the import against any
      // concurrent recite / homework / telawa write so the post-import state
      // is exactly what the file describes (no interleaved partial writes).
      await tx.execute(
        sql`select pg_advisory_xact_lock(${BACKUP_LOCK_NAMESPACE}::int, hashtext(${userId})::int)`,
      );
      await tx.execute(sql`select pg_advisory_xact_lock(${REWARDS_LOCK_NAMESPACE}::int, hashtext(${userId})::int)`);

      // Wipe every user-scoped row first so the import is a clean replace
      // rather than a merge. Delete prizes before their bucket metadata.
      await tx.delete(rewardRedemptionsTable).where(eq(rewardRedemptionsTable.userId, userId));
      await tx.delete(rewardEventsTable).where(eq(rewardEventsTable.userId, userId));
      await tx.delete(rewardHistoryTable).where(eq(rewardHistoryTable.userId, userId));
      await tx.delete(rewardPrizesTable).where(eq(rewardPrizesTable.userId, userId));
      await tx.delete(rewardPrizeBucketsTable).where(eq(rewardPrizeBucketsTable.userId, userId));
      await tx.delete(rewardRulesTable).where(eq(rewardRulesTable.userId, userId));
      await tx.delete(telawaScopeLogTable).where(eq(telawaScopeLogTable.userId, userId));
      await tx.delete(telawaScopeCycleTable).where(eq(telawaScopeCycleTable.userId, userId));
      await tx.delete(telawaLogTable).where(eq(telawaLogTable.userId, userId));
      await tx.delete(telawaKhatmahTable).where(eq(telawaKhatmahTable.userId, userId));
      await tx.delete(homeworkItemsTable).where(eq(homeworkItemsTable.userId, userId));
      await tx.delete(homeworkSessionsTable).where(eq(homeworkSessionsTable.userId, userId));
      await tx.delete(ayahMistakesTable).where(eq(ayahMistakesTable.userId, userId));
      await tx.delete(ayahNotesTable).where(eq(ayahNotesTable.userId, userId));
      await tx.delete(tafsirReadsTable).where(eq(tafsirReadsTable.userId, userId));
      await tx.delete(goalStreakDaysTable).where(eq(goalStreakDaysTable.userId, userId));
      await tx.delete(recitationLogTable).where(eq(recitationLogTable.userId, userId));
      await tx.delete(pageProgressTable).where(eq(pageProgressTable.userId, userId));
      await tx.delete(settingsTable).where(eq(settingsTable.userId, userId));

      // Settings — single row per user. Insert fresh values, falling back to
      // defaults for any missing partial.
      if (data.settings) {
        await tx.insert(settingsTable).values({ userId, ...data.settings });
      }

      if (data.pageProgress.length) {
        await tx.insert(pageProgressTable).values(
          data.pageProgress.map((r) => ({
            userId,
            pageNumber: r.pageNumber,
            customName: r.customName ?? null,
            inScope: r.inScope,
            quality: r.quality ?? null,
            mistakes: r.mistakes ?? null,
            lastRecited: r.lastRecited ?? null,
            dueDate: r.dueDate ?? null,
          })),
        );
      }

      if (data.recitationLog.length) {
        await tx.insert(recitationLogTable).values(
          data.recitationLog.map((r) => ({
            userId,
            pageNumber: r.pageNumber,
            quality: r.quality,
            isScopeSetup: r.isScopeSetup,
            mistakes: r.mistakes ?? null,
            recitedAt: r.recitedAt,
            dueDate: r.dueDate ?? null,
          })),
        );
      }

      if (data.ayahMistakes.length) {
        await tx.insert(ayahMistakesTable).values(
          data.ayahMistakes.map((r) => ({
            userId,
            pageNumber: r.pageNumber,
            surahNumber: r.surahNumber,
            ayahNumberInSurah: r.ayahNumberInSurah,
            globalAyahNumber: r.globalAyahNumber,
            mistakeType: r.mistakeType,
            recitedAt: r.recitedAt,
            resolvedAt: r.resolvedAt ?? null,
          })),
        );
      }

      if (data.tafsirReads.length) {
        const reads = new Map(data.tafsirReads.map(r => [`${r.globalAyahNumber}:${r.readDay}`, r]));
        await tx.insert(tafsirReadsTable).values(
          [...reads.values()].map(r => ({ ...r, userId, readAt: new Date(r.readAt) })),
        );
      }
      if (data.goalStreakDays.length) {
        const days = new Map(data.goalStreakDays.map(r => [`${r.goal}:${r.day}`, r]));
        await tx.insert(goalStreakDaysTable).values([...days.values()].map(r => ({ ...r, userId })));
      }
      if (data.ayahNotes.length) {
        // De-dup on the unique (user, ayah) key — a hand-edited file with
        // two notes for the same ayah keeps the last one instead of failing.
        const notesByAyah = new Map(data.ayahNotes.map((r) => [r.globalAyahNumber, r]));
        await tx.insert(ayahNotesTable).values(
          [...notesByAyah.values()].map((r) => ({
            userId,
            globalAyahNumber: r.globalAyahNumber,
            pageNumber: r.pageNumber,
            content: r.content,
            createdAt: r.createdAt ?? new Date(),
            updatedAt: r.updatedAt ?? r.createdAt ?? new Date(),
          })),
        );
      }

      // Re-issue ids for parent rows (sessions, khatmahs) and remap the
      // children's foreign-key columns to the new ids.
      const sessionIdMap = new Map<number, number>();
      for (const s of data.homeworkSessions) {
        const [inserted] = await tx
          .insert(homeworkSessionsTable)
          .values({ userId, title: s.title, dueDate: s.dueDate })
          .returning({ id: homeworkSessionsTable.id });
        sessionIdMap.set(s.id, inserted.id);
      }

      if (data.homeworkItems.length) {
        // Drop items whose parent session vanished from the export so we
        // never write dangling foreign keys.
        const itemValues = data.homeworkItems
          .map((r) => {
            const newId = sessionIdMap.get(r.homeworkId);
            if (newId === undefined) return null;
            return {
              userId,
              homeworkId: newId,
              pageNumber: r.pageNumber,
              type: r.type,
              completed: r.completed,
              quality: r.quality ?? null,
              completedAt: r.completedAt ?? null,
            };
          })
          .filter((v): v is NonNullable<typeof v> => v !== null);
        if (itemValues.length) await tx.insert(homeworkItemsTable).values(itemValues);
      }

      const khatmahIdMap = new Map<number, number>();
      for (const k of data.telawaKhatmah) {
        const [inserted] = await tx
          .insert(telawaKhatmahTable)
          .values({
            userId,
            startPage: k.startPage,
            cycleNumber: k.cycleNumber,
            pagesPerDay: k.pagesPerDay ?? null,
            startedAt: k.startedAt,
            completedAt: k.completedAt ?? null,
          })
          .returning({ id: telawaKhatmahTable.id });
        khatmahIdMap.set(k.id, inserted.id);
      }

      if (data.telawaLog.length) {
        await tx.insert(telawaLogTable).values(
          data.telawaLog.map((r) => ({
            userId,
            pageNumber: r.pageNumber,
            cycleNumber: r.cycleNumber,
            khatmahId:
              r.khatmahId == null ? null : khatmahIdMap.get(r.khatmahId) ?? null,
            readAt: r.readAt,
          })),
        );
      }

      const scopeCycleIdMap = new Map<number, number>();
      for (const c of data.telawaScopeCycle) {
        const [inserted] = await tx
          .insert(telawaScopeCycleTable)
          .values({
            userId,
            cycleNumber: c.cycleNumber,
            pagesPerDay: c.pagesPerDay ?? null,
            startedAt: c.startedAt,
            completedAt: c.completedAt ?? null,
          })
          .returning({ id: telawaScopeCycleTable.id });
        scopeCycleIdMap.set(c.id, inserted.id);
      }

      if (data.telawaScopeLog.length) {
        await tx.insert(telawaScopeLogTable).values(
          data.telawaScopeLog.map((r) => ({
            userId,
            pageNumber: r.pageNumber,
            cycleNumber: r.cycleNumber,
            cycleId:
              r.cycleId == null ? null : scopeCycleIdMap.get(r.cycleId) ?? null,
            readAt: r.readAt,
          })),
        );
      }

      // Rules first, so rule:<oldId> ledger metrics can be remapped to the
      // freshly assigned ids. Events of rules deleted before the export get
      // a non-numeric key so they can never attach to a future rule id.
      const ruleIdMap = new Map<number, number>();
      for (const r of data.rewardRules) {
        const [inserted] = await tx
          .insert(rewardRulesTable)
          .values({
            userId,
            name: r.name ?? null,
            kind: r.kind,
            metric: r.metric,
            comparator: r.comparator,
            target: r.target,
            points: r.points,
            frequency: r.frequency,
            enabled: r.enabled,
            ...(r.createdAt ? { createdAt: r.createdAt } : {}),
          })
          .returning({ id: rewardRulesTable.id });
        ruleIdMap.set(r.id, inserted.id);
      }
      const remapRuleMetric = (metric: string): string => {
        const m = /^rule:(\d+)$/.exec(metric);
        if (!m) return metric;
        const mapped = ruleIdMap.get(Number(m[1]));
        return mapped !== undefined ? `rule:${mapped}` : `rule:removed-${m[1]}`;
      };

      if (data.rewardEvents.length) {
        await tx.insert(rewardEventsTable).values(
          data.rewardEvents.map((r) => ({
            userId,
            metric: remapRuleMetric(r.metric),
            label: r.label ?? null,
            points: r.points,
            sourceRef: r.sourceRef,
            fromQuality: r.fromQuality ?? null,
            earnedAt: r.earnedAt,
          })),
        );
      }

      if (data.rewardHistory.length) {
        await tx.insert(rewardHistoryTable).values(data.rewardHistory.map(row => ({
          ...row, userId, metric: remapRuleMetric(row.metric),
        })));
      }

      const bucketIdMap = new Map<number, number>();
      for (const bucket of data.rewardPrizeBuckets) {
        const [inserted] = await tx.insert(rewardPrizeBucketsTable).values({
          userId, name: bucket.name, ...(bucket.createdAt ? { createdAt: bucket.createdAt } : {}),
        }).returning({ id: rewardPrizeBucketsTable.id });
        bucketIdMap.set(bucket.id, inserted.id);
      }
      const prizeIdMap = new Map<number, number>();
      for (const p of data.rewardPrizes) {
        const [inserted] = await tx
          .insert(rewardPrizesTable)
          .values({
            userId, name: p.name, cost: p.cost,
            bucketId: p.bucketId == null ? null : bucketIdMap.get(p.bucketId) ?? null,
            ...(p.createdAt ? { createdAt: p.createdAt } : {}),
          })
          .returning({ id: rewardPrizesTable.id });
        prizeIdMap.set(p.id, inserted.id);
      }
      if (data.settings) {
        await tx.update(settingsTable).set({
          actionGoalOrder: data.settings.actionGoalOrder ?? [],
          rewardRuleOrder: [...new Set(data.settings.rewardRuleOrder ?? [])]
            .flatMap(id => ruleIdMap.has(id) ? [ruleIdMap.get(id)!] : []),
          rewardPrizeOrder: [...new Set(data.settings.rewardPrizeOrder ?? [])]
            .flatMap(id => prizeIdMap.has(id) ? [prizeIdMap.get(id)!] : []),
        }).where(eq(settingsTable.userId, userId));
      }

      if (data.rewardRedemptions.length) {
        await tx.insert(rewardRedemptionsTable).values(
          data.rewardRedemptions.map((r) => ({
            userId,
            prizeId: r.prizeId == null ? null : prizeIdMap.get(r.prizeId) ?? null,
            prizeName: r.prizeName,
            cost: r.cost,
            redeemedAt: r.redeemedAt,
          })),
        );
      }

      return {
        settings: data.settings ? 1 : 0,
        pageProgress: data.pageProgress.length,
        recitationLog: data.recitationLog.length,
        ayahMistakes: data.ayahMistakes.length,
        homeworkSessions: data.homeworkSessions.length,
        homeworkItems: data.homeworkItems.length,
        telawaKhatmah: data.telawaKhatmah.length,
        telawaLog: data.telawaLog.length,
        telawaScopeCycle: data.telawaScopeCycle.length,
        telawaScopeLog: data.telawaScopeLog.length,
        rewardRules: data.rewardRules.length,
        rewardEvents: data.rewardEvents.length,
        rewardPrizes: data.rewardPrizes.length,
        rewardPrizeBuckets: data.rewardPrizeBuckets.length,
        rewardRedemptions: data.rewardRedemptions.length,
        ayahNotes: data.ayahNotes.length,
        tafsirReads: data.tafsirReads.length,
        goalStreakDays: data.goalStreakDays.length,
      };
    });

    req.log?.info({ userId, counts }, "Imported backup");
    res.json({ ok: true, counts });
  } catch (err) {
    req.log?.error({ err, userId }, "Failed to import backup");
    res.status(500).json({ error: "Failed to import backup" });
  }
});

export default router;
