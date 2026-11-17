/**
 * Rewards page (/rewards) — points balance, earning history, prizes, and
 * redemption history, plus the user's live metrics and editable earning
 * rules (components/rewards/reward-rules.tsx).
 *
 * Points are earned on the server by evaluating the user's rules against
 * live metrics (see api-server lib/rewards.ts). Prizes are the spend side:
 * users define prizes with a point cost and collect them when the balance
 * allows.
 */
import { useTranslation } from "react-i18next";
import { format, parseISO } from "date-fns";
import { useGetRewardsSummary, getGetRewardsSummaryQueryKey } from "@workspace/api-client-react";
import { RewardRulesSection, useBreakdownLabel } from "@/components/rewards/reward-rules";
import { PrizesSection } from "@/components/rewards/prizes-section";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { Trophy, Gift, Star } from "lucide-react";
import { RewardHistorySection } from "@/components/rewards/reward-history";
import { StreakMultipliersSection } from "@/components/rewards/streak-multipliers";

function BalanceSection() {
  const { t } = useTranslation();
  const { data, isLoading } = useGetRewardsSummary({
    query: { queryKey: getGetRewardsSummaryQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });

  if (isLoading) return <Skeleton className="h-24 rounded-xl" />;
  if (!data) return null;

  return (
    <Card className="border shadow-sm" data-testid="rewards-balance-card">
      <CardContent className="py-4 px-4 text-center">
        <Star className="w-5 h-5 mx-auto text-amber-500 mb-1" />
        <p className="text-2xl font-bold" data-testid="rewards-balance-value">{data.balance}</p>
        <p className="text-xs text-muted-foreground">{t("rewards.balance")}</p>
      </CardContent>
    </Card>
  );
}

function SummarySection() {
  const { t } = useTranslation();
  const { data, isLoading } = useGetRewardsSummary({
    query: { queryKey: getGetRewardsSummaryQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const breakdownLabel = useBreakdownLabel();

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
      </div>
    );
  }
  if (!data) return null;

  const chartData = data.dailyPoints.map(d => ({
    ...d,
    label: format(parseISO(d.date), "MMM d"),
    shortLabel: format(parseISO(d.date), "d"),
  }));
  const hasAny = data.dailyPoints.some(d => d.points > 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Card className="border shadow-sm">
          <CardContent className="py-4 px-4 text-center">
            <Trophy className="w-5 h-5 mx-auto text-primary mb-1" />
            <p className="text-2xl font-bold" data-testid="rewards-today-value">{data.todayPoints}</p>
            <p className="text-xs text-muted-foreground">{t("rewards.today")}</p>
          </CardContent>
        </Card>
        <Card className="border shadow-sm">
          <CardContent className="py-4 px-4 text-center">
            <Gift className="w-5 h-5 mx-auto text-rose-500 mb-1" />
            <p className="text-2xl font-bold">{data.totalSpent}</p>
            <p className="text-xs text-muted-foreground">{t("rewards.spent")}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border shadow-sm" data-testid="rewards-daily-chart">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">{t("rewards.dailyChartTitle")}</CardTitle>
            <span className="text-xs text-muted-foreground">{t("rewards.last14Days")}</span>
          </div>
        </CardHeader>
        <CardContent className="pt-2 pb-4 px-2">
          {!hasAny ? (
            <div className="h-32 flex items-center justify-center">
              <p className="text-sm text-muted-foreground">{t("rewards.noPointsYet")}</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={140}>
              <BarChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }} barSize={12}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                  axisLine={false}
                  tickLine={false}
                  interval={1}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0].payload as (typeof chartData)[0];
                    return (
                      <div className="bg-background border rounded-lg shadow-md px-3 py-2 text-sm">
                        <div className="font-medium">{d.label}</div>
                        <div className="text-muted-foreground">{t("rewards.pointsCount", { count: d.points })}</div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="points" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {data.byMetric.length > 0 && (
        <Card className="border shadow-sm" data-testid="rewards-breakdown">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">{t("rewards.breakdownTitle")}</CardTitle>
              <span className="text-xs text-muted-foreground">{t("rewards.last30Days")}</span>
            </div>
          </CardHeader>
          <CardContent className="pt-1 pb-3">
            <div className="divide-y">
              {data.byMetric.map(row => (
                <div key={row.metric} className="flex items-center justify-between py-2">
                  <span className="text-sm min-w-0 me-3">{breakdownLabel(row.metric, row.label)}</span>
                  <span className="text-sm font-semibold shrink-0">{t("rewards.pointsCount", { count: row.points })}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function RewardsPage() {
  const { t } = useTranslation();
  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4" data-testid="rewards-page">
      <div className="flex items-center gap-2">
        <Trophy className="w-6 h-6 text-primary" />
        <h1 className="text-xl font-bold">{t("rewards.title")}</h1>
      </div>
      <BalanceSection />
      <PrizesSection />
      <RewardRulesSection />
      <StreakMultipliersSection />
      <SummarySection />
      <RewardHistorySection />
    </div>
  );
}
