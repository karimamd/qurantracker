import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { History } from "lucide-react";
import { listRewardHistory, getListRewardHistoryQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBreakdownLabel } from "./reward-rules";
import { parseStreakBonusLabel } from "./goal-streak";

export function RewardHistorySection() {
  const { t, i18n } = useTranslation();
  const breakdownLabel = useBreakdownLabel();
  const history = useInfiniteQuery({
    queryKey: getListRewardHistoryQueryKey(),
    queryFn: ({ pageParam }) => listRewardHistory({ offset: pageParam, limit: 50 }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => last.hasMore ? pages.length * 50 : undefined,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const items = history.data?.pages.flatMap(page => page.items) ?? [];
  const locale = i18n.language.startsWith("ar") ? "ar" : "en-GB";

  return (
    <Card className="border shadow-sm" data-testid="rewards-history-section">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <History className="w-4 h-4 text-primary" />
          {t("rewards.history.title")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{t("rewards.history.description")}</p>
      </CardHeader>
      <CardContent className="pt-1 pb-3">
        {history.isLoading && <Skeleton className="h-16" />}
        {history.isError && (
          <div role="alert" className="text-sm space-y-2">
            <p>{t("rewards.history.loadFailed")}</p>
            <Button variant="outline" size="sm" onClick={() => history.refetch()}>
              {t("rewards.history.retry")}
            </Button>
          </div>
        )}
        {!history.isLoading && !history.isError && !items.length && (
          <p className="text-sm text-muted-foreground py-3">{t("rewards.history.empty")}</p>
        )}
        <div className="divide-y">
          {items.map(item => (
            <div key={item.id} className="flex items-start justify-between gap-3 py-3" data-testid={`reward-history-${item.id}`}>
              <div className="min-w-0">
                <p className="text-sm font-medium break-words">
                  {item.metric.startsWith("streakBonus:")
                    ? breakdownLabel(item.metric)
                    : item.label || (item.rewardMetric
                      ? t(`rewards.metricKey.${item.rewardMetric}`, { defaultValue: breakdownLabel(item.metric) })
                      : breakdownLabel(item.metric))}
                </p>
                {item.metric.startsWith("streakBonus:") && parseStreakBonusLabel(item.label) && (
                  <p className="text-xs text-amber-700 dark:text-amber-400" data-testid={`reward-history-${item.id}-streak`}>
                    {t("rewards.streaks.historyDetail", parseStreakBonusLabel(item.label)!)}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">{t(`rewards.history.${item.kind}`)}</p>
                <time dateTime={item.occurredAt} className="text-xs text-muted-foreground">
                  {new Date(item.occurredAt).toLocaleString(locale, {
                    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
                  })}
                </time>
                {item.historical && (
                  <p className="text-xs text-muted-foreground mt-1">{t("rewards.history.historical")}</p>
                )}
              </div>
              <span dir="ltr" className={`shrink-0 text-lg font-bold tabular-nums ${item.points > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                {item.points > 0 ? "+" : "−"}{Math.abs(item.points).toLocaleString(locale)}
                <span className="block text-[10px] font-normal text-muted-foreground text-center">{t("rewards.history.points")}</span>
              </span>
            </div>
          ))}
        </div>
        {history.hasNextPage && (
          <Button className="w-full mt-2" variant="outline" disabled={history.isFetchingNextPage}
            onClick={() => history.fetchNextPage()} data-testid="rewards-history-more">
            {t("rewards.history.loadMore")}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
