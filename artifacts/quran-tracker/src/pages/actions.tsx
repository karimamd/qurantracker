/**
 * Actions tab — an action-only companion to the Dashboard.
 *
 * First widget: the combined day goal (Khatmah + in-scope reading + homework
 * reading, raised to settings.dailyGoalMinimum). One stacked bar shows how
 * far today's reading is from the goal, and every unmet part links straight
 * to the next page in the Reader. The math lives server-side
 * (GET /progress/day-goal, see api-server lib/day-goal.ts).
 */
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useGetDayGoal, getGetDayGoalQueryKey, useGetSettings, type DayGoal } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BookOpen, CheckCircle2, Target, Trophy, Settings as SettingsIcon } from "lucide-react";
import { readerUrl } from "@/lib/reader-url";
import { cn } from "@/lib/utils";
import { TafsirGoalWidget } from "@/components/tafsir-goal-widget";
import { GoalStreakBadge, useGoalStreaks } from "@/components/rewards/goal-streak";
import { GoalRewardPreview } from "@/components/rewards/goal-reward-preview";

type PartKey = "telawa" | "scope" | "homework" | "extra";

const PART_COLOR: Record<PartKey, string> = {
  telawa: "bg-primary",
  scope: "bg-teal-500",
  homework: "bg-violet-500",
  extra: "bg-amber-500",
};

interface Part {
  key: PartKey;
  target: number;
  counted: number;
  nextPage: number | null;
}

/** Track targets plus the "extra" gap the minimum adds, in priority order. */
function goalParts(g: DayGoal): Part[] {
  const parts: Part[] = g.tracks
    .filter(tr => tr.target > 0)
    .map(tr => ({ key: tr.key, target: tr.target, counted: Math.min(tr.done, tr.target), nextPage: tr.nextPage }));
  if (g.extraNeeded > 0) {
    parts.push({
      key: "extra",
      target: g.extraNeeded,
      counted: g.extraDone,
      // Only point at a page once the tracks themselves are done — before
      // that, the track rows are the right place to act.
      nextPage: g.nextTrack === "extra" ? g.nextPage : null,
    });
  }
  return parts;
}

function DayGoalChart({ goal, parts }: { goal: number; parts: Part[] }) {
  const { t } = useTranslation();
  const done = parts.reduce((s, p) => s + p.counted, 0);
  return (
    <div
      className="flex h-5 w-full overflow-hidden rounded-full bg-muted"
      role="img"
      aria-label={t("actions.dayGoal.chartLabel", { done, goal })}
      data-testid="day-goal-chart"
    >
      {parts.map(p => (
        // Each part reserves its share of the goal; the filled portion is
        // what's done, the faded rest is what's left on that part.
        <div
          key={p.key}
          className="relative h-full border-e border-background/80 last:border-e-0"
          style={{ width: `${(p.target / Math.max(1, goal)) * 100}%` }}
        >
          <div className={cn("absolute inset-0 opacity-20", PART_COLOR[p.key])} />
          <div
            className={cn("absolute inset-y-0 start-0 transition-all", PART_COLOR[p.key])}
            style={{ width: `${(p.counted / Math.max(1, p.target)) * 100}%` }}
          />
        </div>
      ))}
    </div>
  );
}

function DayGoalWidget() {
  const { t } = useTranslation();
  // Reads recorded on other screens don't all invalidate this query, so
  // always refetch on open (cached data still paints instantly).
  const { data: g, isLoading } = useGetDayGoal({
    query: { queryKey: getGetDayGoalQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const { data: settings } = useGetSettings();
  const { data: streaks } = useGoalStreaks();
  const hideOnJump = settings?.hideReaderOnJump !== false;

  if (isLoading) return <Skeleton className="h-64 rounded-xl" />;
  if (!g) return null;

  if (g.goal === 0) {
    return (
      <>
        <CardContent className="py-6 space-y-3 text-center">
          <Target className="w-8 h-8 mx-auto text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t("actions.dayGoal.empty")}</p>
          <Link href="/settings?goal=minimum">
            <Button variant="outline" size="sm" className="gap-1.5">
              <SettingsIcon className="w-4 h-4" /> {t("actions.changeGoals")}
            </Button>
          </Link>
        </CardContent>
      </>
    );
  }

  const parts = goalParts(g);
  const left = Math.max(0, g.goal - g.progress);
  const pct = Math.round((g.progress / g.goal) * 100);
  const nextTrackLabel = g.nextTrack !== "none" ? t(`actions.dayGoal.tracks.${g.nextTrack}`) : null;
  const keepGoingPage = g.reached ? g.tracks.find(tr => tr.nextPage != null)?.nextPage ?? null : null;

  return (
    <>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <GoalRewardPreview goalKey="day" streaks={streaks?.goals} />
          <CardTitle className="text-base font-bold text-primary flex items-center gap-1.5">
            <Target className="w-4 h-4" />
            {t("actions.dayGoal.title")}
          </CardTitle>
          <GoalStreakBadge goalKey="day" streaks={streaks?.goals} />
        </div>
        <Link href="/settings?goal=minimum" className="inline-flex items-center gap-1 text-sm text-primary underline" data-testid="day-goal-settings">
          <SettingsIcon className="w-4 h-4" />{t("actions.changeGoals")}
        </Link>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-2xl font-bold" data-testid="day-goal-progress">
              {t("actions.dayGoal.progress", { done: g.progress, goal: g.goal })}
            </p>
            <p className={cn("text-sm font-medium", g.reached ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
              {g.reached ? (
                <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-4 h-4" />{t("actions.dayGoal.reached")}</span>
              ) : (
                t("actions.dayGoal.left", { count: left })
              )}
            </p>
          </div>
          <span className="text-3xl font-bold tabular-nums text-muted-foreground/70">{pct}%</span>
        </div>

        <DayGoalChart goal={g.goal} parts={parts} />

        {g.nextPage != null && g.nextTrack !== "none" && (
          <Link href={readerUrl(g.nextPage, hideOnJump)} className="block">
            <Button className="w-full h-12 text-base gap-2" data-testid="day-goal-next">
              <BookOpen className="w-5 h-5" />
              <span>{t("actions.dayGoal.goTo", { page: g.nextPage })}</span>
              {nextTrackLabel && (
                <span className="text-xs font-normal opacity-80">· {nextTrackLabel}</span>
              )}
            </Button>
          </Link>
        )}
        {keepGoingPage != null && (
          <Link href={readerUrl(keepGoingPage, hideOnJump)} className="block">
            <Button variant="outline" className="w-full gap-2" data-testid="day-goal-keep-going">
              <BookOpen className="w-4 h-4" />
              {t("actions.dayGoal.keepGoing", { page: keepGoingPage })}
            </Button>
          </Link>
        )}

        <ul className="space-y-1.5" data-testid="day-goal-parts">
          {parts.map(p => {
            const met = p.counted >= p.target;
            return (
              <li key={p.key} className="flex flex-wrap items-center gap-2 text-sm" data-testid={`day-goal-part-${p.key}`}>
                {p.key !== "extra" && <GoalRewardPreview goalKey={p.key} streaks={streaks?.goals} />}
                <span className={cn("w-2.5 h-2.5 rounded-full shrink-0", PART_COLOR[p.key])} />
                <div className="flex-1 min-w-0">
                  <span className="block truncate text-base font-semibold leading-snug text-foreground">{t(`actions.dayGoal.tracks.${p.key}`)}</span>
                  <Link href={`/settings?goal=${p.key === "extra" ? "minimum" : p.key}`} className="text-xs text-primary underline" data-testid={`day-goal-part-${p.key}-settings`}>
                    {t("actions.changeGoal")}
                  </Link>
                </div>
                {p.key !== "extra" && <GoalStreakBadge goalKey={p.key} streaks={streaks?.goals} className="w-12" />}
                <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
                <span className="tabular-nums text-muted-foreground">
                  {t("actions.dayGoal.trackProgress", { done: p.counted, target: p.target })}
                </span>
                {met ? (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 text-xs font-medium w-20 justify-end">
                    <CheckCircle2 className="w-3.5 h-3.5" />{t("actions.dayGoal.trackDone")}
                  </span>
                ) : p.nextPage != null ? (
                  <Link href={readerUrl(p.nextPage, hideOnJump)}>
                    <Button size="sm" variant="outline" className="h-7 px-2 text-xs w-20" data-testid={`day-goal-part-${p.key}-go`}>
                      {t("actions.dayGoal.open", { page: p.nextPage })}
                    </Button>
                  </Link>
                ) : (
                  <span className="w-20" />
                )}
                </div>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t text-xs text-muted-foreground">
          <span className="pt-2">
            {g.minimum > 0 ? t("actions.dayGoal.minimumNote", { count: g.minimum }) : null}
          </span>
          <Link href="/rewards" className="pt-2 inline-flex items-center gap-1 hover:text-foreground" data-testid="day-goal-points">
            <Trophy className="w-3.5 h-3.5 text-amber-500" />
            {t("actions.dayGoal.pointsToday", { count: g.todayPoints })}
            {g.bonusPoints > 0 && <> ({t("actions.dayGoal.bonusIncluded", { count: g.bonusPoints })})</>}
          </Link>
        </div>
      </CardContent>
    </>
  );
}

export default function ActionsPage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h2 className="text-2xl font-semibold">{t("actions.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("actions.subtitle")}</p>
      </div>
      <Card className="border shadow-sm overflow-hidden" data-testid="day-goal-card">
        <DayGoalWidget />
        <TafsirGoalWidget />
        <TafsirGoalWidget mode="tadabbor" />
      </Card>
    </div>
  );
}
