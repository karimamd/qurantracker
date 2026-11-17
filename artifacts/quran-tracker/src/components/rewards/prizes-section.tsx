import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetRewardsSummary, getGetRewardsSummaryQueryKey, useListRewardPrizes, getListRewardPrizesQueryKey,
  useCreateRewardPrize, useUpdateRewardPrize, useDeleteRewardPrize, useRedeemRewardPrize,
  getListRewardRedemptionsQueryKey, getListRewardHistoryQueryKey,
  useListRewardPrizeBuckets, getListRewardPrizeBucketsQueryKey, type RewardPrize,
} from "@workspace/api-client-react";
import { Folder, FolderCog, Gift, Inbox, Pencil, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useRewardOrder } from "./use-reward-order";
import { SortableRewardList } from "./sortable-reward-list";
import { PrizeBucketManager } from "./prize-bucket-manager";
import { effectiveBucket, reorderPrizeBucket, type BucketKey } from "./prize-buckets";

type Filter = "all" | "none" | number;
const UNGROUPED = "none";

export function PrizesSection() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: summary } = useGetRewardsSummary({
    query: { queryKey: getGetRewardsSummaryQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const { data: prizes, isLoading, isError, refetch } = useListRewardPrizes({
    query: { queryKey: getListRewardPrizesQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const bucketsQuery = useListRewardPrizeBuckets({
    query: { queryKey: getListRewardPrizeBucketsQueryKey(), staleTime: 0, refetchOnMount: "always" },
  });
  const buckets = useMemo(() => bucketsQuery.data ?? [], [bucketsQuery.data]);
  const order = useRewardOrder(prizes ?? [], "rewardPrizeOrder");
  const createPrize = useCreateRewardPrize();
  const updatePrize = useUpdateRewardPrize();
  const deletePrize = useDeleteRewardPrize();
  const redeemPrize = useRedeemRewardPrize();

  const [filter, setFilter] = useState<Filter>("all");
  const [manageOpen, setManageOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [cost, setCost] = useState("");
  const [bucketValue, setBucketValue] = useState<string>(UNGROUPED);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [redeemTarget, setRedeemTarget] = useState<{ id: number; name: string; cost: number } | null>(null);

  const balance = summary?.balance ?? 0;
  // Do not overwrite a saved bucket with "Ungrouped" while metadata is
  // unavailable (for example, after reopening the app without a connection).
  const bucketsReady = bucketsQuery.isSuccess;
  const known = useMemo(() => new Set(buckets.map(b => b.id)), [buckets]);
  const grouped = useMemo(() => {
    const map = new Map<BucketKey, RewardPrize[]>();
    for (const p of order.items) {
      const key = effectiveBucket(p.bucketId, known);
      map.set(key, [...(map.get(key) ?? []), p]);
    }
    return map;
  }, [order.items, known]);
  const counts = useMemo(() => {
    const m = new Map<number, number>();
    for (const [k, v] of grouped) if (k !== null) m.set(k, v.length);
    return m;
  }, [grouped]);
  const activeFilter: Filter = typeof filter === "number" && !known.has(filter) ? "all" : filter;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: getListRewardPrizesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetRewardsSummaryQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListRewardRedemptionsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListRewardHistoryQueryKey() });
  };

  const openCreate = (preset?: BucketKey) => {
    setEditingId(null);
    setName("");
    setCost("");
    const fallback = typeof activeFilter === "number" ? activeFilter : null;
    const b = preset !== undefined ? preset : fallback;
    setBucketValue(b === null ? UNGROUPED : String(b));
    setDialogOpen(true);
  };
  const openEdit = (p: RewardPrize) => {
    if (!bucketsReady) return;
    setEditingId(p.id);
    setName(p.name);
    setCost(String(p.cost));
    const b = effectiveBucket(p.bucketId, known);
    setBucketValue(b === null ? UNGROUPED : String(b));
    setDialogOpen(true);
  };

  const submit = () => {
    const costNum = Number(cost);
    if (!bucketsReady || !name.trim() || !Number.isSafeInteger(costNum) || costNum < 1 || costNum > 100000) return;
    const bucketId = bucketValue === UNGROUPED ? null : Number(bucketValue);
    const onSettled = () => invalidate();
    const onError = () => toast({ variant: "destructive", description: t("rewards.prizeBuckets.prizeChangeFailed") });
    if (editingId !== null) {
      updatePrize.mutate(
        { id: editingId, data: { name: name.trim(), cost: costNum, bucketId } },
        { onSuccess: () => setDialogOpen(false), onError, onSettled },
      );
    } else {
      createPrize.mutate(
        { data: { name: name.trim(), cost: costNum, bucketId } },
        { onSuccess: () => setDialogOpen(false), onError, onSettled },
      );
    }
  };

  const sections: { key: BucketKey; title: string }[] = [
    ...buckets.map(b => ({ key: b.id as BucketKey, title: b.name })),
    { key: null, title: t("rewards.prizeBuckets.ungrouped") },
  ].filter(s => {
    if (activeFilter === "all") return (grouped.get(s.key)?.length ?? 0) > 0;
    return activeFilter === "none" ? s.key === null : s.key === activeFilter;
  });

  const chip = (value: Filter, label: string, count: number, testId: string) => {
    const active = activeFilter === value;
    return (
      <button
        key={testId} type="button" onClick={() => setFilter(value)} aria-pressed={active}
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-[transform,background-color,color] active:scale-95",
          active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent",
        )}
        data-testid={testId}
      >
        <span className="max-w-[10rem] truncate">{label}</span>
        <span className={cn("tabular-nums rounded-full px-1.5 text-[10px]", active ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground")}>{count}</span>
      </button>
    );
  };

  const renderPrize = (p: RewardPrize) => {
    const affordable = balance >= p.cost;
    return (
      <div className="space-y-3" data-testid={`prize-row-${p.id}`}>
        <div className="flex items-start gap-3">
          <div className="shrink-0 text-amber-700 dark:text-amber-400">
            <p className="text-3xl font-bold leading-none tabular-nums" dir="ltr" data-testid={`prize-cost-${p.id}`}>−{p.cost}</p>
            <p className="mt-1 text-[10px] font-semibold">{t("rewards.spendPoints")}</p>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold leading-snug break-words">{p.name}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("rewards.prizeCostHint", { count: p.cost })}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1 border-t pt-2">
          <Button size="sm" className="h-7 text-xs" disabled={!affordable || redeemPrize.isPending}
            onClick={() => setRedeemTarget({ id: p.id, name: p.name, cost: p.cost })} data-testid={`prize-redeem-${p.id}`}>
            {t("rewards.redeem")}
          </Button>
          <Button size="icon" variant="ghost" className="h-7 w-7" disabled={!bucketsReady} onClick={() => openEdit(p)} aria-label={t("common.edit")} data-testid={`prize-edit-${p.id}`}>
            <Pencil className="w-3.5 h-3.5" />
          </Button>
          <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => setDeleteId(p.id)} aria-label={t("common.delete")} data-testid={`prize-delete-${p.id}`}>
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>
    );
  };

  const total = prizes?.length ?? 0;
  const ungroupedCount = grouped.get(null)?.length ?? 0;

  return (
    <Card className="border shadow-sm" data-testid="rewards-prizes-section">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="min-w-0 text-base flex items-center gap-2">
            <Gift className="w-4 h-4 shrink-0 text-primary" />
            {t("rewards.prizesTitle")}
          </CardTitle>
          <div className="flex max-w-full flex-wrap items-center gap-1">
            <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => setManageOpen(true)}
              disabled={!bucketsReady} data-testid="rewards-manage-buckets">
              <FolderCog className="w-3.5 h-3.5" />{t("rewards.prizeBuckets.manage")}
            </Button>
            <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => openCreate()} data-testid="rewards-add-prize">
              <Plus className="w-3.5 h-3.5" />{t("rewards.addPrize")}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-1 pb-3 space-y-3">
        {bucketsQuery.isError && (
          <Button variant="ghost" size="sm" onClick={() => bucketsQuery.refetch()} data-testid="buckets-retry">
            {t("rewards.prizeBuckets.loadFailed")}
          </Button>
        )}
        {buckets.length > 0 && total > 0 && (
          <nav aria-label={t("rewards.prizeBuckets.filterLabel")}
            className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" data-testid="bucket-filter">
            {chip("all", t("rewards.prizeBuckets.all"), total, "bucket-filter-all")}
            {buckets.map(b => chip(b.id, b.name, counts.get(b.id) ?? 0, `bucket-filter-${b.id}`))}
            {ungroupedCount > 0 && chip("none", t("rewards.prizeBuckets.ungrouped"), ungroupedCount, "bucket-filter-none")}
          </nav>
        )}
        {isLoading ? (
          <Skeleton className="h-16 rounded-lg" />
        ) : isError ? (
          <Button variant="outline" onClick={() => refetch()}>{t("rewards.prizeBuckets.prizesLoadFailed")}</Button>
        ) : total === 0 ? (
          <p className="text-sm text-muted-foreground py-3 text-center">{t("rewards.noPrizes")}</p>
        ) : (
          <div className="space-y-5">
            {sections.map(s => {
              const items = grouped.get(s.key) ?? [];
              const reachable = items.filter(p => p.cost <= balance).length;
              const showHeader = buckets.length > 0;
              return (
                <section key={s.key ?? "none"} className="animate-in fade-in slide-in-from-bottom-1 duration-300"
                  aria-label={s.title} data-testid={`prize-bucket-section-${s.key ?? "none"}`}>
                  {showHeader && (
                    <div className="mb-2 flex items-center gap-2">
                      {s.key === null
                        ? <Inbox className="h-4 w-4 text-muted-foreground" />
                        : <Folder className="h-4 w-4 text-primary" />}
                      <h3 className="min-w-0 truncate text-sm font-semibold">{s.title}</h3>
                      <span className="text-xs text-muted-foreground tabular-nums">{t("rewards.prizeBuckets.count", { count: items.length })}</span>
                      {reachable > 0 && (
                        <span className="ms-auto shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                          {t("rewards.prizeBuckets.affordable", { count: reachable })}
                        </span>
                      )}
                    </div>
                  )}
                  {items.length === 0 ? (
                    <div className="rounded-xl border border-dashed bg-muted/30 px-4 py-5 text-center">
                      <p className="text-sm text-muted-foreground">{t("rewards.prizeBuckets.emptyBucket")}</p>
                      <Button size="sm" variant="outline" className="mt-2 h-7 gap-1 text-xs" onClick={() => openCreate(s.key)}>
                        <Plus className="h-3.5 w-3.5" />{t("rewards.prizeBuckets.addHere")}
                      </Button>
                    </div>
                  ) : (
                    <SortableRewardList
                      items={items} label={prize => prize.name}
                      disabled={order.disabled || !bucketsReady} saving={order.saving}
                      onReorder={ids => order.save(reorderPrizeBucket(order.items, s.key, known, ids))}
                      testId={s.key === null ? "rewards-prize-list" : `rewards-prize-list-${s.key}`}
                    >
                      {renderPrize}
                    </SortableRewardList>
                  )}
                </section>
              );
            })}
          </div>
        )}
        {order.loadError && <Button variant="ghost" size="sm" onClick={() => order.retry()}>{t("rewards.orderLoadFailed")}</Button>}
      </CardContent>

      <PrizeBucketManager open={manageOpen} onOpenChange={setManageOpen} buckets={buckets} counts={counts} />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-sm max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId !== null ? t("rewards.editPrize") : t("rewards.addPrize")}</DialogTitle>
            <DialogDescription>{t("rewards.prizeBuckets.prizeFormHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="prize-name">{t("rewards.prizeName")}</Label>
              <Input id="prize-name" value={name} onChange={e => setName(e.target.value)} maxLength={200} data-testid="prize-name-input" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prize-cost">{t("rewards.prizeCost")}</Label>
              <Input id="prize-cost" type="number" inputMode="numeric" min={1} max={100000} step={1} value={cost}
                onChange={e => setCost(e.target.value)} data-testid="prize-cost-input" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prize-bucket">{t("rewards.prizeBuckets.bucketLabel")}</Label>
              <select
                id="prize-bucket" value={bucketValue} onChange={e => setBucketValue(e.target.value)} disabled={!bucketsReady}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                data-testid="prize-bucket-select"
              >
                <option value={UNGROUPED}>{t("rewards.prizeBuckets.ungrouped")}</option>
                {buckets.map(b => <option key={b.id} value={String(b.id)}>{b.name}</option>)}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={submit}
              disabled={!bucketsReady || !name.trim() || !Number.isSafeInteger(Number(cost)) || Number(cost) < 1 || Number(cost) > 100000 || createPrize.isPending || updatePrize.isPending}
              data-testid="prize-save">
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteId !== null} onOpenChange={open => { if (!open) setDeleteId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("rewards.deletePrizeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("rewards.deletePrizeDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (deleteId !== null) deletePrize.mutate({ id: deleteId }, {
                onError: () => toast({ variant: "destructive", description: t("rewards.prizeBuckets.prizeChangeFailed") }),
                onSettled: invalidate,
              });
              setDeleteId(null);
            }}>
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={redeemTarget !== null} onOpenChange={open => { if (!open) setRedeemTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("rewards.redeemConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {redeemTarget ? t("rewards.redeemConfirmDescription", { name: redeemTarget.name, cost: redeemTarget.cost }) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction data-testid="redeem-confirm" onClick={() => {
              if (redeemTarget) {
                redeemPrize.mutate({ id: redeemTarget.id }, {
                  onSuccess: () => toast({ description: t("rewards.redeemSuccess", { name: redeemTarget.name }) }),
                  onError: () => toast({ variant: "destructive", description: t("rewards.redeemInsufficient") }),
                  onSettled: invalidate,
                });
              }
              setRedeemTarget(null);
            }}>
              {t("rewards.redeem")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
