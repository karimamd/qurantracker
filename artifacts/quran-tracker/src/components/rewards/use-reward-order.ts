import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  useGetSettings, useUpdateSettings, getGetSettingsQueryKey, isOfflineQueued, type Settings,
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

type OrderField = "rewardPrizeOrder" | "rewardRuleOrder";

/** Missing/deleted IDs are ignored; newly created items keep their default order at the end. */
export function orderRewardItems<T extends { id: number }>(items: T[], ids: readonly number[]): T[] {
  const positions = new Map(ids.map((id, index) => [id, index]));
  return [...items].sort((a, b) =>
    (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity),
  );
}

export function useRewardOrder<T extends { id: number }>(items: T[], field: OrderField) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const settings = useGetSettings({
    query: { queryKey: getGetSettingsQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const update = useUpdateSettings();
  const [pendingOrder, setPendingOrder] = useState<number[] | null>(null);
  const ordered = orderRewardItems(items, pendingOrder ?? settings.data?.[field] ?? []);
  const writeCache = (ids: number[]) => {
    queryClient.setQueryData<Settings>(getGetSettingsQueryKey(), previous =>
      previous ? { ...previous, [field]: ids } : previous,
    );
  };
  const save = (ids: number[]) => {
    if (update.isPending || !settings.data) return;
    setPendingOrder(ids);
    update.mutate({ data: { [field]: ids } }, {
      onSuccess: saved => {
        writeCache(saved[field]);
        setPendingOrder(null);
        queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
      },
      onError: error => {
        if (isOfflineQueued(error)) {
          writeCache(ids);
          toast({ title: t("offline.savedLocally") });
        } else {
          toast({ title: t("rewards.orderSaveFailed"), variant: "destructive" });
        }
        setPendingOrder(null);
      },
    });
  };
  return {
    items: ordered,
    save,
    disabled: !settings.data || update.isPending,
    saving: update.isPending,
    loadError: settings.isError,
    retry: settings.refetch,
  };
}
