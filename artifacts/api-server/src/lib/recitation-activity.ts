/** Activity counts attempts, not distinct pages or their latest status. */
export function countRecitationActivity(attempts: readonly { quality: string }[]) {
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
