/**
 * Reward rules UI — live metric values plus the user's editable earning
 * rules (per-action points and goal bonuses). Rules are evaluated on the
 * server (api-server lib/rewards.ts); this file only renders and edits them.
 */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListRewardRules,
  getListRewardRulesQueryKey,
  getGetRewardsSummaryQueryKey,
  getListRewardHistoryQueryKey,
  getGetGoalStreaksQueryKey,
  useCreateRewardRule,
  useUpdateRewardRule,
  useDeleteRewardRule,
  type RewardMetricKey,
  type RewardMetricValue,
  type RewardRuleWithProgress,
  type RewardRuleInput,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Activity, Gauge, Lightbulb, Pencil, Plus, Sparkles, Trash2, CheckCircle2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useRewardOrder } from "./use-reward-order";
import { SortableRewardList } from "./sortable-reward-list";
import { REWARD_GROUPS, rewardGroupFor, reorderRewardGroup, type RewardGroup } from "./reward-groups";
import { RewardGroupSection } from "./reward-group-section";

type Kind = "perUnit" | "threshold";
type Comparator = "gte" | "lte";
type Frequency = "daily" | "once";

interface Draft {
  name: string;
  kind: Kind;
  metric: RewardMetricKey;
  comparator: Comparator;
  target: string;
  points: string;
  frequency: Frequency;
}

const EMPTY_DRAFT: Draft = {
  name: "",
  kind: "perUnit",
  metric: "telawaPagesToday",
  comparator: "gte",
  target: "",
  points: "1",
  frequency: "daily",
};

/** Quick-add ideas; opened prefilled in the dialog so values can be tuned. */
const IDEAS: Array<Omit<Draft, "name">> = [
  { kind: "perUnit", metric: "tadabborNotesToday", comparator: "gte", target: "", points: "1", frequency: "daily" },
  { kind: "threshold", metric: "tadabborGoalReached", comparator: "gte", target: "1", points: "5", frequency: "daily" },
  { kind: "perUnit", metric: "tafsirAyahsToday", comparator: "gte", target: "", points: "1", frequency: "daily" },
  { kind: "threshold", metric: "tafsirGoalReached", comparator: "gte", target: "1", points: "5", frequency: "daily" },
  { kind: "perUnit", metric: "telawaPagesToday", comparator: "gte", target: "", points: "1", frequency: "daily" },
  { kind: "threshold", metric: "telawaPagesToday", comparator: "gte", target: "5", points: "5", frequency: "daily" },
  { kind: "perUnit", metric: "recitedPagesToday", comparator: "gte", target: "", points: "2", frequency: "daily" },
  { kind: "perUnit", metric: "recitedGoodPlusToday", comparator: "gte", target: "", points: "2", frequency: "daily" },
  { kind: "threshold", metric: "dayGoalReached", comparator: "gte", target: "1", points: "5", frequency: "daily" },
  { kind: "threshold", metric: "scopeGoalReached", comparator: "gte", target: "1", points: "5", frequency: "daily" },
  { kind: "threshold", metric: "homeworkGoalReached", comparator: "gte", target: "1", points: "5", frequency: "daily" },
  { kind: "threshold", metric: "homeworkHifzGoalReached", comparator: "gte", target: "1", points: "5", frequency: "daily" },
  { kind: "threshold", metric: "homeworkRevisionGoalReached", comparator: "gte", target: "1", points: "5", frequency: "daily" },
  { kind: "threshold", metric: "telawaGoalReached", comparator: "gte", target: "1", points: "5", frequency: "daily" },
  { kind: "threshold", metric: "onTrackPercent", comparator: "gte", target: "80", points: "10", frequency: "daily" },
  { kind: "threshold", metric: "delayedPages", comparator: "lte", target: "5", points: "5", frequency: "daily" },
];

function useMetricMeta(metrics: RewardMetricValue[] | undefined) {
  return useMemo(() => new Map((metrics ?? []).map(m => [m.key, m])), [metrics]);
}

function supportsPerUnit(m: RewardMetricValue | undefined) {
  return !!m && m.scope === "daily" && m.valueType === "count";
}

function useFormatters() {
  const { t } = useTranslation();
  const formatValue = (m: RewardMetricValue | undefined, value: number) => {
    if (!m) return String(value);
    if (m.valueType === "boolean") return value >= 1 ? t("rewards.rules.yes") : t("rewards.rules.no");
    if (m.valueType === "percent") return `${value}%`;
    return String(value);
  };
  const describe = (
    rule: { kind: string; metric: string; comparator: string; target: number; points: number },
    m: RewardMetricValue | undefined,
  ) => {
    const pts = t("rewards.pointsCount", { count: rule.points });
    if (rule.kind === "perUnit") {
      return t("rewards.rules.perUnitSentence", {
        points: `+${pts}`,
        unit: t(`rewards.metricUnit.${rule.metric}`, { defaultValue: rule.metric }),
      });
    }
    const label = t(`rewards.metricKey.${rule.metric}`, { defaultValue: rule.metric });
    if (m?.valueType === "boolean") return label;
    const target = m?.valueType === "percent" ? `${rule.target}%` : String(rule.target);
    return `${label} ${t(`rewards.rules.cmp_${rule.comparator}_symbol`)} ${target}`;
  };
  return { formatValue, describe };
}

// ---------------------------------------------------------------------------

function MetricsPanel({ metrics }: { metrics: RewardMetricValue[] }) {
  const { t } = useTranslation();
  const { formatValue } = useFormatters();
  const groups: Array<{ scope: "daily" | "overall"; icon: typeof Activity }> = [
    { scope: "daily", icon: Activity },
    { scope: "overall", icon: Gauge },
  ];
  return (
    <Card className="border shadow-sm" data-testid="rewards-metrics-section">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("rewards.rules.metricsTitle")}</CardTitle>
        <p className="text-xs text-muted-foreground">{t("rewards.rules.metricsHint")}</p>
      </CardHeader>
      <CardContent className="pt-1 pb-4 space-y-4">
        {groups.map(({ scope, icon: Icon }) => (
          <div key={scope}>
            <div className="flex items-center gap-1.5 mb-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">
              <Icon className="w-3.5 h-3.5" />
              {scope === "daily" ? t("rewards.rules.scopeDaily") : t("rewards.rules.scopeOverall")}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {metrics
                .filter(m => m.scope === scope)
                .map(m => {
                  const positive = m.valueType === "boolean" ? m.value >= 1 : false;
                  return (
                    <div
                      key={m.key}
                      className={cn(
                        "rounded-lg border bg-muted/30 px-2.5 py-2",
                        positive && "border-emerald-500/40 bg-emerald-500/10",
                      )}
                      data-testid={`metric-${m.key}`}
                    >
                      <p className="text-lg font-semibold leading-tight tabular-nums">{formatValue(m, m.value)}</p>
                      <p className="text-[11px] leading-snug text-muted-foreground">{t(`rewards.metricKey.${m.key}`)}</p>
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function RuleProgress({ rule, meta }: { rule: RewardRuleWithProgress; meta: RewardMetricValue | undefined }) {
  const { t } = useTranslation();
  const { formatValue } = useFormatters();
  if (rule.kind !== "threshold") {
    return (
      <p className="text-xs text-muted-foreground">{t("rewards.rules.now", { value: formatValue(meta, rule.currentValue) })}</p>
    );
  }
  let pct: number;
  if (meta?.valueType === "boolean") pct = rule.currentValue >= 1 ? 100 : 0;
  else if (rule.comparator === "lte") pct = rule.met ? 100 : rule.currentValue > 0 ? Math.min(99, (rule.target / rule.currentValue) * 100) : 100;
  else pct = rule.target > 0 ? Math.min(100, (rule.currentValue / rule.target) * 100) : 100;
  return (
    <div className="flex items-center gap-2">
      <Progress value={pct} className={cn("h-1.5 flex-1", rule.met && "[&>div]:bg-emerald-500")} />
      <span className="text-xs tabular-nums text-muted-foreground shrink-0">
        {meta?.valueType === "boolean"
          ? formatValue(meta, rule.currentValue)
          : `${formatValue(meta, rule.currentValue)} / ${formatValue(meta, rule.target)}`}
      </span>
    </div>
  );
}

function RuleRow({
  rule,
  meta,
  onEdit,
  onDelete,
  onToggle,
}: {
  rule: RewardRuleWithProgress;
  meta: RewardMetricValue | undefined;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const { t } = useTranslation();
  const { describe } = useFormatters();
  const sentence = describe(rule, meta);
  return (
    <div className={cn("space-y-3", !rule.enabled && "opacity-60")} data-testid={`rule-row-${rule.id}`}>
      <div className="flex items-start gap-3">
        <div className="shrink-0 text-primary">
          <p className="text-3xl font-bold leading-none tabular-nums" dir="ltr" data-testid={`rule-points-${rule.id}`}>+{rule.points}</p>
          <p className="mt-1 text-[10px] font-semibold">{t("rewards.earnPoints")}</p>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold leading-snug break-words">{rule.name || t(`rewards.metricKey.${rule.metric}`)}</p>
          <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{sentence}</p>
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            <Badge variant="outline" className="text-[10px] font-normal">
              {rule.kind === "threshold" ? t(`rewards.rules.freq_${rule.frequency}`) : t("rewards.rules.kind_perUnit")}
            </Badge>
            {!rule.enabled && <Badge variant="outline" className="text-[10px] font-normal">{t("rewards.rules.paused")}</Badge>}
            {rule.frequency === "once" && rule.achieved && (
              <Badge className="text-[10px] gap-1 bg-emerald-600 hover:bg-emerald-600">
                <CheckCircle2 className="w-3 h-3" />
                {t("rewards.rules.achieved")}
              </Badge>
            )}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2">
          <span
            className={cn("text-sm font-bold tabular-nums", rule.pointsToday > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}
            data-testid={`rule-today-${rule.id}`}
          >
            {t("rewards.rules.earnedToday", { count: rule.pointsToday })}
          </span>
          <span className="text-[10px] text-muted-foreground tabular-nums">{t("rewards.rules.earnedTotal", { count: rule.pointsTotal })}</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <RuleProgress rule={rule} meta={meta} />
        </div>
        <Switch
          checked={rule.enabled}
          onCheckedChange={onToggle}
          aria-label={t("rewards.rules.paused")}
          data-testid={`rule-toggle-${rule.id}`}
        />
        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={onEdit} aria-label={t("common.edit")} data-testid={`rule-edit-${rule.id}`}>
          <Pencil className="w-3.5 h-3.5" />
        </Button>
        <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={onDelete} aria-label={t("common.delete")} data-testid={`rule-delete-${rule.id}`}>
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}

function RuleDialog({
  open,
  onOpenChange,
  editingId,
  draft,
  setDraft,
  metrics,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editingId: number | null;
  draft: Draft;
  setDraft: (d: Draft) => void;
  metrics: RewardMetricValue[];
}) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const createRule = useCreateRewardRule();
  const updateRule = useUpdateRewardRule();
  const meta = useMetricMeta(metrics);
  const { formatValue, describe } = useFormatters();

  const m = meta.get(draft.metric);
  const isBoolean = m?.valueType === "boolean";
  const isPercent = m?.valueType === "percent";
  const pointsNum = parseInt(draft.points, 10);
  const targetNum = parseInt(draft.target, 10);
  const needsTarget = draft.kind === "threshold" && !isBoolean;
  const valid =
    Number.isFinite(pointsNum) && pointsNum >= 1 && pointsNum <= 10000 &&
    (!needsTarget || (Number.isFinite(targetNum) && targetNum >= 0 && targetNum <= (isPercent ? 100 : 100000)));

  const selectableMetrics = metrics.filter(x => draft.kind === "threshold" || supportsPerUnit(x));

  const setKind = (kind: Kind) => {
    const next = { ...draft, kind };
    if (kind === "perUnit" && !supportsPerUnit(meta.get(draft.metric))) next.metric = "telawaPagesToday";
    setDraft(next);
  };

  const save = () => {
    if (!valid) return;
    const body: RewardRuleInput = {
      name: draft.name.trim(),
      kind: draft.kind,
      metric: draft.metric,
      points: pointsNum,
      comparator: draft.comparator,
      target: needsTarget ? targetNum : isBoolean ? 1 : 0,
      frequency: draft.kind === "threshold" ? draft.frequency : "daily",
    };
    const opts = {
      onSuccess: () => onOpenChange(false),
      onError: () => toast({ variant: "destructive" as const, description: t("rewards.rules.saveError") }),
      onSettled: () => {
        queryClient.invalidateQueries({ queryKey: getListRewardRulesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetRewardsSummaryQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListRewardHistoryQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetGoalStreaksQueryKey() });
      },
    };
    if (editingId !== null) updateRule.mutate({ id: editingId, data: body }, opts);
    else createRule.mutate({ data: body }, opts);
  };

  const previewRule = {
    kind: draft.kind,
    metric: draft.metric,
    comparator: draft.comparator,
    target: Number.isFinite(targetNum) ? targetNum : 0,
    points: Number.isFinite(pointsNum) ? pointsNum : 0,
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editingId !== null ? t("rewards.rules.editTitle") : t("rewards.rules.addTitle")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>{t("rewards.rules.typeLabel")}</Label>
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {(["perUnit", "threshold"] as const).map(k => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={draft.kind === k}
                  onClick={() => setKind(k)}
                  className={cn(
                    "rounded-lg border p-2.5 text-start transition-colors",
                    draft.kind === k ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50",
                  )}
                  data-testid={`rule-kind-${k}`}
                >
                  <p className="text-sm font-medium">{t(`rewards.rules.kind_${k}`)}</p>
                  <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                    {k === "perUnit" ? t("rewards.rules.kindPerUnitHint") : t("rewards.rules.kindThresholdHint")}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{t("rewards.rules.metricLabel")}</Label>
            <Select dir={i18n.dir()} value={draft.metric} onValueChange={v => setDraft({ ...draft, metric: v as RewardMetricKey })}>
              <SelectTrigger data-testid="rule-metric-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REWARD_GROUPS.map(group => {
                  const items = selectableMetrics.filter(x => rewardGroupFor(x.key) === group);
                  if (items.length === 0) return null;
                  return (
                    <SelectGroup key={group}>
                      <SelectLabel>{t(`rewards.groups.${group}.title`)}</SelectLabel>
                      {items.map(x => (
                        <SelectItem key={x.key} value={x.key}>
                          {t(`rewards.metricKey.${x.key}`)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  );
                })}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t("rewards.rules.currentValue", { value: formatValue(m, m?.value ?? 0) })}</p>
          </div>

          {needsTarget && (
            <div className="space-y-1.5">
              <Label>{t("rewards.rules.conditionLabel")}</Label>
              <div className="flex gap-2">
                <Select value={draft.comparator} onValueChange={v => setDraft({ ...draft, comparator: v as Comparator })}>
                  <SelectTrigger className="w-36" data-testid="rule-comparator-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="gte">{t("rewards.rules.cmp_gte")} (≥)</SelectItem>
                    <SelectItem value="lte">{t("rewards.rules.cmp_lte")} (≤)</SelectItem>
                  </SelectContent>
                </Select>
                <div className="relative flex-1">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={isPercent ? 100 : 100000}
                    value={draft.target}
                    onChange={e => setDraft({ ...draft, target: e.target.value })}
                    placeholder={t("rewards.rules.targetLabel")}
                    className={cn(isPercent && "pe-7")}
                    data-testid="rule-target-input"
                  />
                  {isPercent && <span className="absolute end-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>}
                </div>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="rule-points">
              {draft.kind === "perUnit" ? t("rewards.rules.pointsPerUnitLabel") : t("rewards.rules.pointsLabel")}
            </Label>
            <Input
              id="rule-points"
              type="number"
              inputMode="numeric"
              min={1}
              max={10000}
              value={draft.points}
              onChange={e => setDraft({ ...draft, points: e.target.value })}
              data-testid="rule-points-input"
            />
          </div>

          {draft.kind === "threshold" && (
            <div className="space-y-1.5">
              <Label>{t("rewards.rules.frequencyLabel")}</Label>
              <div className="grid grid-cols-2 gap-2" role="radiogroup">
                {(["daily", "once"] as const).map(f => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={draft.frequency === f}
                    onClick={() => setDraft({ ...draft, frequency: f })}
                    className={cn(
                      "rounded-lg border p-2 text-start transition-colors",
                      draft.frequency === f ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50",
                    )}
                    data-testid={`rule-frequency-${f}`}
                  >
                    <p className="text-sm font-medium">{t(`rewards.rules.freq_${f}`)}</p>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {f === "daily" ? t("rewards.rules.freqDailyHint") : t("rewards.rules.freqOnceHint")}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="rule-name">{t("rewards.rules.nameLabel")}</Label>
            <Input
              id="rule-name"
              value={draft.name}
              maxLength={120}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
              placeholder={t("rewards.rules.namePlaceholder")}
              data-testid="rule-name-input"
            />
          </div>

          <div className="rounded-lg bg-muted/50 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{t("rewards.rules.preview")}</p>
            <p className="text-sm font-medium" data-testid="rule-preview">
              {describe(previewRule, m)}
              {draft.kind === "threshold" && (
                <span className="text-muted-foreground font-normal">
                  {" "}{t("rewards.rules.arrow")} +{t("rewards.pointsCount", { count: previewRule.points })} · {t(`rewards.rules.freq_${draft.frequency}`)}
                </span>
              )}
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={save} disabled={!valid || createRule.isPending || updateRule.isPending} data-testid="rule-save">
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RewardRulesSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data, isLoading } = useListRewardRules({
    query: { queryKey: getListRewardRulesQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const order = useRewardOrder(data?.rules ?? [], "rewardRuleOrder");
  const updateRule = useUpdateRewardRule();
  const deleteRule = useDeleteRewardRule();
  const meta = useMetricMeta(data?.metrics);
  const { describe } = useFormatters();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: getListRewardHistoryQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListRewardRulesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetRewardsSummaryQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetGoalStreaksQueryKey() });
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
      </div>
    );
  }
  if (!data) return null;

  const openCreate = (preset?: Omit<Draft, "name">) => {
    setEditingId(null);
    setDraft(preset ? { ...preset, name: "" } : EMPTY_DRAFT);
    setDialogOpen(true);
  };
  const openEdit = (r: RewardRuleWithProgress) => {
    setEditingId(r.id);
    setDraft({
      name: r.name ?? "",
      kind: r.kind,
      metric: r.metric,
      comparator: r.comparator,
      target: String(r.target),
      points: String(r.points),
      frequency: r.frequency,
    });
    setDialogOpen(true);
  };

  const ideas = IDEAS.filter(
    idea =>
      !data.rules.some(
        r =>
          r.kind === idea.kind &&
          r.metric === idea.metric &&
          (idea.kind === "perUnit" || (r.comparator === idea.comparator && String(r.target) === idea.target)),
      ),
  );
  const groups = REWARD_GROUPS.map(key => ({
    key,
    rules: order.items.filter(rule => rewardGroupFor(rule.metric) === key),
    ideas: ideas.filter(idea => rewardGroupFor(idea.metric) === key),
  })).filter(group => group.rules.length > 0 || group.ideas.length > 0);

  const openCreateInGroup = (group: RewardGroup) => {
    const metric = data.metrics.find(m => rewardGroupFor(m.key) === group && supportsPerUnit(m))
      ?? data.metrics.find(m => rewardGroupFor(m.key) === group);
    if (!metric) {
      openCreate();
      return;
    }
    openCreate({
      ...EMPTY_DRAFT,
      kind: supportsPerUnit(metric) ? "perUnit" : "threshold",
      metric: metric.key,
      target: metric.valueType === "boolean" ? "1" : supportsPerUnit(metric) ? "" : String(metric.value),
    });
  };

  return (
    <>
      <Card className="border shadow-sm" data-testid="rewards-rules-section">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              {t("rewards.rules.title")}
            </CardTitle>
            <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => openCreate()} data-testid="rewards-add-rule">
              <Plus className="w-3.5 h-3.5" />
              {t("rewards.rules.add")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("rewards.rules.hint")}</p>
        </CardHeader>
        <CardContent className="pt-0 pb-3 space-y-4">
          <nav className="flex flex-wrap gap-2" aria-label={t("rewards.groups.navigation")}>
            {groups.map(group => (
              <a key={group.key} href={`#reward-group-${group.key}`}
                className="rounded-full border bg-background px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary/10 transition-colors"
                data-testid={`reward-group-jump-${group.key}`}>
                {t(`rewards.groups.${group.key}.title`)}
              </a>
            ))}
          </nav>
          {data.rules.length === 0 && (
            <p className="text-sm text-muted-foreground py-3 text-center">{t("rewards.rules.empty")}</p>
          )}
          <div className="space-y-5" data-testid="rewards-rule-list">
          {groups.map(group => (
            <RewardGroupSection key={group.key} group={group.key} count={group.rules.length}
              onAdd={() => openCreateInGroup(group.key)}>
            {group.rules.length > 0 && <SortableRewardList
              items={group.rules}
              label={rule => rule.name || t(`rewards.metricKey.${rule.metric}`)}
              disabled={order.disabled} saving={order.saving}
              onReorder={ids => order.save(reorderRewardGroup(order.items, group.key, ids))}
              testId={`rewards-rule-list-${group.key}`}
            >
              {rule => (
                <RuleRow
                  rule={rule}
                  meta={meta.get(rule.metric)}
                  onEdit={() => openEdit(rule)}
                  onDelete={() => setDeleteId(rule.id)}
                  onToggle={enabled => updateRule.mutate({ id: rule.id, data: { enabled } }, { onSettled: invalidate })}
                />
              )}
            </SortableRewardList>}

          {group.ideas.length > 0 && (
            <div className="mt-3 pt-3 border-t">
              <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5 mb-2">
                <Lightbulb className="w-3.5 h-3.5" />
                {t("rewards.rules.ideasTitle")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {group.ideas.map(idea => {
                  const m = meta.get(idea.metric);
                  const rule = { ...idea, target: parseInt(idea.target, 10) || 0, points: parseInt(idea.points, 10) };
                  const label =
                    idea.kind === "perUnit"
                      ? describe(rule, m)
                      : `${describe(rule, m)} ${t("rewards.rules.arrow")} +${t("rewards.pointsCount", { count: rule.points })}`;
                  return (
                    <button
                      key={`${idea.kind}-${idea.metric}-${idea.target}`}
                      type="button"
                      onClick={() => openCreate(idea)}
                      className="inline-flex max-w-full items-start gap-1 rounded-lg border border-dashed px-2.5 py-2 text-start text-xs hover:bg-muted/60 hover:border-solid transition-colors"
                      data-testid={`rule-idea-${idea.kind}-${idea.metric}`}
                    >
                      <Plus className="w-3 h-3 shrink-0 mt-0.5" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
            </RewardGroupSection>
          ))}
          </div>
          {order.loadError && <Button variant="ghost" size="sm" onClick={() => order.retry()}>{t("rewards.orderLoadFailed")}</Button>}
        </CardContent>
      </Card>

      <MetricsPanel metrics={data.metrics} />

      <RuleDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingId={editingId}
        draft={draft}
        setDraft={setDraft}
        metrics={data.metrics}
      />

      <AlertDialog open={deleteId !== null} onOpenChange={open => { if (!open) setDeleteId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("rewards.rules.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("rewards.rules.deleteDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              data-testid="rule-delete-confirm"
              onClick={() => {
                if (deleteId !== null) deleteRule.mutate({ id: deleteId }, { onSettled: invalidate });
                setDeleteId(null);
              }}
            >
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Label for a ledger metric key in the points breakdown. */
export function useBreakdownLabel() {
  const { t } = useTranslation();
  const { data } = useListRewardRules();
  const meta = useMetricMeta(data?.metrics);
  const { describe } = useFormatters();
  return (metric: string, label?: string) => {
    const match = /^rule:(\d+)$/.exec(metric);
    if (match) {
      const rule = data?.rules.find(r => r.id === Number(match[1]));
      if (rule) return rule.name || describe(rule, meta.get(rule.metric));
      return label || t("rewards.rules.removedRule");
    }
    if (metric.startsWith("rule:")) return label || t("rewards.rules.removedRule");
    const streakGoal = /^streakBonus:(\w+)$/.exec(metric)?.[1];
    if (streakGoal) return t("rewards.streaks.bonusLabel", { goal: t(`rewards.streaks.goal.${streakGoal}`) });
    return t(`rewards.metric.${metric}`, { defaultValue: metric });
  };
}
