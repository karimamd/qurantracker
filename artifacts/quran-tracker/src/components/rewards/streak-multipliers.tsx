/**
 * Streak multiplier tiers (settings.goalStreakTiers). One set of tiers
 * applies to every daily goal: when a goal's streak reaches a tier's days,
 * that day's goal-reached reward points are multiplied (the extra points
 * are logged as a separate streak bonus entry).
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetSettings,
  useUpdateSettings,
  getGetSettingsQueryKey,
  getGetGoalStreaksQueryKey,
  getGetDayGoalQueryKey,
  getGetRewardsSummaryQueryKey,
  getListRewardRulesQueryKey,
  getListRewardHistoryQueryKey,
  type GoalStreakTier,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Flame, Plus, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface Row {
  minDays: string;
  multiplier: string;
}

const MAX_TIERS = 10;
const toRows = (tiers: GoalStreakTier[]): Row[] =>
  tiers.map(tier => ({ minDays: String(tier.minDays), multiplier: String(tier.multiplier) }));

function validate(rows: Row[]): { tiers: GoalStreakTier[] } | { error: string } {
  const tiers: GoalStreakTier[] = [];
  for (const r of rows) {
    const minDays = Number(r.minDays);
    const multiplier = Number(r.multiplier);
    if (!Number.isInteger(minDays) || minDays < 2 || minDays > 365) return { error: "days" };
    if (!Number.isFinite(multiplier) || multiplier < 1 || multiplier > 10) return { error: "multiplier" };
    tiers.push({ minDays, multiplier });
  }
  if (new Set(tiers.map(tier => tier.minDays)).size !== tiers.length) return { error: "duplicate" };
  return { tiers: tiers.sort((a, b) => a.minDays - b.minDays) };
}

export function StreakMultipliersSection() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: settings, isLoading } = useGetSettings();
  const updateSettings = useUpdateSettings();
  const [rows, setRows] = useState<Row[] | null>(null);

  const saved = settings?.goalStreakTiers;
  useEffect(() => {
    if (saved) setRows(toRows(saved));
  }, [saved]);

  if (isLoading || !rows) return <Skeleton className="h-40 rounded-xl" />;

  const result = validate(rows);
  const dirty = JSON.stringify(rows) !== JSON.stringify(toRows(saved ?? []));
  const setRow = (i: number, patch: Partial<Row>) =>
    setRows(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  const save = () => {
    if ("error" in result) return;
    updateSettings.mutate(
      { data: { goalStreakTiers: result.tiers } },
      {
        onSuccess: data => {
          queryClient.setQueryData(getGetSettingsQueryKey(), data);
          toast({ description: t("rewards.streaks.saved") });
        },
        onError: () => toast({ variant: "destructive", description: t("rewards.streaks.saveError") }),
        onSettled: () => {
          for (const queryKey of [
            getGetSettingsQueryKey(),
            getGetGoalStreaksQueryKey(),
            getGetDayGoalQueryKey(),
            getGetRewardsSummaryQueryKey(),
            getListRewardRulesQueryKey(),
            getListRewardHistoryQueryKey(),
          ]) queryClient.invalidateQueries({ queryKey });
        },
      },
    );
  };

  return (
    <Card className="border shadow-sm" data-testid="rewards-streak-multipliers">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Flame className="w-4 h-4 text-orange-500" />
          {t("rewards.streaks.title")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{t("rewards.streaks.description")}</p>
      </CardHeader>
      <CardContent className="space-y-3 pt-1">
        {rows.length === 0 && <p className="text-sm text-muted-foreground">{t("rewards.streaks.none")}</p>}
        {rows.map((row, i) => (
          <div key={i} className="flex items-end gap-2" data-testid={`streak-tier-${i}`}>
            <div className="flex-1 space-y-1">
              <Label htmlFor={`streak-days-${i}`} className="text-xs">{t("rewards.streaks.days")}</Label>
              <Input
                id={`streak-days-${i}`}
                type="number"
                inputMode="numeric"
                min={2}
                max={365}
                value={row.minDays}
                onChange={e => setRow(i, { minDays: e.target.value })}
                data-testid={`streak-tier-${i}-days`}
              />
            </div>
            <div className="flex-1 space-y-1">
              <Label htmlFor={`streak-mult-${i}`} className="text-xs">{t("rewards.streaks.multiplier")}</Label>
              <Input
                id={`streak-mult-${i}`}
                type="number"
                inputMode="decimal"
                min={1}
                max={10}
                step={0.1}
                value={row.multiplier}
                onChange={e => setRow(i, { multiplier: e.target.value })}
                data-testid={`streak-tier-${i}-multiplier`}
              />
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("rewards.streaks.remove")}
              onClick={() => setRows(rows.filter((_, idx) => idx !== i))}
              data-testid={`streak-tier-${i}-remove`}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        ))}
        {"error" in result && (
          <p role="alert" className="text-xs text-destructive">{t(`rewards.streaks.error.${result.error}`)}</p>
        )}
        <div className="flex flex-wrap gap-2 justify-between">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={rows.length >= MAX_TIERS}
            onClick={() => {
              const last = rows.length ? Number(rows[rows.length - 1].minDays) || 0 : 0;
              setRows([...rows, { minDays: String(Math.max(2, last + 7)), multiplier: "2" }]);
            }}
            data-testid="streak-tier-add"
          >
            <Plus className="w-4 h-4" />{t("rewards.streaks.add")}
          </Button>
          <Button size="sm" disabled={!dirty || "error" in result || updateSettings.isPending} onClick={save} data-testid="streak-tiers-save">
            {t("rewards.streaks.save")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("rewards.streaks.hint")}</p>
      </CardContent>
    </Card>
  );
}
