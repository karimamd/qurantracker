/**
 * Scheduled command (dev, via tsx):
 *   pnpm --filter @workspace/api-server email-progress-reminders
 *   pnpm --filter @workspace/api-server email-progress-reminders -- --dry-run
 *
 * Production (Replit Scheduled Deployment, daily, before 23:59 UTC because
 * digests are computed for the current UTC day):
 *   build: pnpm --filter @workspace/api-server run build
 *   run:   node --enable-source-maps artifacts/api-server/dist/email-progress-reminders-cli.mjs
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