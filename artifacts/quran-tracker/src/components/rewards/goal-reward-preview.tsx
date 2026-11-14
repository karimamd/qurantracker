import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Star } from "lucide-react";
import { useListRewardRules, getListRewardRulesQueryKey, type GoalStreak, type GoalStreakKey } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { goalRewardPreview } from "@/lib/goal-reward";

/** Motivating reward amount before each goal, using its actual current multiplier. */
export function GoalRewardPreview({ goalKey, streaks }: {
  goalKey: GoalStreakKey;
  streaks: GoalStreak[] | undefined;
}) {
  const { t } = useTranslation();
  const { data, isError } = useListRewardRules({
    query: { queryKey: getListRewardRulesQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const streak = streaks?.find(goal => goal.key === goalKey);
  if (isError) return <span role="status" className="text-xs text-muted-foreground">{t("actions.goalReward.loadFailed")}</span>;
  if (!data || !streak) return <Skeleton className="h-14 w-20 shrink-0 rounded-lg" />;

  const { base, total } = goalRewardPreview(data.rules, goalKey, streak.multiplier);
  const label = t("actions.goalReward.label", { base, multiplier: streak.multiplier, total });
  return (
    <Link
      href="/rewards"
      className="inline-flex w-24 shrink-0 flex-col items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-2 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition-colors"
      aria-label={base > 0 ? label : t("actions.goalReward.configure")}
      title={base > 0 ? label : t("actions.goalReward.configure")}
      data-testid={`goal-reward-${goalKey}`}
    >
      <span className="inline-flex items-center gap-1 text-lg font-bold leading-tight tabular-nums" dir="ltr">
        <Star className="h-3.5 w-3.5 fill-amber-500/25" aria-hidden="true" />
        +{total}
      </span>
      <span className="text-[10px] font-medium">{t("rewards.history.points")}</span>
      {base > 0 ? (
        <span className="text-xs font-semibold tabular-nums whitespace-nowrap" dir="ltr">{base} × {streak.multiplier}</span>
      ) : (
        <span className="text-[10px] underline text-center">{t("actions.goalReward.configure")}</span>
      )}
    </Link>
  );
}
