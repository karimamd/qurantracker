import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  useGetSettings, useUpdateSettings, getGetSettingsQueryKey, isOfflineQueued,
  type ActionGoalKey, type Settings,
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { moveActionGoal, normaliseActionGoalOrder } from "@/lib/action-goals";

/** Optimistic Actions goal priority; patches only actionGoalOrder in the settings cache. */
export function useActionGoalOrder() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const settings = useGetSettings({
    query: { queryKey: getGetSettingsQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const update = useUpdateSettings();
  const saving = useRef(false);
  const [pending, setPending] = useState<ActionGoalKey[] | null>(null);
  const order = normaliseActionGoalOrder(pending ?? settings.data?.actionGoalOrder ?? []);
  const writeCache = (keys: ActionGoalKey[]) => {
    queryClient.setQueryData<Settings>(getGetSettingsQueryKey(), prev =>
      prev ? { ...prev, actionGoalOrder: keys } : prev);
  };
  const move = (visible: readonly ActionGoalKey[], key: ActionGoalKey, delta: -1 | 1) => {
    if (saving.current || update.isPending || !settings.data || settings.isFetching || settings.isError) return;
    const next = moveActionGoal(order, visible, key, delta);
    saving.current = true;
    setPending(next);
    update.mutate({ data: { actionGoalOrder: next } }, {
      onSuccess: saved => {
        writeCache(saved.actionGoalOrder);
        setPending(null);
        queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
      },
      onError: error => {
        if (isOfflineQueued(error)) {
          writeCache(next);
          toast({ title: t("offline.savedLocally") });
        } else {
          toast({ title: t("actions.dayGoal.order.saveFailed"), variant: "destructive" });
        }
        setPending(null);
      },
      onSettled: () => { saving.current = false; },
    });
  };
  return {
    order,
    settings: settings.data,
    settingsLoading: settings.isLoading,
    settingsFetching: settings.isFetching,
    settingsError: settings.isError,
    retrySettings: settings.refetch,
    move,
    saving: update.isPending,
    disabled: !settings.data || update.isPending || settings.isFetching || settings.isError,
  };
}
