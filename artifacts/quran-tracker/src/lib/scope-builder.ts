/**
 * Pure logic for the scope builder (onboarding + "My scope" editing).
 *
 * A scope item is something the user says they've memorized — a surah, a
 * juz, a rub', or a page range — with its OWN status and rough "last time I
 * recited it". Items are expanded to pages, overlapping pages are resolved
 * by the user's chosen rule, and the result is sent as per-page entries to
 * POST /progress/scope-setup.
 */
import { SURAHS, JUZ_RANGES, getRob3Range, TOTAL_PAGES } from "@/lib/quran-ref";
import type { Quality } from "@/lib/quality";

export type ScopeItemKind = "surah" | "juz" | "rub" | "pages";
export type Recency = "days" | "week" | "month" | "months3";
export type OverlapRule = "recent" | "best";

export const RECENCIES: Recency[] = ["days", "week", "month", "months3"];
export const SETUP_QUALITIES: Quality[] = ["excellent", "good", "hard", "relearn"];

/** How many days ago each rough option represents. */
export const RECENCY_DAYS_AGO: Record<Recency, number> = {
  days: 2,
  week: 7,
  month: 30,
  months3: 100,
};

const QUALITY_RANK: Record<Quality, number> = { excellent: 3, good: 2, hard: 1, relearn: 0 };
const RECENCY_RANK: Record<Recency, number> = { days: 3, week: 2, month: 1, months3: 0 };

export interface ScopeItem {
  /** Stable key, e.g. "surah:2", "juz:30", "rub:5", "pages:10-20". */
  id: string;
  kind: ScopeItemKind;
  /** Surah / juz / rub' number; for page ranges the start page. */
  ref: number;
  /** Only for page ranges. */
  endRef?: number;
  quality: Quality;
  recency: Recency;
}

export function itemId(kind: ScopeItemKind, ref: number, endRef?: number): string {
  return kind === "pages" ? `pages:${ref}-${endRef ?? ref}` : `${kind}:${ref}`;
}

export function itemPageRange(item: Pick<ScopeItem, "kind" | "ref" | "endRef">): [number, number] {
  switch (item.kind) {
    case "surah": {
      const s = SURAHS.find(x => x.number === item.ref);
      return s ? [s.startPage, s.endPage] : [1, 1];
    }
    case "juz": {
      const j = JUZ_RANGES.find(x => x.juz === item.ref);
      return j ? [j.startPage, j.endPage] : [1, 1];
    }
    case "rub": {
      const r = getRob3Range(item.ref);
      return [r.startPage, r.endPage];
    }
    case "pages":
      return [item.ref, item.endRef ?? item.ref];
  }
}

export function itemPages(item: Pick<ScopeItem, "kind" | "ref" | "endRef">): number[] {
  const [start, end] = itemPageRange(item);
  const out: number[] = [];
  for (let p = Math.max(1, start); p <= Math.min(TOTAL_PAGES, end); p++) out.push(p);
  return out;
}

export interface ResolvedPage {
  quality: Quality;
  recency: Recency;
}

function beats(a: ResolvedPage, b: ResolvedPage, rule: OverlapRule): boolean {
  const qa = QUALITY_RANK[a.quality], qb = QUALITY_RANK[b.quality];
  const ra = RECENCY_RANK[a.recency], rb = RECENCY_RANK[b.recency];
  if (rule === "recent") return ra !== rb ? ra > rb : qa > qb;
  return qa !== qb ? qa > qb : ra > rb;
}

/** Expand items to one status/recency per page, resolving overlaps by rule. */
export function resolvePages(items: ScopeItem[], rule: OverlapRule): Map<number, ResolvedPage> {
  const out = new Map<number, ResolvedPage>();
  for (const item of items) {
    const candidate = { quality: item.quality, recency: item.recency };
    for (const p of itemPages(item)) {
      const current = out.get(p);
      if (!current || beats(candidate, current, rule)) out.set(p, candidate);
    }
  }
  return out;
}

/** Number of pages that appear in more than one item. */
export function countOverlapPages(items: ScopeItem[]): number {
  const seen = new Map<number, number>();
  for (const item of items) for (const p of itemPages(item)) seen.set(p, (seen.get(p) ?? 0) + 1);
  let n = 0;
  for (const c of seen.values()) if (c > 1) n++;
  return n;
}

export function recencyToDate(recency: Recency, now: Date = new Date()): Date {
  return new Date(now.getTime() - RECENCY_DAYS_AGO[recency] * 24 * 60 * 60 * 1000);
}

export interface IntervalSettings {
  excellentDays: number;
  goodDays: number;
  hardDays: number;
  relearnDays: number;
}

export type ScheduleStatus = "overdue" | "due_soon" | "on_track";

/** Pages due within this many days count as "due soon" (server rule). */
export const DUE_SOON_DAYS = 3;

export function intervalDays(quality: Quality, settings: IntervalSettings): number {
  return quality === "excellent" ? settings.excellentDays
    : quality === "good" ? settings.goodDays
    : quality === "hard" ? settings.hardDays
    : settings.relearnDays;
}

export interface SchedulePreview {
  recitedAt: Date;
  intervalDays: number;
  dueDate: Date;
  status: ScheduleStatus;
  /** Negative when overdue (whole days, floored like the server). */
  daysUntilDue: number;
}

/**
 * Mirrors the server's calculateDueDate + enrichPageProgress status rules:
 * due = last recited + interval for the status; overdue once due has passed,
 * due soon within DUE_SOON_DAYS, otherwise on track.
 */
export function previewSchedule(page: ResolvedPage, settings: IntervalSettings, now: Date = new Date()): SchedulePreview {
  const interval = intervalDays(page.quality, settings);
  const recitedAt = recencyToDate(page.recency, now);
  const dueDate = new Date(recitedAt);
  dueDate.setDate(dueDate.getDate() + interval);
  const daysUntilDue = Math.floor((dueDate.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
  const status: ScheduleStatus =
    dueDate <= now ? "overdue" : daysUntilDue <= DUE_SOON_DAYS ? "due_soon" : "on_track";
  return { recitedAt, intervalDays: interval, dueDate, status, daysUntilDue };
}

export function previewStatus(page: ResolvedPage, settings: IntervalSettings, now: Date = new Date()): ScheduleStatus {
  return previewSchedule(page, settings, now).status;
}

export function buildEntries(resolved: Map<number, ResolvedPage>, now: Date = new Date()) {
  const dates = Object.fromEntries(
    RECENCIES.map(r => [r, recencyToDate(r, now).toISOString()]),
  ) as Record<Recency, string>;
  return [...resolved.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([pageNumber, v]) => ({ pageNumber, quality: v.quality, recitedAt: dates[v.recency] }));
}

/* ---------- "seen the setup screen" flag (per identity) ---------- */

const SEEN_KEY = "qt_scope_setup_seen";

export function hasSeenScopeSetup(identity: string): boolean {
  try {
    return window.localStorage.getItem(`${SEEN_KEY}:${identity}`) === "1";
  } catch {
    return false;
  }
}

export function markScopeSetupSeen(identity: string): void {
  try {
    window.localStorage.setItem(`${SEEN_KEY}:${identity}`, "1");
  } catch {
    // storage unavailable — worst case the setup screen shows again
  }
}
