import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useGetTafsirToday, getGetTafsirTodayQueryKey } from "@workspace/api-client-react";
import { BookOpen, CheckCircle2, Settings } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";

export function TafsirGoalWidget() {
  const { t, i18n } = useTranslation();
  const { data, isLoading, isError, refetch } = useGetTafsirToday({
    query: { queryKey: getGetTafsirTodayQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });

  return (
    <Card data-testid="tafsir-goal-widget">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="text-lg flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-primary" />
            {t("actions.tafsir.title")}
          </CardTitle>
          <Link href="/settings" aria-label={t("actions.tafsir.settings")}>
            <Settings className="w-4 h-4 text-muted-foreground" />
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">{t("actions.tafsir.description")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? <Skeleton className="h-24" /> : isError || !data ? (
          <div className="space-y-2">
            <p className="text-sm text-destructive">{t("actions.tafsir.failed")}</p>
            <Button variant="outline" onClick={() => refetch()}>{t("actions.tafsir.retry")}</Button>
          </div>
        ) : (
          <>
            <p className="text-2xl font-bold" data-testid="tafsir-goal-progress">
              {data.dailyGoal > 0
                ? t("actions.tafsir.progress", { done: data.todayCount, goal: data.dailyGoal })
                : t("actions.tafsir.count", { count: data.todayCount })}
            </p>
            {data.dailyGoal > 0 ? (
              <Progress value={Math.min(100, data.todayCount / data.dailyGoal * 100)} aria-label={t("actions.tafsir.title")} />
            ) : <p className="text-sm text-muted-foreground">{t("actions.tafsir.disabled")}</p>}
            {data.goalReached && (
              <p className="text-sm text-primary font-medium flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" />{t("actions.tafsir.reached")}
              </p>
            )}
            {data.nextAyahNumber == null ? (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">{t("actions.tafsir.empty")}</p>
                <Link href="/scope/setup"><Button variant="outline">{t("actions.tafsir.setScope")}</Button></Link>
              </div>
            ) : (
              <>
                <p className="text-sm text-muted-foreground" data-testid="tafsir-scope-coverage">
                  {t("actions.tafsir.coverage", { done: data.scopeAyahs - data.unreadAyahs, total: data.scopeAyahs })}
                </p>
                <p className="text-sm text-muted-foreground" data-testid="tafsir-next-reason">
                  {data.nextIsReread
                    ? t("actions.tafsir.reread", { date: data.nextLastReadAt ? new Date(data.nextLastReadAt).toLocaleString(i18n.language) : "" })
                    : t("actions.tafsir.unread")}
                </p>
                <Link href={`/ayahs/${data.nextAyahNumber}?tafsir=1`} className="block">
                  <Button className="w-full gap-2" data-testid="tafsir-goal-next">
                    <BookOpen className="w-4 h-4" />
                    {t(data.nextIsReread ? "actions.tafsir.reviewNext" : "actions.tafsir.readNext")}
                  </Button>
                </Link>
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
