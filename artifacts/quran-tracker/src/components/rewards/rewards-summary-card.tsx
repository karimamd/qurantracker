import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Trophy, ChevronRight } from "lucide-react";
import { useGetRewardsSummary, getGetRewardsSummaryQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";

/** Shared by Dashboard and Actions; always refresh the available balance on open. */
export function RewardsSummaryCard({ testId = "dashboard-rewards-card" }: { testId?: string }) {
  const { t } = useTranslation();
  const { data, isLoading, isError, refetch, isFetching } = useGetRewardsSummary({
    query: { queryKey: getGetRewardsSummaryQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  if (isLoading) return <Skeleton className="h-28 rounded-xl" />;
  if (isError || !data) return (
    <div className="rounded-xl border-2 border-amber-300 bg-amber-50/60 dark:bg-amber-950/20 dark:border-amber-800 py-4 px-5 flex flex-wrap items-center justify-between gap-3"
      data-testid={`${testId}-error`}>
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-11 h-11 rounded-full bg-amber-400/20 flex items-center justify-center shrink-0">
          <Trophy className="w-6 h-6 text-amber-600 dark:text-amber-400" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide mb-0.5">{t("rewards.dashboard.title")}</p>
          <p className="text-sm text-muted-foreground">{t("common.loadError")}</p>
        </div>
      </div>
      <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>{t("common.retry")}</Button>
    </div>
  );
  const scale = Math.max(10, data.bestDayPoints);
  const pct = Math.min(100, Math.round(data.todayPoints / scale * 100));
  return (
    <Link href="/rewards"
      className="block rounded-xl shadow-sm hover:shadow-md transition-all border-2 border-amber-300 bg-gradient-to-br from-amber-50 to-yellow-50 dark:from-amber-950/40 dark:to-yellow-950/30 dark:border-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid={testId}>
      <div className="py-4 px-5">
        <div className="flex flex-wrap items-center justify-between mb-3 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-amber-400/25 flex items-center justify-center shrink-0">
              <Trophy className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide mb-0.5">{t("rewards.dashboard.title")}</p>
              <p className="font-semibold text-sm">{t("rewards.dashboard.todayPoints", { count: data.todayPoints })}</p>
            </div>
          </div>
          <div className="text-end shrink-0">
            <p className="text-[11px] text-muted-foreground leading-tight">{t("rewards.dashboard.balanceLabel")}</p>
            <p className="text-2xl font-bold text-amber-700 dark:text-amber-400 leading-tight tabular-nums" data-testid={`${testId}-balance`}>{data.balance}</p>
          </div>
        </div>
        <Progress value={pct} className="h-2" aria-label={t("rewards.dashboard.todayPoints", { count: data.todayPoints })} />
        <span className="mt-3 flex items-center justify-end gap-1 text-sm font-semibold text-amber-800 dark:text-amber-300">
          {t("rewards.dashboard.claimRewards")}<ChevronRight className="w-4 h-4 rtl:rotate-180" />
        </span>
      </div>
    </Link>
  );
}
