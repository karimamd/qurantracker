/**
 * Watches today's goals — the Khatmah daily goal, the in-scope reading goal
 * and the combined day goal — and shows a short toast the moment any of them
 * flips from "not reached" to "reached" after an action on this screen, with
 * today's points (activity + any goal-bonus reward rules).
 *
 * Returns `refresh()`: call it wherever the screen invalidates progress after
 * a recorded read/recitation. It refetches the goals and arms the toast, so a
 * page load that merely finds a goal already reached stays quiet.
 */
import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useGetDayGoal, getGetDayGoalQueryKey, type DayGoal } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

const TOAST_MS = 6000;

type GoalKey = "telawa" | "scope" | "day";
const GOAL_ORDER: GoalKey[] = ["telawa", "scope", "day"];

interface GoalState {
  reached: boolean;
  done: number;
  goal: number;
  bonus: number;
}

function goalStates(d: DayGoal): Record<GoalKey, GoalState> {
  const track = (key: "telawa" | "scope"): GoalState => {
    const tr = d.tracks.find(x => x.key === key);
    if (!tr) return { reached: false, done: 0, goal: 0, bonus: 0 };
    return { reached: tr.target > 0 && tr.done >= tr.target, done: Math.min(tr.done, tr.target), goal: tr.target, bonus: tr.bonusPoints };
  };
  return {
    telawa: track("telawa"),
    scope: track("scope"),
    day: { reached: d.reached, done: d.progress, goal: d.goal, bonus: d.bonusPoints },
  };
}

export function useDayGoalCelebration() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  // staleTime 0: the persisted cache may hold an older day's state; the
  // baseline must come from a fresh fetch.
  const { data, isFetchedAfterMount } = useGetDayGoal({
    query: { queryKey: getGetDayGoalQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const prev = useRef<Record<GoalKey, boolean> | undefined>(undefined);
  const armed = useRef(false);

  useEffect(() => {
    if (!data || !isFetchedAfterMount) return;
    const states = goalStates(data);
    const before = prev.current;
    prev.current = { telawa: states.telawa.reached, scope: states.scope.reached, day: states.day.reached };
    if (!armed.current || !before) return;

    const flipped = GOAL_ORDER.filter(k => states[k].reached && !before[k]);
    if (flipped.length === 0) return;

    const lines: string[] = [];
    if (flipped.length > 1) {
      lines.push(flipped.map(k => t(`actions.toast.goalName.${k}`)).join(" · "));
    } else {
      const s = states[flipped[0]];
      lines.push(t("actions.toast.pagesDone", { done: s.done, goal: s.goal }));
    }
    if (data.todayPoints > 0) {
      const bonuses = GOAL_ORDER.filter(k => states[k].bonus > 0);
      const activity = Math.max(0, data.todayPoints - bonuses.reduce((sum, k) => sum + states[k].bonus, 0));
      const head = t("actions.toast.pointsToday", { count: data.todayPoints });
      lines.push(bonuses.length > 0
        ? `${head}: ${[
          ...(activity > 0 ? [t("actions.toast.activity", { count: activity })] : []),
          ...bonuses.map(k => t(`actions.toast.bonus.${k}`, { count: states[k].bonus })),
        ].join(" + ")}`
        : head);
    }

    toast({
      title: t(flipped.length > 1 ? "actions.toast.title.multiple" : `actions.toast.title.${flipped[0]}`),
      description: lines.join("\n"),
      duration: TOAST_MS,
    });
  }, [data, isFetchedAfterMount, t, toast]);

  return useCallback(() => {
    armed.current = true;
    queryClient.invalidateQueries({ queryKey: getGetDayGoalQueryKey() });
  }, [queryClient]);
}
