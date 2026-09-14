/**
 * Scheduled command:
 *   pnpm --filter @workspace/api-server email-progress-reminders
 *   pnpm --filter @workspace/api-server email-progress-reminders -- --dry-run
 */
import { logger } from "./lib/logger";
import { sendDailyProgressReminders } from "./lib/email-progress-reminders";

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");

try {
  const result = await sendDailyProgressReminders({ dryRun });
  logger.info(result, dryRun ? "Progress reminder dry run complete" : "Progress reminder run complete");
  process.exitCode = result.failed > 0 ? 1 : 0;
} catch (error) {
  logger.error({ err: error }, "Progress reminder command failed");
  process.exitCode = 1;
}