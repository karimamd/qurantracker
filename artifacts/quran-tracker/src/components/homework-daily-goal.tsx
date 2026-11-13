import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetSettings, useUpdateSettings, getGetSettingsQueryKey, getGetDayGoalQueryKey,
  getListRewardRulesQueryKey, getGetRewardsSummaryQueryKey, getListRewardHistoryQueryKey,
  isOfflineQueued, type Settings,
} from "@workspace/api-client-react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

export function HomeworkDailyGoal({ currentTarget }: { currentTarget: number }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: settings, isError, refetch } = useGetSettings({
    query: { queryKey: getGetSettingsQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const update = useUpdateSettings();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const override = settings?.homeworkDailyReadGoal ?? null;
  const value = Number(input);
  const valid = input.trim() !== "" && Number.isSafeInteger(value) && value >= 0 && value <= 200;

  const save = (goal: number | null) => {
    update.mutate({ data: { homeworkDailyReadGoal: goal } }, {
      onSuccess: result => {
        queryClient.setQueryData<Settings>(getGetSettingsQueryKey(), previous =>
          previous ? { ...previous, homeworkDailyReadGoal: goal } : result);
        for (const queryKey of [
          getGetSettingsQueryKey(), getGetDayGoalQueryKey(), getListRewardRulesQueryKey(),
          getGetRewardsSummaryQueryKey(), getListRewardHistoryQueryKey(),
        ]) queryClient.invalidateQueries({ queryKey });
        setOpen(false);
        toast({ title: t("actions.homeworkDaily.saved") });
      },
      onError: error => {
        if (isOfflineQueued(error)) {
          queryClient.setQueryData<Settings>(getGetSettingsQueryKey(), previous =>
            previous ? { ...previous, homeworkDailyReadGoal: goal } : previous);
          setOpen(false);
          toast({ title: t("offline.savedLocally") });
        } else {
          toast({ title: t("actions.homeworkDaily.saveFailed"), variant: "destructive" });
        }
      },
    });
  };

  return (
    <div className="rounded-lg border p-3 space-y-1 text-start" data-testid="homework-daily-goal-setting">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium">{t("actions.homeworkDaily.title")}</p>
          <p className="text-xs text-muted-foreground" data-testid="homework-daily-goal-value">
            {!settings ? t("actions.homeworkDaily.loading") : override === null
              ? t("actions.homeworkDaily.automatic", { count: currentTarget })
              : override === 0 ? t("actions.homeworkDaily.off")
              : t("actions.homeworkDaily.custom", { count: override })}
          </p>
        </div>
        <Button variant="outline" size="sm" className="gap-1.5 shrink-0"
          disabled={!settings || update.isPending}
          data-testid="homework-daily-goal-edit"
          onClick={() => { setInput(String(override ?? currentTarget)); setOpen(true); }}>
          <Pencil className="w-3.5 h-3.5" />{t("actions.homeworkDaily.edit")}
        </Button>
      </div>
      {isError && <Button variant="link" className="p-0 h-auto text-xs" onClick={() => refetch()}>{t("actions.homeworkDaily.retry")}</Button>}
      <Dialog open={open} onOpenChange={value => { if (!update.isPending) setOpen(value); }}>
        <DialogContent dir={i18n.dir()} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("actions.homeworkDaily.title")}</DialogTitle>
            <DialogDescription>{t("actions.homeworkDaily.description")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (valid && !update.isPending) save(value); }}>
            <div className="space-y-2">
              <Label htmlFor="homework-daily-goal-input">{t("actions.homeworkDaily.inputLabel")}</Label>
              <Input id="homework-daily-goal-input" type="number" inputMode="numeric" min={0} max={200} step={1}
                value={input} onChange={event => setInput(event.target.value)} disabled={update.isPending}
                data-testid="homework-daily-goal-input" aria-describedby="homework-daily-goal-hint" />
              <p id="homework-daily-goal-hint" className="text-xs text-muted-foreground">{t("actions.homeworkDaily.hint")}</p>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" disabled={update.isPending} onClick={() => save(null)}
                data-testid="homework-daily-goal-auto">{t("actions.homeworkDaily.useAutomatic")}</Button>
              <Button type="submit" disabled={!valid || update.isPending} data-testid="homework-daily-goal-save">
                {t("actions.homeworkDaily.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
