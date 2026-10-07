/**
 * Daily progress reminder worker.
 *
 * This module is deliberately independent of Express request state.  The
 * worker runs from a scheduled CLI, so it uses the singleton logger and
 * resolves both the Clerk email and the user's current preference at send
 * time.  No guest id is ever eligible for a send.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { clerkClient } from "@clerk/express";
import { ReplitConnectors } from "@replit/connectors-sdk";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import {
  db,
  ayahAttemptsTable,
  emailProgressReminderSendsTable,
  homeworkItemsTable,
  homeworkSessionsTable,
  pageProgressTable,
  recitationLogTable,
  settingsTable,
  telawaLogTable,
  telawaKhatmahTable,
  telawaScopeCycleTable,
  telawaScopeLogTable,
} from "@workspace/db";
import { getWeeklyReadCounts } from "./progress-helpers";
import { logger } from "./logger";
import { orderedReading } from "./ordered-reading";

export const APP_BASE_URL = "https://qurantracker.replit.app";
const GUEST_PREFIX = "guest_";
const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
const RETRY_AFTER_MS = 15 * 60 * 1000;

export interface ProgressReminderDigest {
  date: string;
  streakDays: number;
  telawa: { readToday: number; goal: number; nextPage: number };
  telawaInScope: {
    readToday: number;
    readInCycle: number;
    totalInScope: number;
    goal: number;
    nextPage: number | null;
  };
  homework: {
    weeklyGoal: number;
    pages: number;
    pagesAtGoal: number;
    dueSoon: number;
    overdue: number;
  };
  activity7d: { activeDays: number; recitations: number; telawaReads: number; recitationsToday: number };
}

function reminderPriority(digest: ProgressReminderDigest): {
  subject: string;
  actionLabel: string;
  actionLabelAr: string;
  actionUrl: string;
} {
  if (digest.homework.overdue > 0) {
    return {
      subject: `Overdue homework needs attention / واجب متأخر يحتاج انتباهك`,
      actionLabel: "Open homework",
      actionLabelAr: "افتح الواجب",
      actionUrl: `${APP_BASE_URL}/homework`,
    };
  }
  if (digest.streakDays > 0 && digest.activity7d.recitationsToday === 0) {
    return {
      subject: `Protect your ${digest.streakDays}-day streak / حافظ على تتابعك لمدة ${digest.streakDays} أيام`,
      actionLabel: "Recite now",
      actionLabelAr: "ابدأ التسميع",
      actionUrl: `${APP_BASE_URL}/reader`,
    };
  }
  if (digest.telawa.readToday < digest.telawa.goal) {
    return {
      subject: `Your Telawa goal is waiting / هدف التلاوة بانتظارك`,
      actionLabel: "Continue Telawa",
      actionLabelAr: "تابع التلاوة",
      actionUrl: `${APP_BASE_URL}/telawa`,
    };
  }
  if (digest.homework.pagesAtGoal < digest.homework.pages) {
    return {
      subject: `Keep up with this week's homework / واصل تقدّمك في واجب هذا الأسبوع`,
      actionLabel: "Continue homework",
      actionLabelAr: "تابع الواجب",
      actionUrl: `${APP_BASE_URL}/homework`,
    };
  }
  return {
    subject: `Your Quran Tracker progress / ملخص تقدّمك في القرآن`,
    actionLabel: "Open Quran Tracker",
    actionLabelAr: "افتح متعقب القرآن",
    actionUrl: `${APP_BASE_URL}/dashboard`,
  };
}

export function isReminderUseful(digest: ProgressReminderDigest): boolean {
  const hasRecitationToday = digest.activity7d.recitationsToday > 0;
  return digest.homework.overdue > 0 ||
    digest.homework.dueSoon > 0 ||
    digest.homework.pagesAtGoal < digest.homework.pages ||
    digest.telawa.readToday < digest.telawa.goal ||
    (digest.telawaInScope.totalInScope > 0 &&
      digest.telawaInScope.nextPage !== null &&
      digest.telawaInScope.readToday < digest.telawaInScope.goal) ||
    (digest.streakDays > 0 && !hasRecitationToday);
}

export interface ReminderRunOptions {
  now?: Date;
  dryRun?: boolean;
}

export interface ReminderRunResult {
  considered: number;
  sent: number;
  skipped: number;
  failed: number;
  dryRun: boolean;
}

function utcStart(now: Date, daysAgo = 0): Date {
  return new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() - daysAgo,
  ));
}

function utcDate(now: Date): string {
  return utcStart(now).toISOString().slice(0, 10);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isGuestUserId(userId: string): boolean {
  return userId.startsWith(GUEST_PREFIX);
}

function clampError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 2_000);
}

function daysWithActivity(
  rows: Array<{ at: Date }>,
  start: Date,
  end: Date,
): Set<string> {
  const days = new Set<string>();
  for (const row of rows) {
    if (row.at >= start && row.at < end) days.add(dateKey(row.at));
  }
  return days;
}

/**
 * Build the same high-level figures shown by the app's progress surfaces,
 * without creating lazy rows (a scheduled job must be read-only apart from
 * its delivery ledger).
 */
export async function buildReminderDigest(
  userId: string,
  now = new Date(),
): Promise<ProgressReminderDigest> {
  const today = utcStart(now);
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1_000);
  const sevenDaysAgo = utcStart(now, 6);
  const weekStart = sevenDaysAgo;
  const sevenDayEnd = tomorrow;

  const settingsPromise = db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.userId, userId))
    .limit(1);
  const pagesPromise = db
    .select()
    .from(pageProgressTable)
    .where(and(eq(pageProgressTable.userId, userId), eq(pageProgressTable.inScope, true)));
  const recitationsPromise = db
    .select({
      id: recitationLogTable.id,
      pageNumber: recitationLogTable.pageNumber,
      recitedAt: recitationLogTable.recitedAt,
    })
    .from(recitationLogTable)
    .where(eq(recitationLogTable.userId, userId));
  const telawaPromise = db
    .select({
      id: telawaLogTable.id,
      pageNumber: telawaLogTable.pageNumber,
      readAt: telawaLogTable.readAt,
      khatmahId: telawaLogTable.khatmahId,
    })
    .from(telawaLogTable)
    .where(eq(telawaLogTable.userId, userId));
  const activeKhatmahPromise = db
    .select()
    .from(telawaKhatmahTable)
    .where(eq(telawaKhatmahTable.userId, userId))
    .orderBy(desc(telawaKhatmahTable.id));
  const activeScopeCyclePromise = db
    .select()
    .from(telawaScopeCycleTable)
    .where(eq(telawaScopeCycleTable.userId, userId))
    .orderBy(desc(telawaScopeCycleTable.id));
  const scopePromise = db
    .select({
      id: telawaScopeLogTable.id,
      pageNumber: telawaScopeLogTable.pageNumber,
      readAt: telawaScopeLogTable.readAt,
      cycleId: telawaScopeLogTable.cycleId,
    })
    .from(telawaScopeLogTable)
    .where(eq(telawaScopeLogTable.userId, userId));
  const attemptsPromise = db
    .select({ attemptedAt: ayahAttemptsTable.attemptedAt })
    .from(ayahAttemptsTable)
    .where(and(eq(ayahAttemptsTable.userId, userId), gte(ayahAttemptsTable.attemptedAt, sevenDaysAgo)));
  const [settingsRows, pages, recitations, telawaReads, activeKhatmahRows, activeScopeCycleRows, scopeReads, attempts] = await Promise.all([
    settingsPromise,
    pagesPromise,
    recitationsPromise,
    telawaPromise,
    activeKhatmahPromise,
    activeScopeCyclePromise,
    scopePromise,
    attemptsPromise,
  ]);
  const settings = settingsRows[0];
  const goal = settings?.telawaPagesPerDay ?? 5;
  const inScopeNumbers = new Set(pages.map((page) => page.pageNumber));
  const activeKhatmah = activeKhatmahRows.find((r) => r.completedAt === null);
  const activeScopeCycle = activeScopeCycleRows.find((r) => r.completedAt === null);

  // The existing overview's streak starts with today, but permits a user who
  // has not acted yet today to continue yesterday's streak.
  const recitationDays = new Set(recitations.map((row) => dateKey(row.recitedAt)));
  let streakDays = 0;
  for (let offset = 0; offset < 365; offset++) {
    const d = utcStart(now, offset);
    if (recitationDays.has(dateKey(d))) {
      streakDays++;
    } else if (offset === 0) {
      continue;
    } else {
      break;
    }
  }

  const acceptedTelawa = activeKhatmahRows.flatMap((cycle) =>
    orderedReading(
      Array.from({ length: 604 }, (_, i) => ((cycle.startPage - 1 + i) % 604) + 1),
      telawaReads.filter((r) => r.khatmahId === cycle.id && r.readAt < tomorrow),
      today,
    ).accepted.map((r) => ({ ...r, khatmahId: cycle.id })),
  );
  const telawaToday = acceptedTelawa.filter((row) => row.readAt >= today).length;
  // Match routes/telawa.ts: the cursor is based on the active Khatmah's
  // number of reads, not on the most recently inserted row (which can belong
  // to a prior cycle or be out of order).
  const activeKhatmahReads = activeKhatmah
    ? acceptedTelawa.filter((row) => row.khatmahId === activeKhatmah.id).length
    : 0;
  const telawaGoal = activeKhatmah?.pagesPerDay ?? goal;
  const telawaNextPage = activeKhatmah
    ? ((activeKhatmah.startPage - 1 + activeKhatmahReads) % 604) + 1
    : 1;

  let scopeReadToday = 0;
  let scopeCycleCovered = new Set<number>();
  const scopePages = [...inScopeNumbers].sort((a, b) => a - b);
  for (const cycle of activeScopeCycleRows) {
    if (cycle.completedAt && cycle.completedAt < today) continue;
    const progress = orderedReading(scopePages, [
      ...scopeReads.filter((r) => r.cycleId === cycle.id),
      ...recitations.filter((r) => r.recitedAt >= cycle.startedAt)
        .map((r) => ({ ...r, readAt: r.recitedAt })),
    ].filter((r) => r.readAt < tomorrow && (!cycle.completedAt || r.readAt < cycle.completedAt)), today);
    scopeReadToday += progress.readToday;
    if (cycle.id === activeScopeCycle?.id) scopeCycleCovered = progress.covered;
  }
  const scopeGoal = activeScopeCycle?.pagesPerDay ?? goal;
  const scopeNextPage = pages
    .map((page) => page.pageNumber)
    .sort((a, b) => a - b)
    .find((pageNumber) => !scopeCycleCovered.has(pageNumber)) ?? null;

  const sessions = await db
    .select()
    .from(homeworkSessionsTable)
    .where(eq(homeworkSessionsTable.userId, userId));
  const homeworkItems = sessions.length === 0
    ? []
    : await db
      .select({
        homeworkId: homeworkItemsTable.homeworkId,
        pageNumber: homeworkItemsTable.pageNumber,
        quality: pageProgressTable.quality,
      })
      .from(homeworkItemsTable)
      .leftJoin(
        pageProgressTable,
        and(
          eq(pageProgressTable.userId, userId),
          eq(pageProgressTable.pageNumber, homeworkItemsTable.pageNumber),
        ),
      )
      .where(and(
        eq(homeworkItemsTable.userId, userId),
        inArray(homeworkItemsTable.homeworkId, sessions.map((s) => s.id)),
      ));
  // Match GET /homework exactly: completion is derived from live
  // page_progress quality, and due dates remain active for the whole due
  // date day (overdue starts after the route's +24-hour grace period).
  const completedBySession = new Map<number, { total: number; completed: number }>();
  for (const item of homeworkItems) {
    const summary = completedBySession.get(item.homeworkId) ?? { total: 0, completed: 0 };
    summary.total++;
    if (item.quality === "good" || item.quality === "excellent") summary.completed++;
    completedBySession.set(item.homeworkId, summary);
  }
  const isOverdue = (session: typeof sessions[number]): boolean =>
    now.getTime() >= session.dueDate.getTime() + 24 * 60 * 60 * 1_000;
  const actionableSessions = sessions.filter((session) => {
    const summary = completedBySession.get(session.id) ?? { total: 0, completed: 0 };
    return !(summary.completed === summary.total && summary.total > 0);
  });
  const actionableIds = new Set(actionableSessions.map((session) => session.id));
  const actionableItems = homeworkItems.filter((item) => actionableIds.has(item.homeworkId));
  const homeworkPages = Array.from(new Set(actionableItems.map((item) => item.pageNumber)));
  const weeklyCounts = await getWeeklyReadCounts(userId, homeworkPages, weekStart);
  const pagesAtGoal = new Set<number>();
  for (const page of homeworkPages) {
    if ((weeklyCounts.get(page) ?? 0) >= (settings?.homeworkWeeklyReadGoal ?? 3)) {
      pagesAtGoal.add(page);
    }
  }
  const homeworkDueSoon = actionableSessions.filter((session) =>
    !isOverdue(session) &&
    session.dueDate >= today &&
    session.dueDate < new Date(today.getTime() + 7 * 24 * 60 * 60 * 1_000),
  ).length;
  const homeworkOverdue = actionableSessions.filter(isOverdue).length;
  const recentRecitations = recitations.filter((row) => row.recitedAt >= sevenDaysAgo);
  const recitationsToday = recitations.filter(
    (row) => row.recitedAt >= today && row.recitedAt < tomorrow,
  ).length;
  const recentTelawa = telawaReads.filter((row) => row.readAt >= sevenDaysAgo);
  const activityDays = daysWithActivity(
    [
      ...recentRecitations.map((row) => ({ at: row.recitedAt })),
      ...recentTelawa.map((row) => ({ at: row.readAt })),
      ...scopeReads.map((row) => ({ at: row.readAt })),
      ...attempts.map((row) => ({ at: row.attemptedAt })),
    ],
    sevenDaysAgo,
    sevenDayEnd,
  );

  return {
    date: utcDate(now),
    streakDays,
    telawa: { readToday: telawaToday, goal: telawaGoal, nextPage: telawaNextPage },
    telawaInScope: {
      readToday: scopeReadToday,
      readInCycle: scopeCycleCovered.size,
      totalInScope: inScopeNumbers.size,
      goal: scopeGoal,
      nextPage: scopeNextPage,
    },
    homework: {
      weeklyGoal: settings?.homeworkWeeklyReadGoal ?? 3,
      pages: homeworkPages.length,
      pagesAtGoal: pagesAtGoal.size,
      dueSoon: homeworkDueSoon,
      overdue: homeworkOverdue,
    },
    activity7d: {
      activeDays: activityDays.size,
      recitations: recentRecitations.length,
      telawaReads: recentTelawa.length,
      recitationsToday,
    },
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatProgressReminderEmail(
  digest: ProgressReminderDigest,
  userId: string,
  now = new Date(),
): { subject: string; html: string; text: string } {
  const disableUrl = createDisableUrl(userId, now);
  const priority = reminderPriority(digest);
  const readerUrl = `${APP_BASE_URL}/reader`;
  const telawaUrl = `${APP_BASE_URL}/telawa`;
  const homeworkUrl = `${APP_BASE_URL}/homework`;
  const settingsUrl = `${APP_BASE_URL}/settings`;
  const lines = [
    `Streak: ${digest.streakDays} day${digest.streakDays === 1 ? "" : "s"} / التتابع: ${digest.streakDays} ${digest.streakDays === 1 ? "يوم" : "أيام"}`,
    `Telawa today: ${digest.telawa.readToday}/${digest.telawa.goal}; next page: ${digest.telawa.nextPage} / تلاوة اليوم: ${digest.telawa.readToday}/${digest.telawa.goal}؛ الصفحة التالية: ${digest.telawa.nextPage}`,
    `In-scope today: ${digest.telawaInScope.readToday}/${digest.telawaInScope.goal}; cycle: ${digest.telawaInScope.readInCycle}/${digest.telawaInScope.totalInScope}; next page: ${digest.telawaInScope.nextPage ?? "—"} / في النطاق اليوم: ${digest.telawaInScope.readToday}/${digest.telawaInScope.goal}؛ الدورة: ${digest.telawaInScope.readInCycle}/${digest.telawaInScope.totalInScope}؛ الصفحة التالية: ${digest.telawaInScope.nextPage ?? "—"}`,
    `Homework pages at weekly goal: ${digest.homework.pagesAtGoal}/${digest.homework.pages} / صفحات الواجب التي حققت الهدف الأسبوعي: ${digest.homework.pagesAtGoal}/${digest.homework.pages}`,
    `Homework due in 7 days: ${digest.homework.dueSoon}; overdue: ${digest.homework.overdue} / الواجبات خلال 7 أيام: ${digest.homework.dueSoon}؛ المتأخرة: ${digest.homework.overdue}`,
    `Activity in the last 7 days: ${digest.activity7d.activeDays} active day(s), ${digest.activity7d.recitations} recitation(s), ${digest.activity7d.telawaReads} Telawa read(s) / النشاط خلال آخر 7 أيام: ${digest.activity7d.activeDays} أيام نشطة، ${digest.activity7d.recitations} تسميع، ${digest.activity7d.telawaReads} تلاوة`,
  ];
  const text = [
    "Your Quran Tracker progress / ملخص تقدمك في متعقب القرآن",
    ...lines,
    "",
    `${priority.actionLabel} / ${priority.actionLabelAr}: ${priority.actionUrl}`,
    `Reader / المصحف: ${readerUrl}`,
    `Telawa / التلاوة: ${telawaUrl}`,
    `Homework / الواجب: ${homeworkUrl}`,
    `Settings / الإعدادات: ${settingsUrl}`,
    `Disable these reminders / إيقاف هذه التذكيرات: ${disableUrl}`,
  ].join("\n");
  const htmlLines = lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("");
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937">
    <h1>Your Quran Tracker progress</h1><h2 dir="rtl">ملخص تقدمك في متعقب القرآن</h2>
    <ul>${htmlLines}</ul>
    <p><a href="${escapeHtml(priority.actionUrl)}" style="display:inline-block;background:#16705a;color:white;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">${escapeHtml(priority.actionLabel)} / ${escapeHtml(priority.actionLabelAr)}</a></p>
    <p><a href="${readerUrl}">Reader / المصحف</a> · <a href="${telawaUrl}">Telawa / التلاوة</a> · <a href="${homeworkUrl}">Homework / الواجب</a> · <a href="${settingsUrl}">Settings / الإعدادات</a></p>
    <p style="font-size:12px"><a href="${escapeHtml(disableUrl)}">Disable reminders / إيقاف التذكيرات</a></p>
  </body></html>`;
  return {
    subject: `${priority.subject} — ${digest.date}`,
    html,
    text,
  };
}

function requireSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is required for reminder links");
  return secret;
}

function signPayload(payload: string): string {
  return createHmac("sha256", requireSessionSecret()).update(payload).digest("base64url");
}

export function createDisableToken(userId: string, now = new Date()): string {
  const payload = `${userId}|${Math.floor(now.getTime() / 1_000) + TOKEN_TTL_SECONDS}`;
  return `${Buffer.from(payload).toString("base64url")}.${signPayload(payload)}`;
}

export function verifyDisableToken(token: string, now = new Date()): { userId: string } | null {
  try {
    const [encoded, signature] = token.split(".");
    if (!encoded || !signature) return null;
    const payload = Buffer.from(encoded, "base64url").toString("utf8");
    const expected = signPayload(payload);
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (actualBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(actualBuffer, expectedBuffer)) return null;
    const divider = payload.lastIndexOf("|");
    const userId = payload.slice(0, divider);
    const expiresAt = Number(payload.slice(divider + 1));
    if (!userId || !Number.isSafeInteger(expiresAt) || expiresAt < Math.floor(now.getTime() / 1_000)) {
      return null;
    }
    return { userId };
  } catch {
    return null;
  }
}

export function createDisableUrl(userId: string, now?: Date): string {
  return `${APP_BASE_URL}/api/email-reminders/disable?token=${encodeURIComponent(createDisableToken(userId, now))}`;
}

async function getVerifiedPrimaryEmail(userId: string): Promise<string | null> {
  if (isGuestUserId(userId)) return null;
  const user = await clerkClient.users.getUser(userId);
  const primary = user.emailAddresses.find((address) => address.id === user.primaryEmailAddressId);
  if (!primary || primary.verification?.status !== "verified") return null;
  return primary.emailAddress;
}

async function sendThroughResend(
  to: string,
  email: { subject: string; html: string; text: string },
  disableUrl: string,
  idempotencyKey: string,
): Promise<void> {
  const from = process.env.RESEND_FROM_EMAIL;
  if (!from) throw new Error("RESEND_FROM_EMAIL is required to send reminder email");
  const response = await new ReplitConnectors().proxy("resend", "/emails", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: {
      from,
      to: [to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      headers: {
        "List-Unsubscribe": `<${disableUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    },
  });
  if (!response.ok) {
    throw new Error(`Resend proxy returned ${response.status}: ${(await response.text()).slice(0, 500)}`);
  }
}

export function reminderIdempotencyKey(userId: string, digestDate: string): string {
  return `quran-progress-${createHash("sha256")
    .update(`${userId}:${digestDate}`)
    .digest("hex")}`;
}

async function claimLedger(userId: string, digestDate: string, now: Date) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(emailProgressReminderSendsTable)
      .where(and(
        eq(emailProgressReminderSendsTable.userId, userId),
        eq(emailProgressReminderSendsTable.digestDate, digestDate),
      ))
      .limit(1);
    if (existing?.status === "sent") return null;
    if (existing?.status === "sending" &&
      existing.lastAttemptAt &&
      now.getTime() - existing.lastAttemptAt.getTime() < RETRY_AFTER_MS) return null;

    if (!existing) {
      const [inserted] = await tx
        .insert(emailProgressReminderSendsTable)
        .values({
          userId,
          digestDate,
          status: "sending",
          attemptCount: 1,
          lastAttemptAt: now,
        })
        .onConflictDoNothing({
          target: [emailProgressReminderSendsTable.userId, emailProgressReminderSendsTable.digestDate],
        })
        .returning();
      if (inserted) return inserted;
      return null;
    }
    const [claimed] = await tx
      .update(emailProgressReminderSendsTable)
      .set({
        status: "sending",
        attemptCount: existing.attemptCount + 1,
        lastAttemptAt: now,
        lastError: null,
        updatedAt: now,
      })
      .where(and(
        eq(emailProgressReminderSendsTable.id, existing.id),
        or(
          eq(emailProgressReminderSendsTable.status, "failed"),
          and(
            eq(emailProgressReminderSendsTable.status, "sending"),
            lt(emailProgressReminderSendsTable.lastAttemptAt, new Date(now.getTime() - RETRY_AFTER_MS)),
          ),
        ),
      ))
      .returning();
    return claimed ?? null;
  });
}

export async function sendDailyProgressReminders(
  options: ReminderRunOptions = {},
): Promise<ReminderRunResult> {
  const now = options.now ?? new Date();
  const digestDate = utcDate(now);
  const enabled = await db
    .select({ userId: settingsTable.userId })
    .from(settingsTable)
    .where(and(
      eq(settingsTable.emailProgressRemindersEnabled, true),
      isNotNull(settingsTable.userId),
    ));
  const result: ReminderRunResult = {
    considered: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    dryRun: options.dryRun === true,
  };

  for (const row of enabled) {
    const userId = row.userId;
    if (!userId || isGuestUserId(userId)) {
      result.skipped++;
      continue;
    }
    result.considered++;
    let email: string | null;
    try {
      email = await getVerifiedPrimaryEmail(userId);
    } catch (error) {
      result.failed++;
      logger.warn({ err: error, userId }, "Could not resolve verified reminder email");
      continue;
    }
    if (!email) {
      result.skipped++;
      continue;
    }
    let digest: ProgressReminderDigest;
    try {
      digest = await buildReminderDigest(userId, now);
    } catch (error) {
      result.failed++;
      logger.error({ err: error, userId }, "Could not build progress reminder digest");
      continue;
    }
    if (!isReminderUseful(digest)) {
      result.skipped++;
      continue;
    }
    if (options.dryRun) {
      logger.info({ userId, digest }, "Reminder dry run");
      result.sent++;
      continue;
    }
    let ledger: Awaited<ReturnType<typeof claimLedger>>;
    try {
      ledger = await claimLedger(userId, digestDate, now);
    } catch (error) {
      result.failed++;
      logger.error({ err: error, userId }, "Could not claim progress reminder ledger");
      continue;
    }
    if (!ledger) {
      result.skipped++;
      continue;
    }
    try {
      const disableUrl = createDisableUrl(userId, now);
      const message = formatProgressReminderEmail(digest, userId, now);
      // Preference may have changed after the initial candidate query or
      // while the digest was being built. Recheck immediately before handing
      // the message to the provider.
      const [stillEnabled] = await db
        .select({ enabled: settingsTable.emailProgressRemindersEnabled })
        .from(settingsTable)
        .where(and(
          eq(settingsTable.userId, userId),
          eq(settingsTable.emailProgressRemindersEnabled, true),
        ))
        .limit(1);
      if (!stillEnabled?.enabled) {
        await db
          .update(emailProgressReminderSendsTable)
          .set({
            status: "cancelled",
            lastError: "Reminder preference disabled before delivery",
            updatedAt: new Date(),
          })
          .where(eq(emailProgressReminderSendsTable.id, ledger.id));
        result.skipped++;
        continue;
      }
      await sendThroughResend(
        email,
        message,
        disableUrl,
        reminderIdempotencyKey(userId, digestDate),
      );
      await db
        .update(emailProgressReminderSendsTable)
        .set({ status: "sent", sentAt: new Date(), updatedAt: new Date(), lastError: null })
        .where(eq(emailProgressReminderSendsTable.id, ledger.id));
      result.sent++;
    } catch (error) {
      result.failed++;
      try {
        await db
          .update(emailProgressReminderSendsTable)
          .set({ status: "failed", lastError: clampError(error), updatedAt: new Date() })
          .where(eq(emailProgressReminderSendsTable.id, ledger.id));
      } catch (ledgerError) {
        logger.error({ err: ledgerError, userId }, "Could not record progress reminder failure");
      }
      logger.error({ err: error, userId }, "Progress reminder send failed");
    }
  }
  return result;
}