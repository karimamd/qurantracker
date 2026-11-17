import { useEffect, useState } from "react";
import {
  useGetTelawaToday, useGetTelawaScopeToday, useUpdateActiveKhatmah, useUpdateActiveScopeCycle,
  getGetTelawaTodayQueryKey, getGetTelawaScopeTodayQueryKey, getGetDayGoalQueryKey, getGetGoalStreaksQueryKey,
  getGetRewardsSummaryQueryKey, getListRewardRulesQueryKey, getListRewardHistoryQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast } from "@/hooks/use-toast";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/** Edit the actual active-track targets, not just their shared fallback. */
export function ReadingGoalSettings() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const client = useQueryClient();
  const khatmah = useGetTelawaToday({
    query: { queryKey: getGetTelawaTodayQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const scope = useGetTelawaScopeToday({
    query: { queryKey: getGetTelawaScopeTodayQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const updateKhatmah = useUpdateActiveKhatmah();
  const updateScope = useUpdateActiveScopeCycle();
  const [khatmahInput, setKhatmahInput] = useState("");
  const [scopeInput, setScopeInput] = useState("");
  useEffect(() => {
    if (khatmah.data) setKhatmahInput(khatmah.data.khatmah.pagesPerDay == null ? "" : String(khatmah.data.khatmah.pagesPerDay));
  }, [khatmah.data]);
  useEffect(() => {
    if (scope.data) setScopeInput(scope.data.pagesPerDayOverride == null ? "" : String(scope.data.pagesPerDayOverride));
  }, [scope.data]);

  const save = (track: "telawa" | "scope") => {
    const input = track === "telawa" ? khatmahInput : scopeInput;
    const value = input.trim() === "" ? null : Number(input);
    if (value !== null && (!Number.isSafeInteger(value) || value < 1 || value > 604)) {
      toast({ title: t("settings.readingGoals.invalid"), variant: "destructive" });
      return;
    }
    const mutation = track === "telawa" ? updateKhatmah : updateScope;
    mutation.mutate({ data: { pagesPerDay: value } }, {
      onSuccess: () => {
        for (const queryKey of [
          getGetTelawaTodayQueryKey(), getGetTelawaScopeTodayQueryKey(), getGetDayGoalQueryKey(), getGetGoalStreaksQueryKey(),
          getGetRewardsSummaryQueryKey(), getListRewardRulesQueryKey(), getListRewardHistoryQueryKey(),
        ]) client.invalidateQueries({ queryKey });
        toast({ title: t("settings.readingGoals.saved") });
      },
      onError: () => toast({ title: t("settings.saveFailed"), variant: "destructive" }),
    });
  };

  return (
    <>
      {(["telawa", "scope"] as const).map(track => {
        const query = track === "telawa" ? khatmah : scope;
        const pending = track === "telawa" ? updateKhatmah.isPending : updateScope.isPending;
        return (
          <div id={`goal-${track}`} key={track} className="scroll-mt-6 space-y-2 rounded-lg border-s-4 border-primary bg-muted/30 p-3" data-testid={`setting-${track}-active-goal`}>
            <label htmlFor={`goal-${track}-input`} className="font-medium text-sm">{t(`settings.readingGoals.${track}`)}</label>
            <p className="text-xs text-muted-foreground">{t("settings.readingGoals.description")}</p>
            {query.isError ? (
              <Button variant="outline" onClick={() => query.refetch()}>{t("actions.tafsir.retry")}</Button>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Input id={`goal-${track}-input`} type="number" min={1} max={604} step={1}
                  className="w-48" placeholder={t("settings.readingGoals.default")}
                  disabled={!query.data || pending}
                  value={track === "telawa" ? khatmahInput : scopeInput}
                  onChange={e => track === "telawa" ? setKhatmahInput(e.target.value) : setScopeInput(e.target.value)} />
                <Button variant="outline" disabled={!query.data || pending} onClick={() => save(track)}>
                  {t("settings.readingGoals.save")}
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
