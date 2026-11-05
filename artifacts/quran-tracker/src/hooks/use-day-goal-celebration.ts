/**
 * Watches today's combined day goal and shows a short toast the moment it
 * flips from "not reached" to "reached" after an action on this screen,
 * with today's points (activity + day-goal bonus rule, if the user has one).
 *
 * Returns `refresh()`: call it wherever the screen invalidates progress after
 * a recorded read/recitation. It refetches the day goal and arms the toast,
 * so a page load that merely finds the goal already reached stays quiet.
 */
import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useGetDayGoal, getGetDayGoalQueryKey } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

const TOAST_MS = 5000;

export function useDayGoalCelebration() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  // staleTime 0: the persisted cache may hold an older day's state; the
  // baseline must come from a fresh fetch.
  const { data, isFetchedAfterMount } = useGetDayGoal({
    query: { queryKey: getGetDayGoalQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const prevReached = useRef<boolean | undefined>(undefined);
  const armed = useRef(false);

  useEffect(() => {
    if (!data || !isFetchedAfterMount) return;
    if (armed.current && prevReached.current === false && data.reached) {
      const activity = Math.max(0, data.todayPoints - data.bonusPoints);
      toast({
        title: t("actions.toast.title"),
        description: data.bonusPoints > 0
          ? t("actions.toast.pointsWithBonus", { goal: data.goal, points: data.todayPoints, activity, bonus: data.bonusPoints })
          : t("actions.toast.points", { goal: data.goal, points: data.todayPoints }),
        duration: TOAST_MS,
      });
    }
    prevReached.current = data.reached;
  }, [data, isFetchedAfterMount, t, toast]);

  return useCallback(() => {
    armed.current = true;
    queryClient.invalidateQueries({ queryKey: getGetDayGoalQueryKey() });
  }, [queryClient]);
}
