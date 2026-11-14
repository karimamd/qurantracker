/**
 * Goal streaks — per-goal consecutive-day streak with the streak multiplier
 * (configured on the Rewards page) shown in small text below it. Data comes
 * from GET /progress/goal-streaks, which syncs today's rewards first.
 */
import { useTranslation } from "react-i18next";
import { Flame } from "lucide-react";
import {
  useGetGoalStreaks,
  getGetGoalStreaksQueryKey,
  type GoalStreak,
  type GoalStreakKey,
} from "@workspace/api-client-react";
import { cn } from "@/lib/utils";

/** Streak bonus ledger rows store "<multiplier>:<streak>" as their label. */
export function parseStreakBonusLabel(label: string | null | undefined): { multiplier: string; days: number } | null {
  const m = /^(\d+(?:\.\d+)?):(\d+)$/.exec(label ?? "");
  return m ? { multiplier: m[1], days: Number(m[2]) } : null;
}

export function useGoalStreaks() {
  // Reads on other screens don't all invalidate this; refetch on open.
  return useGetGoalStreaks({
    query: { queryKey: getGetGoalStreaksQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
}

function formatMultiplier(m: number) {
  return `×${Number(m.toFixed(2))}`;
}

export function GoalStreakBadge({
  goalKey,
  streaks,
  className,
}: {
  goalKey: GoalStreakKey;
  streaks: GoalStreak[] | undefined;
  className?: string;
}) {
  const { t } = useTranslation();
  const s = streaks?.find(g => g.key === goalKey);
  if (!s) return null;
  const metToday = s.status === "met";
  const hasMultiplier = s.multiplier > 1;

  let detail: string | null = null;
  let detailTitle: string | null = null;
  if (hasMultiplier && metToday) {
    detail = formatMultiplier(s.multiplier);
    detailTitle = t("actions.streak.activeTitle", { multiplier: formatMultiplier(s.multiplier), count: s.bonusToday });
  } else if (hasMultiplier && s.status === "unmet") {
    detail = formatMultiplier(s.multiplier);
    detailTitle = t("actions.streak.pendingTitle", { multiplier: formatMultiplier(s.multiplier) });
  } else if (s.nextTierDays != null && s.nextTierMultiplier != null && s.status !== "off") {
    detail = t("actions.streak.next", { multiplier: formatMultiplier(s.nextTierMultiplier), count: s.nextTierDays });
    detailTitle = t("actions.streak.nextTitle", { multiplier: formatMultiplier(s.nextTierMultiplier), count: s.nextTierDays });
  }
  const title = [t("actions.streak.title", { count: s.streak }), detailTitle].filter(Boolean).join(" · ");

  return (
    <span
      className={cn("inline-flex flex-col items-center leading-tight shrink-0", className)}
      title={title}
      aria-label={title}
      role="img"
      data-testid={`goal-streak-${goalKey}`}
    >
      <span
        className={cn(
          "inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums",
          metToday && s.streak > 0 ? "text-orange-600 dark:text-orange-400" : "text-muted-foreground",
        )}
      >
        <Flame className={cn("w-3.5 h-3.5", metToday && s.streak > 0 && "fill-orange-500/30")} />
        {s.streak}
      </span>
      {detail && (
        <span
          className={cn(
            "text-[10px] tabular-nums whitespace-nowrap",
            hasMultiplier && metToday ? "text-amber-700 dark:text-amber-400 font-medium" : "text-muted-foreground",
          )}
          dir="auto"
          data-testid={`goal-streak-${goalKey}-multiplier`}
        >
          {detail}
        </span>
      )}
    </span>
  );
}
