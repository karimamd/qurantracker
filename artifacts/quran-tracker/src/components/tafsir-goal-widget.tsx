import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useGetTafsirToday, getGetTafsirTodayQueryKey, useGetTadabborToday, getGetTadabborTodayQueryKey } from "@workspace/api-client-react";
import { BookOpen, NotebookPen, CheckCircle2, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { GoalStreakBadge, useGoalStreaks } from "@/components/rewards/goal-streak";
import { GoalRewardPreview } from "@/components/rewards/goal-reward-preview";

export function TafsirGoalWidget({ mode = "tafsir" }: { mode?: "tafsir" | "tadabbor" }) {
  const { t: translate, i18n } = useTranslation();
  const t = (key: string, options?: Record<string, unknown>) =>
    translate(key.replace("actions.tafsir", `actions.${mode}`), options);
  const tafsir = useGetTafsirToday({
    query: { queryKey: getGetTafsirTodayQueryKey(), enabled: mode === "tafsir", staleTime: 0, refetchOnMount: "always" },
  });
  const tadabbor = useGetTadabborToday({
    query: { queryKey: getGetTadabborTodayQueryKey(), enabled: mode === "tadabbor", staleTime: 0, refetchOnMount: "always" },
  });
  const { data, isLoading, isError, refetch } = mode === "tafsir" ? tafsir : tadabbor;
  const Icon = mode === "tafsir" ? BookOpen : NotebookPen;
  const { data: streaks } = useGoalStreaks();

  if (!isLoading && !isError && data?.dailyGoal === 0) return null;

  return (
    <section className="border-t first:border-t-0 px-6 py-4 space-y-3" aria-labelledby={`${mode}-goal-title`} data-testid={`${mode}-goal-widget`}>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <GoalRewardPreview goalKey={mode} streaks={streaks?.goals} />
            <h3 id={`${mode}-goal-title`} className="text-lg font-bold flex items-center gap-2">
              <Icon className="w-5 h-5 text-primary" />
              {t("actions.tafsir.title")}
            </h3>
            <GoalStreakBadge goalKey={mode} streaks={streaks?.goals} />
          </div>
          <Link href={`/settings?goal=${mode}`} className="inline-flex shrink-0 items-center gap-1 text-sm text-primary underline" data-testid={`${mode}-goal-settings`}>
            <Settings className="w-4 h-4" />{translate("actions.changeGoal")}
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">{t("actions.tafsir.description")}</p>
      </div>
      <div className="space-y-3">
        {isLoading ? <Skeleton className="h-24" /> : isError || !data ? (
          <div className="space-y-2">
            <p className="text-sm text-destructive">{t("actions.tafsir.failed")}</p>
            <Button variant="outline" onClick={() => refetch()}>{t("actions.tafsir.retry")}</Button>
          </div>
        ) : (
          <>
            <p className="text-lg font-bold" data-testid={`${mode}-goal-progress`}>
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
            {mode === "tadabbor" && (
              <p className="text-xs text-muted-foreground">
                {t("actions.tafsir.rewardHint")}{" "}
                <Link href="/rewards" className="text-primary underline">{t("actions.tafsir.configureRewards")}</Link>
              </p>
            )}
            {data.nextAyahNumber == null ? (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">{t("actions.tafsir.empty")}</p>
                <Link href="/scope/setup"><Button variant="outline">{t("actions.tafsir.setScope")}</Button></Link>
              </div>
            ) : (
              <>
                <p className="text-sm text-muted-foreground" data-testid={`${mode}-scope-coverage`}>
                  {t("actions.tafsir.coverage", { done: data.scopeAyahs - data.unreadAyahs, total: data.scopeAyahs })}
                </p>
                <p className="text-sm text-muted-foreground" data-testid={`${mode}-next-reason`}>
                  {data.nextIsReread
                    ? t("actions.tafsir.reread", { date: data.nextLastReadAt ? new Date(data.nextLastReadAt).toLocaleString(i18n.language) : "" })
                    : t("actions.tafsir.unread")}
                </p>
                <Link href={`/ayahs/${data.nextAyahNumber}?${mode === "tafsir" ? "tafsir" : "notes"}=1`} className="block">
                  <Button className="w-full gap-2" data-testid={`${mode}-goal-next`}>
                    <Icon className="w-4 h-4" />
                    {t(data.nextIsReread ? "actions.tafsir.reviewNext" : "actions.tafsir.readNext")}
                  </Button>
                </Link>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
