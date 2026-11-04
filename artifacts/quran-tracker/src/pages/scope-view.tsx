/**
 * My Scope — a visual map of all 604 pages grouped by juz, coloured by
 * schedule (overdue / due soon / on track) or by status, with an edit mode
 * to remove pages or send them back to the scope builder for a new
 * status / last-recited estimate.
 */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useListPageProgress, useRemoveFromScope } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { JUZ_RANGES, SURAHS } from "@/lib/quran-ref";
import { readerUrl } from "@/lib/reader-url";
import { cn } from "@/lib/utils";
import { Map as MapIcon, Pencil, Plus, Trash2, X, RefreshCw } from "lucide-react";

type ColorMode = "schedule" | "status";

const scheduleColor: Record<string, string> = {
  overdue: "bg-rose-500",
  due_soon: "bg-amber-400",
  on_track: "bg-emerald-500",
  not_started: "bg-stone-400",
  out_of_scope: "bg-muted",
};

const qualityColor: Record<string, string> = {
  excellent: "bg-emerald-500",
  good: "bg-teal-600",
  hard: "bg-amber-500",
  relearn: "bg-rose-500",
};

/** Compress sorted page numbers into "a-b" ranges for the setup URL. */
function toRanges(pages: number[]): string {
  const sorted = [...pages].sort((a, b) => a - b);
  const out: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const p = sorted[i];
    if (p === prev + 1) {
      prev = p;
      continue;
    }
    out.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = p;
    prev = p;
  }
  return out.join(",");
}

export default function ScopeViewPage() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { data: pages, isLoading } = useListPageProgress();
  const removeFromScope = useRemoveFromScope();

  const [mode, setMode] = useState<ColorMode>("schedule");
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const byPage = useMemo(() => new Map((pages ?? []).map(p => [p.pageNumber, p])), [pages]);

  const counts = useMemo(() => {
    const c = { inScope: 0, overdue: 0, due_soon: 0, on_track: 0, not_started: 0 };
    for (const p of pages ?? []) {
      if (!p.inScope) continue;
      c.inScope++;
      if (p.status in c) c[p.status as keyof typeof c]++;
    }
    return c;
  }, [pages]);

  const surahCoverage = useMemo(() => {
    if (!pages) return [];
    return SURAHS.map(s => {
      let inScope = 0;
      const total = s.endPage - s.startPage + 1;
      for (let p = s.startPage; p <= s.endPage; p++) if (byPage.get(p)?.inScope) inScope++;
      return { surah: s, pct: Math.round((inScope / total) * 100) };
    }).filter(x => x.pct > 0);
  }, [pages, byPage]);

  const cellColor = (pageNumber: number) => {
    const p = byPage.get(pageNumber);
    if (!p || !p.inScope) return "bg-muted";
    if (mode === "status") return p.quality ? qualityColor[p.quality] ?? "bg-stone-400" : "bg-stone-400";
    return scheduleColor[p.status] ?? "bg-muted";
  };

  const toggle = (pageNumber: number) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(pageNumber)) next.delete(pageNumber);
      else next.add(pageNumber);
      return next;
    });

  const toggleJuz = (start: number, end: number) => {
    const inScopePages: number[] = [];
    for (let p = start; p <= end; p++) if (byPage.get(p)?.inScope) inScopePages.push(p);
    const target = inScopePages.length > 0 ? inScopePages : Array.from({ length: end - start + 1 }, (_, i) => start + i);
    setSelected(prev => {
      const next = new Set(prev);
      const allSelected = target.every(p => next.has(p));
      for (const p of target) (allSelected ? next.delete(p) : next.add(p));
      return next;
    });
  };

  const stopEditing = () => {
    setEditing(false);
    setSelected(new Set());
  };

  const selectedInScope = [...selected].filter(p => byPage.get(p)?.inScope);

  const handleRemove = () => {
    if (selectedInScope.length === 0) return;
    removeFromScope.mutate(
      { data: { pageNumbers: selectedInScope } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries();
          toast({ title: t("scopeView.removedToast", { count: selectedInScope.length }) });
          stopEditing();
        },
        onError: () => toast({ title: t("errors.failedRecord"), variant: "destructive" }),
      },
    );
  };

  const handleUpdate = () => {
    if (selected.size === 0) return;
    setLocation(`/scope/setup?pages=${toRanges([...selected])}`);
  };

  const legend = mode === "schedule"
    ? [
        { color: scheduleColor.overdue, label: t("dashboard.stats.overdue"), value: counts.overdue },
        { color: scheduleColor.due_soon, label: t("dashboard.stats.dueSoon"), value: counts.due_soon },
        { color: scheduleColor.on_track, label: t("dashboard.stats.onTrack"), value: counts.on_track },
        ...(counts.not_started > 0 ? [{ color: scheduleColor.not_started, label: t("scopeView.notStarted"), value: counts.not_started }] : []),
        { color: "bg-muted border", label: t("scopeView.notInScope"), value: 604 - counts.inScope },
      ]
    : [
        ...(["excellent", "good", "hard", "relearn"] as const).map(q => ({
          color: qualityColor[q],
          label: t(`quality.${q}`),
          value: (pages ?? []).filter(p => p.inScope && p.quality === q).length,
        })),
        { color: "bg-muted border", label: t("scopeView.notInScope"), value: 604 - counts.inScope },
      ];

  return (
    <div className="space-y-4 pb-20" data-testid="scope-view-page" dir={i18n.dir()}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold flex items-center gap-2">
            <MapIcon className="w-6 h-6 text-primary" /> {t("scopeView.title")}
          </h2>
          <p className="text-sm text-muted-foreground mt-1" data-testid="scope-view-count">
            {t("scopeView.subtitle", { count: counts.inScope, pct: Math.round((counts.inScope / 604) * 100) })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {editing ? (
            <Button variant="outline" size="sm" onClick={stopEditing} className="gap-1.5" data-testid="scope-view-done">
              <X className="w-4 h-4" /> {t("scopeView.doneEditing")}
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)} className="gap-1.5" data-testid="scope-view-edit">
              <Pencil className="w-4 h-4" /> {t("scopeView.edit")}
            </Button>
          )}
          <Button size="sm" onClick={() => setLocation("/scope/setup")} className="gap-1.5" data-testid="scope-view-add">
            <Plus className="w-4 h-4" /> {t("scopeView.add")}
          </Button>
        </div>
      </div>

      {/* Colour mode + legend */}
      <div className="rounded-lg border bg-card p-3 space-y-3">
        <div className="inline-flex rounded-md border p-0.5 bg-muted/40" role="tablist">
          {(["schedule", "status"] as ColorMode[]).map(m => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "px-3 py-1 text-xs font-medium rounded-sm transition-colors",
                mode === m ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
              data-testid={`scope-view-mode-${m}`}
            >
              {t(`scopeView.mode.${m}`)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
          {legend.map(l => (
            <span key={l.label} className="inline-flex items-center gap-1.5">
              <span className={cn("w-3 h-3 rounded-sm", l.color)} />
              {l.label} <span className="font-semibold">{l.value}</span>
            </span>
          ))}
        </div>
        {editing && (
          <p className="text-xs text-primary font-medium" data-testid="scope-view-edit-hint">{t("scopeView.editHint")}</p>
        )}
      </div>

      {/* Page map */}
      {isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <div className="rounded-lg border bg-card p-3 space-y-1.5" data-testid="scope-map">
          {JUZ_RANGES.map(j => (
            <div key={j.juz} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => (editing ? toggleJuz(j.startPage, j.endPage) : setLocation(`/juz/${j.juz}`))}
                className="w-10 shrink-0 text-[11px] font-medium text-muted-foreground hover:text-foreground text-start"
                data-testid={`scope-map-juz-${j.juz}`}
              >
                {t("scopeView.juzShort", { juz: j.juz })}
              </button>
              <div className="flex-1 max-w-[540px] grid gap-[2px]" style={{ gridTemplateColumns: "repeat(23, minmax(0, 1fr))" }}>
                {Array.from({ length: j.endPage - j.startPage + 1 }, (_, i) => j.startPage + i).map(p => {
                  const isSel = selected.has(p);
                  const info = byPage.get(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      title={`${t("common.page")} ${p}${info?.surahs ? ` · ${info.surahs}` : ""}`}
                      aria-label={`${t("common.page")} ${p}`}
                      aria-pressed={editing ? isSel : undefined}
                      onClick={() => (editing ? toggle(p) : setLocation(readerUrl(p, false)))}
                      className={cn(
                        "aspect-square rounded-[3px] transition-transform hover:scale-125",
                        cellColor(p),
                        isSel && "ring-2 ring-offset-1 ring-primary scale-110",
                      )}
                      data-testid={`scope-cell-${p}`}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Surah coverage */}
      {surahCoverage.length > 0 && (
        <div className="rounded-lg border bg-card p-3 space-y-2">
          <p className="text-sm font-medium">{t("scopeView.surahsTitle")}</p>
          <div className="flex flex-wrap gap-1.5" data-testid="scope-surahs">
            {surahCoverage.map(({ surah, pct }) => (
              <button
                key={surah.number}
                type="button"
                onClick={() => setLocation(`/surah/${surah.number}`)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs transition-colors hover:bg-muted",
                  pct === 100 ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "bg-background",
                )}
              >
                {i18n.language === "ar" ? surah.arabic : surah.name}
                {pct < 100 && <span className="text-muted-foreground"> · {pct}%</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {counts.inScope === 0 && !isLoading && (
        <div className="rounded-lg border border-dashed p-6 text-center space-y-3">
          <p className="text-sm text-muted-foreground">{t("dashboard.noPagesScope")}</p>
          <Button onClick={() => setLocation("/scope/setup")} data-testid="scope-view-empty-add">{t("onboarding.openCta")}</Button>
        </div>
      )}

      {/* Edit action bar */}
      {editing && selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(3.3rem+env(safe-area-inset-bottom))] md:bottom-4 z-30 px-4 md:ps-60">
          <div className="max-w-3xl mx-auto rounded-xl border bg-background shadow-lg p-3 flex flex-wrap items-center gap-2" data-testid="scope-edit-bar">
            <span className="text-sm font-medium me-auto">{t("scopeView.selected", { count: selected.size })}</span>
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>{t("common.clear")}</Button>
            <Button variant="outline" size="sm" onClick={handleUpdate} className="gap-1.5" data-testid="scope-edit-update">
              <RefreshCw className="w-4 h-4" /> {t("scopeView.updateStatus")}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleRemove}
              disabled={selectedInScope.length === 0 || removeFromScope.isPending}
              className="gap-1.5"
              data-testid="scope-edit-remove"
            >
              <Trash2 className="w-4 h-4" /> {t("scopeView.remove", { count: selectedInScope.length })}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
