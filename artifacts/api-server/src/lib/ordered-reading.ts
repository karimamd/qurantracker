export type ReadingEvent = { pageNumber: number; readAt: Date; id: number };

/** Replay actual reading order. An early read never earns deferred credit. */
export function orderedReading(pages: number[], events: ReadingEvent[], todayStart: Date) {
  let count = 0;
  let readToday = 0;
  const accepted: ReadingEvent[] = [];
  for (const event of [...events].sort((a, b) =>
    a.readAt.getTime() - b.readAt.getTime() || a.id - b.id)) {
    if (count >= pages.length || event.pageNumber !== pages[count]) continue;
    count++;
    accepted.push(event);
    if (event.readAt >= todayStart) readToday++;
  }
  return { count, readToday, covered: new Set(pages.slice(0, count)), accepted };
}
