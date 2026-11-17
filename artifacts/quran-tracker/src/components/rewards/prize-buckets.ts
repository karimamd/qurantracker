/** Bucket helpers for prizes. `null` = Ungrouped. */
export type BucketKey = number | null;

/** A bucket ID that no longer exists is treated as Ungrouped so no prize disappears. */
export function effectiveBucket(bucketId: number | null | undefined, known: ReadonlySet<number>): BucketKey {
  return bucketId != null && known.has(bucketId) ? bucketId : null;
}

/**
 * Replace only this bucket's slots in the global prize order. Every other
 * prize keeps its exact slot, so filtering or reordering one bucket can
 * never drop or duplicate IDs belonging to another bucket.
 */
export function reorderPrizeBucket(
  items: ReadonlyArray<{ id: number; bucketId: number | null }>,
  bucket: BucketKey,
  known: ReadonlySet<number>,
  reorderedIds: readonly number[],
): number[] {
  const ids = new Set(items.filter(i => effectiveBucket(i.bucketId, known) === bucket).map(i => i.id));
  if (reorderedIds.length !== ids.size || new Set(reorderedIds).size !== ids.size ||
    reorderedIds.some(id => !ids.has(id))) return items.map(i => i.id);
  let n = 0;
  return items.map(i => (ids.has(i.id) ? reorderedIds[n++] : i.id));
}

export function isConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { status?: number }).status === 409;
}
