import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import {
  useGetDayGoal, getGetDayGoalQueryKey, useGetTafsirToday, getGetTafsirTodayQueryKey,
  useGetTadabborToday, getGetTadabborTodayQueryKey, type ActionGoalKey,
  useGetHomeworkPacing, getGetHomeworkPacingQueryKey,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowDown, ArrowUp, BookOpen, CheckCircle2, Hourglass, Loader2, NotebookPen, Target, Trophy, Settings as SettingsIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { buildActionGoals, nextActionGoal, type ActionGoalDetail } from "@/lib/action-goals";
import { GoalStreakBadge, useGoalStreaks } from "@/components/rewards/goal-streak";
import { GoalRewardPreview } from "@/components/rewards/goal-reward-preview";
import { useActionGoalOrder } from "@/components/use-action-goal-order";

const COLOR: Record<ActionGoalKey, string> = {
  telawa: "bg-primary", scope: "bg-teal-500", homework: "bg-violet-500",
  homeworkHifz: "bg-violet-500", homeworkRevision: "bg-sky-500", extra: "bg-amber-500",
  tafsir: "bg-emerald-600", tadabbor: "bg-rose-400",
  homeworkPacing: "bg-lime-600",
};
const isStudy = (k: ActionGoalKey) => k === "tafsir" || k === "tadabbor";
const READING: readonly ActionGoalKey[] = ["telawa", "scope", "homework", "homeworkHifz", "homeworkRevision"];

function useGoalLabel() {
  const { t } = useTranslation();
  return (k: ActionGoalKey) => isStudy(k) ? t(`actions.${k}.title`) : t(`actions.dayGoal.tracks.${k}`);
}

function GoalRow({ goal, index, count, label, onMove, disabled }: {
  goal: ActionGoalDetail; index: number; count: number; label: string;
  onMove: (d: -1 | 1) => void; disabled: boolean;
}) {
  const { t } = useTranslation();
  const { data: streaks } = useGoalStreaks();
  const k = goal.key;
  const showReward = k !== "extra" && k !== "homeworkPacing";
  const study = goal.study;
  return <li className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 p-3 text-sm" data-testid={`day-goal-part-${k}`}>
    <div className="flex flex-col gap-0.5" role="group" aria-label={label}>
      <Button type="button" size="icon" variant="ghost" className="h-6 w-6" disabled={disabled || index === 0}
        aria-label={t("actions.dayGoal.order.moveUp", { goal: label })} onClick={() => onMove(-1)} data-testid={`day-goal-move-up-${k}`}>
        <ArrowUp className="w-3.5 h-3.5" />
      </Button>
      <Button type="button" size="icon" variant="ghost" className="h-6 w-6" disabled={disabled || index === count - 1}
        aria-label={t("actions.dayGoal.order.moveDown", { goal: label })} onClick={() => onMove(1)} data-testid={`day-goal-move-down-${k}`}>
        <ArrowDown className="w-3.5 h-3.5" />
      </Button>
    </div>
    {showReward && <GoalRewardPreview goalKey={k} streaks={streaks?.goals} />}
    <span className={cn("w-2.5 h-2.5 rounded-full shrink-0", COLOR[k])} />
    <div className="flex-1 min-w-24">
      <span className="block text-base font-semibold leading-snug text-foreground">{label}</span>
      {k === "homeworkPacing" && <span className="block text-xs text-muted-foreground">
        {t(goal.target > 0 ? "actions.homeworkPacing.hint" : "actions.homeworkPacing.onTrack")}
      </span>}
      {study && study.nextAyahNumber != null && <span className="block text-xs text-muted-foreground" data-testid={`${k}-scope-coverage`}>
        {t(`actions.${k}.coverage`, { done: study.scopeAyahs - study.unreadAyahs, total: study.scopeAyahs })}
      </span>}
      {k === "extra" && goal.href == null && !goal.reached && <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <Hourglass className="w-3 h-3" />{t("actions.dayGoal.extraWaiting")}
      </span>}
      <Link href={`/settings?goal=${k === "extra" ? "minimum" : k}`} className="text-xs text-primary underline" data-testid={`day-goal-part-${k}-settings`}>
        {t("actions.changeGoal")}
      </Link>
    </div>
    {showReward && <GoalStreakBadge goalKey={k} streaks={streaks?.goals} className="w-12" />}
    <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
      <span className="tabular-nums text-muted-foreground">
        {study ? t("actions.dayGoal.studyProgress", { done: goal.done, target: goal.target })
          : t("actions.dayGoal.trackProgress", { done: goal.done, target: goal.target })}
      </span>
      {goal.reached ? <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 text-xs font-medium w-20 justify-end">
        <CheckCircle2 className="w-3.5 h-3.5" />{t("actions.dayGoal.trackDone")}
      </span> : goal.href != null ? <Link href={goal.href} data-testid={`day-goal-part-${k}-go`}
        className="inline-flex h-7 w-20 items-center justify-center rounded-md border border-primary/30 px-2 text-xs text-primary hover:bg-primary/5">
        {goal.nextPage != null ? t("actions.dayGoal.open", { page: goal.nextPage }) : t("actions.dayGoal.openStudy")}
      </Link> : <span className="w-20" />}
    </div>
  </li>;
}

export function DailyGoals() {
  const { t } = useTranslation();
  const label = useGoalLabel();
  const opts = { staleTime: 0, refetchOnMount: "always" as const };
  const day = useGetDayGoal({ query: { queryKey: getGetDayGoalQueryKey(), ...opts } });
  const tafsir = useGetTafsirToday({ query: { queryKey: getGetTafsirTodayQueryKey(), ...opts } });
  const tadabbor = useGetTadabborToday({ query: { queryKey: getGetTadabborTodayQueryKey(), ...opts } });
  const pacing = useGetHomeworkPacing({ query: { queryKey: getGetHomeworkPacingQueryKey(), ...opts, refetchOnWindowFocus: true } });
  const ord = useActionGoalOrder();
  const { data: streaks } = useGoalStreaks();

  const loading = day.isLoading || tafsir.isLoading || tadabbor.isLoading || pacing.isLoading || ord.settingsLoading;
  if (loading) return <Skeleton className="h-72 rounded-xl" data-testid="day-goal-loading" />;

  const failures = [
    pacing.isError && { msg: t("actions.dayGoal.studyFailed", { goal: label("homeworkPacing") }), retry: pacing.refetch, id: "pacing" },
    day.isError && { msg: t("actions.dayGoal.failed"), retry: day.refetch, id: "day" },
    tafsir.isError && { msg: t("actions.dayGoal.studyFailed", { goal: t("actions.tafsir.title") }), retry: tafsir.refetch, id: "tafsir" },
    tadabbor.isError && { msg: t("actions.dayGoal.studyFailed", { goal: t("actions.tadabbor.title") }), retry: tadabbor.refetch, id: "tadabbor" },
    ord.settingsError && { msg: t("actions.dayGoal.order.loadFailed"), retry: ord.retrySettings, id: "settings" },
  ].filter(Boolean) as { msg: string; retry: () => unknown; id: string }[];

  const goals = buildActionGoals({
    day: day.data, tafsir: tafsir.data, tadabbor: tadabbor.data, pacing: pacing.data,
    hideOnJump: ord.settings?.hideReaderOnJump !== false, order: ord.order,
  });
  const refreshing = day.isFetching || tafsir.isFetching || tadabbor.isFetching || pacing.isFetching || ord.settingsFetching;
  const blocked = failures.length > 0 || refreshing;
  const next = blocked ? undefined : nextActionGoal(goals);
  const visible = goals.map(g => g.key);
  const g = day.data;
  const hasReading = !!g && g.goal > 0;
  const allDone = !blocked && goals.length > 0 && goals.every(x => x.reached);

  if (!blocked && goals.length === 0 && !hasReading) return null;

  const ctaIcon = next && isStudy(next.key) ? (next.key === "tafsir" ? BookOpen : NotebookPen) : BookOpen;
  const CtaIcon = ctaIcon;
  const ctaSub = next ? (next.nextPage != null ? t("actions.dayGoal.cta.page", { page: next.nextPage })
    : next.study?.nextAyahNumber != null ? t(next.study.nextIsReread ? `actions.${next.key}.reviewNext` : `actions.${next.key}.readNext`)
    : isStudy(next.key) ? t("actions.dayGoal.cta.setScope") : null) : null;

  return <Card className="border shadow-sm overflow-hidden" data-testid="day-goal-card">
    <CardHeader className="pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle className="text-lg font-bold text-primary flex items-center gap-1.5">
            <Target className="w-5 h-5" />{t("actions.dayGoal.goalsTitle")}
          </CardTitle>
        </div>
        <Link href="/settings?goal=minimum" className="inline-flex items-center gap-1 text-sm text-primary underline" data-testid="day-goal-settings">
          <SettingsIcon className="w-4 h-4" />{t("actions.changeGoals")}
        </Link>
      </div>
    </CardHeader>
    <CardContent className="space-y-4">
      {hasReading && g && (() => {
        const parts = goals.filter(x => READING.includes(x.key) || x.key === "extra");
        const pct = Math.round(g.progress / g.goal * 100);
        return <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <GoalRewardPreview goalKey="day" streaks={streaks?.goals} />
            <h3 className="text-base font-semibold">{t("actions.dayGoal.readingTitle")}</h3>
            <GoalStreakBadge goalKey="day" streaks={streaks?.goals} />
          </div>
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-2xl font-bold" data-testid="day-goal-progress">{t("actions.dayGoal.progress", { done: g.progress, goal: g.goal })}</p>
              <p className={cn("text-sm font-medium", g.reached ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
                {g.reached ? <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-4 h-4" />{t("actions.dayGoal.reached")}</span>
                  : t("actions.dayGoal.left", { count: Math.max(0, g.goal - g.progress) })}
              </p>
            </div>
            <span className="text-3xl font-bold tabular-nums text-muted-foreground/70">{pct}%</span>
          </div>
          <div className="flex h-5 w-full overflow-hidden rounded-full bg-muted" role="img"
            aria-label={t("actions.dayGoal.chartLabel", { done: g.progress, goal: g.goal })} data-testid="day-goal-chart">
            {parts.map(p => <div key={p.key} className="relative h-full border-e border-background/80 last:border-e-0" style={{ width: `${p.target / g.goal * 100}%` }}>
              <div className={cn("absolute inset-0 opacity-20", COLOR[p.key])} />
              <div className={cn("absolute inset-y-0 start-0 transition-all", COLOR[p.key])} style={{ width: `${Math.min(1, p.done / p.target) * 100}%` }} />
            </div>)}
          </div>
          <p className="text-xs text-muted-foreground">{t("actions.dayGoal.readingOnly")}</p>
        </div>;
      })()}

      {failures.map(f => <div key={f.id} role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3" data-testid={`day-goal-error-${f.id}`}>
        <p className="text-sm text-destructive">{f.msg}</p>
        <Button size="sm" variant="outline" onClick={() => f.retry()}>{t("actions.dayGoal.order.retry")}</Button>
      </div>)}

      {next && next.href ? <Link href={next.href} data-testid="day-goal-next"
        className="flex w-full min-h-12 items-center justify-center gap-2 rounded-md bg-primary px-4 py-3 text-base font-medium text-primary-foreground shadow-sm hover:bg-primary/90">
        <CtaIcon className="w-5 h-5 shrink-0" />
        <span>{t("actions.dayGoal.cta.continue", { goal: label(next.key) })}
          {ctaSub && <span className="text-xs font-normal opacity-80"> · {ctaSub}</span>}</span>
      </Link> : refreshing && failures.length === 0 ? <Button disabled className="w-full min-h-12 gap-2 text-base" data-testid="day-goal-refreshing">
        <Loader2 className="w-5 h-5 animate-spin" />{t("actions.dayGoal.cta.refreshing")}
      </Button> : allDone ? <Button disabled className="w-full min-h-12 gap-2 text-base" data-testid="day-goal-all-done">
        <CheckCircle2 className="w-5 h-5" />{t("actions.dayGoal.cta.allDone")}
      </Button> : !blocked && goals.length > 0 ? <Button disabled className="w-full min-h-12 gap-2 text-base" data-testid="day-goal-waiting">
        <Hourglass className="w-5 h-5" />{t("actions.dayGoal.cta.waiting")}
      </Button> : null}

      {goals.length > 0 && <section aria-labelledby="day-goal-order-heading" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="day-goal-order-heading" className="text-sm font-semibold">{t("actions.dayGoal.order.heading")}</h3>
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {ord.saving ? <span className="inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />{t("actions.dayGoal.order.saving")}</span>
              : t("actions.dayGoal.order.hint")}
          </span>
        </div>
        <ul className="space-y-3" data-testid="day-goal-parts">
          {goals.map((goal, i) => <GoalRow key={goal.key} goal={goal} index={i} count={goals.length} label={label(goal.key)}
            disabled={ord.disabled} onMove={d => ord.move(visible, goal.key, d)} />)}
        </ul>
      </section>}

      {g && <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t text-xs text-muted-foreground">
        <span className="pt-2">{g.minimum > 0 ? t("actions.dayGoal.minimumNote", { count: g.minimum }) : null}</span>
        <Link href="/rewards" className="pt-2 inline-flex items-center gap-1 hover:text-foreground" data-testid="day-goal-points">
          <Trophy className="w-3.5 h-3.5 text-amber-500" />{t("actions.dayGoal.pointsToday", { count: g.todayPoints })}
          {g.bonusPoints > 0 && <> ({t("actions.dayGoal.bonusIncluded", { count: g.bonusPoints })})</>}
        </Link>
      </div>}
    </CardContent>
  </Card>;
}
