/** Unread ayahs in Quran order first, then the least recently read tafseer. */
export function selectNextTafsir(
  scopeAyahs: readonly number[],
  reads: readonly { globalAyahNumber: number; lastReadAt: string | Date }[],
) {
  const scoped = [...new Set(scopeAyahs)].sort((a, b) => a - b);
  const latest = new Map<number, number>();
  for (const read of reads) {
    const time = new Date(read.lastReadAt).getTime();
    latest.set(read.globalAyahNumber, Math.max(latest.get(read.globalAyahNumber) ?? -Infinity, time));
  }
  const unread = scoped.filter(n => !latest.has(n));
  const next = unread[0] ?? [...scoped].sort((a, b) =>
    latest.get(a)! - latest.get(b)! || a - b,
  )[0] ?? null;
  const lastRead = next == null ? undefined : latest.get(next);
  return {
    scopeAyahs: scoped.length,
    unreadAyahs: unread.length,
    nextAyahNumber: next,
    nextIsReread: next != null && lastRead != null,
    nextLastReadAt: lastRead == null ? null : new Date(lastRead).toISOString(),
  };
}
