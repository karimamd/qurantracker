const DAY = 86_400_000;
type Status = { quality: string | null; at: Date; setup?: boolean };
export interface PacingPage {
  pageNumber: number;
  dueDate: Date;
  before: Status | null;
  current: Status | null;
  neededToday?: boolean;
}

/** Calendar-day distance avoids DST changing the number of practice days. */
function calendarDay(d: Date) {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
}
function green(status: Status | null, cutoff: number) {
  return !!status && !status.setup && (status.quality === "good" || status.quality === "excellent")
    && status.at.getTime() >= cutoff;
}

export function computeHomeworkPacing(enabled: boolean, pages: readonly PacingPage[], now: Date) {
  const empty = { enabled, target: 0, done: 0, remaining: 0, nextPage: null as number | null };
  if (!enabled) return empty;
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const cutoff = now.getTime() - 7 * DAY;
  // Overlapping assignments share one page, owned by its earliest deadline.
  const unique = new Map<number, PacingPage>();
  for (const page of pages) {
    if (calendarDay(page.dueDate) < calendarDay(now)) continue;
    const prev = unique.get(page.pageNumber);
    if (!prev || page.dueDate < prev.dueDate) unique.set(page.pageNumber, page);
  }
  const groups = new Map<number, { backlog: number; done: number; next: number | null; remaining: number }>();
  for (const page of unique.values()) {
    const days = Math.max(1, calendarDay(page.dueDate) - calendarDay(now) + 1);
    const g = groups.get(days) ?? { backlog: 0, done: 0, next: null, remaining: 0 };
    const currentGreen = green(page.current, cutoff);
    // Reconstruct today's backlog from pre-day status, retaining regressions
    // recorded today even after they are fixed. No write-on-read snapshot.
    const neededAtStart = !green(page.before, cutoff) || page.neededToday === true;
    if (neededAtStart) {
      g.backlog++;
      if (currentGreen && page.current!.at >= start) g.done++;
    }
    if (!currentGreen) {
      g.remaining++;
      if (!neededAtStart) g.backlog++;
      if (g.next == null) g.next = page.pageNumber;
    }
    groups.set(days, g);
  }
  let target = 0, done = 0, remaining = 0, nextPage: number | null = null;
  for (const [days, g] of [...groups].sort((a, b) => a[0] - b[0])) {
    const share = Math.ceil(g.backlog / days);
    target += share;
    done += Math.min(share, g.done);
    remaining += g.remaining;
    if (nextPage == null && g.done < share) nextPage = g.next;
  }
  return { enabled, target, done, remaining, nextPage };
}
