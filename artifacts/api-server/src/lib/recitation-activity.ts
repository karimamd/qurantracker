/** Activity counts attempts, not distinct pages or their latest status. */
export function countRecitationActivity(
  records: readonly { quality: string; isScopeSetup?: boolean }[],
) {
  const attempts = records.filter(record => !record.isScopeSetup);
  return {
    recitedPagesToday: attempts.length,
    recitedGoodPlusToday: attempts.filter(
      ({ quality }) => quality === "good" || quality === "excellent",
    ).length,
    recitedExcellentToday: attempts.filter(
      ({ quality }) => quality === "excellent",
    ).length,
  };
}
