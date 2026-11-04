/**
 * Scope builder — the first screen a new user sees, and the "add / update"
 * flow behind My Scope.
 *
 * Step 1 ("pick"): choose surahs, juz, rub's or page ranges.
 * Step 2 ("details"): each chosen item gets its own status and rough
 *   last-recited date; overlapping pages resolve by most-recent or
 *   best-status. A live preview shows the resulting schedule spread.
 *
 * Saved through POST /progress/scope-setup as scope-setup baselines, which
 * never earn rewards (see the server handler).
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useSearch } from "wouter";
import { useAuth } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useSetupScope,
  useGetSettings,
  useListPageProgress,
} from "@workspace/api-client-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { FirstAyahPreview } from "@/components/first-ayah-preview";
import { Rob3FirstAyahPreview } from "@/components/rob3-first-ayah-preview";
import { ScheduleEquation, ScheduleHowItWorks } from "@/components/scope-schedule-explainer";
import { useToast } from "@/hooks/use-toast";
import { SURAHS, JUZ_RANGES, getRob3Range, ROB3S_PER_JUZ } from "@/lib/quran-ref";
import { qualityStyle, type Quality } from "@/lib/quality";
import { resolveIdentity } from "@/lib/ui-settings-cache";
import {
  RECENCIES,
  SETUP_QUALITIES,
  buildEntries,
  countOverlapPages,
  itemId,
  itemPageRange,
  itemPages,
  markScopeSetupSeen,
  previewStatus,
  resolvePages,
  type OverlapRule,
  type Recency,
  type ScopeItem,
  type ScopeItemKind,
  type ScheduleStatus,
} from "@/lib/scope-builder";
import { ArrowLeft, ArrowRight, BookOpen, Check, Info, Layers, Plus, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Step = "pick" | "details";

const DEFAULT_QUALITY: Quality = "good";
const DEFAULT_RECENCY: Recency = "week";

/**
 * Onboarding starts with Al-Fatihah pre-added as a worked example: nearly
 * every Muslim recites it daily in prayer, so Excellent + most recent date
 * is a safe default that demonstrates how the due date is calculated.
 */
const FATIHAH_EXAMPLE: ScopeItem = {
  id: itemId("surah", 1),
  kind: "surah",
  ref: 1,
  quality: "excellent",
  recency: "days",
};

export default function ScopeSetupPage() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const welcome = new URLSearchParams(search).get("welcome") === "1";
  const { userId, isLoaded } = useAuth();
  const queryClient = useQueryClient();
  const setupScope = useSetupScope();
  const { data: settings } = useGetSettings();
  const { data: allPages } = useListPageProgress();

  // "/scope/setup?pages=1-20,31" (from My Scope edit) preselects page ranges
  // and opens straight on the details step.
  const [initialItems] = useState<ScopeItem[]>(() => parsePagesParam(new URLSearchParams(search).get("pages")));
  const [startItems] = useState<ScopeItem[]>(() => (initialItems.length === 0 && welcome ? [FATIHAH_EXAMPLE] : initialItems));
  const [step, setStep] = useState<Step>(initialItems.length > 0 ? "details" : "pick");
  const [items, setItems] = useState<ScopeItem[]>(startItems);
  const [rule, setRule] = useState<OverlapRule>("recent");
  const [surahSearch, setSurahSearch] = useState("");
  const [pageStart, setPageStart] = useState("");
  const [pageEnd, setPageEnd] = useState("");

  // Returning guests (already have a scope) skip onboarding entirely.
  const hasExistingScope = !!allPages?.some(p => p.inScope);
  useEffect(() => {
    if (welcome && hasExistingScope) setLocation("/dashboard", { replace: true });
  }, [welcome, hasExistingScope, setLocation]);

  const selectedIds = useMemo(() => new Set(items.map(i => i.id)), [items]);
  const resolved = useMemo(() => resolvePages(items, rule), [items, rule]);
  const overlapPages = useMemo(() => countOverlapPages(items), [items]);
  const totalPages = resolved.size;

  const alreadyInScope = useMemo(() => {
    if (!allPages) return 0;
    let n = 0;
    for (const p of allPages) if (p.inScope && resolved.has(p.pageNumber)) n++;
    return n;
  }, [allPages, resolved]);

  const preview = useMemo(() => {
    const counts: Record<ScheduleStatus, number> = { overdue: 0, due_soon: 0, on_track: 0 };
    if (!settings) return null;
    const now = new Date();
    for (const v of resolved.values()) counts[previewStatus(v, settings, now)]++;
    return counts;
  }, [resolved, settings]);

  const filteredSurahs = useMemo(() => {
    const q = surahSearch.trim().toLowerCase();
    if (!q) return SURAHS;
    return SURAHS.filter(
      s => s.name.toLowerCase().includes(q) || s.arabic.includes(surahSearch.trim()) || String(s.number) === q,
    );
  }, [surahSearch]);

  const toggleItem = (kind: ScopeItemKind, ref: number) => {
    const id = itemId(kind, ref);
    setItems(prev =>
      prev.some(i => i.id === id)
        ? prev.filter(i => i.id !== id)
        : [...prev, { id, kind, ref, quality: DEFAULT_QUALITY, recency: DEFAULT_RECENCY }],
    );
  };

  const addPageRange = () => {
    const start = parseInt(pageStart, 10);
    const end = pageEnd.trim() === "" ? start : parseInt(pageEnd, 10);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end > 604 || start > end) {
      toast({ title: t("onboarding.invalidRange"), variant: "destructive" });
      return;
    }
    const id = itemId("pages", start, end);
    if (!selectedIds.has(id)) {
      setItems(prev => [...prev, { id, kind: "pages", ref: start, endRef: end, quality: DEFAULT_QUALITY, recency: DEFAULT_RECENCY }]);
    }
    setPageStart("");
    setPageEnd("");
  };

  const updateItem = (id: string, patch: Partial<Pick<ScopeItem, "quality" | "recency">>) =>
    setItems(prev => prev.map(i => (i.id === id ? { ...i, ...patch } : i)));
  const removeItem = (id: string) => setItems(prev => prev.filter(i => i.id !== id));
  const applyAll = (patch: Partial<Pick<ScopeItem, "quality" | "recency">>) =>
    setItems(prev => prev.map(i => ({ ...i, ...patch })));

  const identity = resolveIdentity(userId);
  const leave = () => {
    if (isLoaded) markScopeSetupSeen(identity);
    setLocation(welcome ? "/dashboard" : "/scope");
  };

  const handleSave = () => {
    if (totalPages === 0) {
      toast({ title: t("onboarding.selectAtLeastOne"), variant: "destructive" });
      return;
    }
    setupScope.mutate(
      { data: { entries: buildEntries(resolved) } },
      {
        onSuccess: () => {
          // Scope drives coverage, schedules, telawa and reward eligibility.
          queryClient.invalidateQueries();
          toast({ title: t("scopeSetup.savedToast", { count: totalPages }) });
          leave();
        },
        onError: () => toast({ title: t("errors.failedRecord"), variant: "destructive" }),
      },
    );
  };

  const itemTitle = (item: ScopeItem) => {
    switch (item.kind) {
      case "surah": {
        const s = SURAHS.find(x => x.number === item.ref);
        if (!s) return "";
        return i18n.language === "ar" ? `${t("scopeSetup.surah")} ${s.arabic}` : `${s.number}. ${s.name}`;
      }
      case "juz":
        return `${t("common.juz")} ${item.ref}`;
      case "rub": {
        const r = getRob3Range(item.ref);
        return t("scopeSetup.rubTitle", { rub: r.rob3InJuz + 1, juz: r.juz });
      }
      case "pages":
        return item.endRef && item.endRef !== item.ref
          ? t("scopeSetup.pagesTitle", { start: item.ref, end: item.endRef })
          : t("scopeSetup.pageTitle", { page: item.ref });
    }
  };

  /** Pages of an item whose final status/date comes from another overlapping item. */
  const overriddenCount = (item: ScopeItem) => {
    let n = 0;
    for (const p of itemPages(item)) {
      const r = resolved.get(p);
      if (r && (r.quality !== item.quality || r.recency !== item.recency)) n++;
    }
    return n;
  };

  const itemSubtitle = (item: ScopeItem) => {
    const [s, e] = itemPageRange(item);
    return t("scopeSetup.pageCount", { count: e - s + 1, start: s, end: e });
  };

  const stickyBar = "sticky bottom-[calc(3.3rem+env(safe-area-inset-bottom))] md:bottom-0 z-20 -mx-4 md:mx-0 px-4 py-3 border-t bg-background/95 backdrop-blur md:rounded-b-lg";

  return (
    <div className="max-w-3xl mx-auto space-y-4" data-testid="scope-setup-page" dir={i18n.dir()}>
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-2xl font-semibold flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-primary shrink-0" />
            {welcome ? t("onboarding.title") : t("scopeSetup.editTitle")}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            {step === "pick" ? t("scopeSetup.pickSubtitle") : t("scopeSetup.detailsSubtitle")}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={leave} className="shrink-0" data-testid="scope-setup-skip">
          {welcome ? t("onboarding.skip") : t("common.cancel")}
        </Button>
      </div>

      {/* Steps */}
      <ol className="flex items-center gap-2 text-xs font-medium" aria-label={t("scopeSetup.steps")}>
        {(["pick", "details"] as Step[]).map((s, i) => {
          const active = step === s;
          const done = s === "pick" && step === "details";
          return (
            <li key={s} className="flex items-center gap-2">
              {i > 0 && <span className="w-6 h-px bg-border" />}
              <button
                type="button"
                disabled={s === "details" && items.length === 0}
                onClick={() => setStep(s)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1 border transition-colors disabled:opacity-50",
                  active ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-muted",
                )}
                data-testid={`scope-step-${s}`}
              >
                <span className={cn("w-4 h-4 rounded-full text-[10px] flex items-center justify-center", active ? "bg-primary-foreground/20" : "bg-muted")}>
                  {done ? <Check className="w-3 h-3" /> : i + 1}
                </span>
                {t(`scopeSetup.step.${s}`)}
              </button>
            </li>
          );
        })}
      </ol>

      {welcome && step === "pick" && (
        <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-2">
          <div className="flex gap-2">
            <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <p className="text-muted-foreground">{t("onboarding.scopeMeaning")}</p>
          </div>
          {selectedIds.has(FATIHAH_EXAMPLE.id) && (
            <div className="flex gap-2" data-testid="scope-fatihah-note">
              <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <p className="text-muted-foreground">{t("scopeSetup.example.pickNote")}</p>
            </div>
          )}
        </div>
      )}

      {step === "pick" ? (
        <div className="rounded-lg border bg-card">
          <Tabs defaultValue="surah" dir={i18n.dir()} className="p-3">
            <TabsList className="grid grid-cols-4 w-full">
              <TabsTrigger value="surah" data-testid="scope-tab-surah">{t("scopeSetup.tabs.surah")}</TabsTrigger>
              <TabsTrigger value="juz" data-testid="scope-tab-juz">{t("scopeSetup.tabs.juz")}</TabsTrigger>
              <TabsTrigger value="rub" data-testid="scope-tab-rub">{t("scopeSetup.tabs.rub")}</TabsTrigger>
              <TabsTrigger value="pages" data-testid="scope-tab-pages">{t("scopeSetup.tabs.pages")}</TabsTrigger>
            </TabsList>

            <TabsContent value="surah" className="mt-3 space-y-2">
              <Input
                placeholder={t("onboarding.searchSurah")}
                value={surahSearch}
                onChange={e => setSurahSearch(e.target.value)}
                data-testid="scope-surah-search"
              />
              <ul className="max-h-[min(40dvh,24rem)] overflow-y-auto overscroll-contain divide-y rounded-md border">
                {filteredSurahs.map(s => (
                  <PickRow
                    key={s.number}
                    checked={selectedIds.has(itemId("surah", s.number))}
                    onToggle={() => toggleItem("surah", s.number)}
                    testId={`scope-pick-surah-${s.number}`}
                    lead={<span className="w-7 text-xs text-muted-foreground text-end shrink-0">{s.number}</span>}
                    title={
                      <span className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm">{s.name}</span>
                        <span className="font-serif text-sm text-muted-foreground">{s.arabic}</span>
                      </span>
                    }
                    preview={<FirstAyahPreview pageNumber={s.startPage} className="block text-xs" wordCount={6} />}
                    meta={t("onboarding.pagesRange", { start: s.startPage, end: s.endPage })}
                  />
                ))}
              </ul>
            </TabsContent>

            <TabsContent value="juz" className="mt-3">
              <ul className="max-h-[min(40dvh,24rem)] overflow-y-auto overscroll-contain divide-y rounded-md border">
                {JUZ_RANGES.map(j => (
                  <PickRow
                    key={j.juz}
                    checked={selectedIds.has(itemId("juz", j.juz))}
                    onToggle={() => toggleItem("juz", j.juz)}
                    testId={`scope-pick-juz-${j.juz}`}
                    title={<span className="text-sm font-medium">{t("common.juz")} {j.juz}</span>}
                    preview={<FirstAyahPreview pageNumber={j.startPage} className="block text-xs" wordCount={6} />}
                    meta={t("onboarding.pagesRange", { start: j.startPage, end: j.endPage })}
                  />
                ))}
              </ul>
            </TabsContent>

            <TabsContent value="rub" className="mt-3 max-h-[min(40dvh,24rem)] overflow-y-auto overscroll-contain space-y-3">
              {JUZ_RANGES.map(j => (
                <div key={j.juz}>
                  <div className="text-xs font-semibold text-muted-foreground mb-1 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" /> {t("common.juz")} {j.juz}
                  </div>
                  <ul className="divide-y rounded-md border">
                    {Array.from({ length: ROB3S_PER_JUZ }, (_, i) => (j.juz - 1) * ROB3S_PER_JUZ + i + 1).map(rub => {
                      const r = getRob3Range(rub);
                      return (
                        <PickRow
                          key={rub}
                          checked={selectedIds.has(itemId("rub", rub))}
                          onToggle={() => toggleItem("rub", rub)}
                          testId={`scope-pick-rub-${rub}`}
                          title={<span className="text-sm font-medium">{t("scopeSetup.rubShort", { rub: r.rob3InJuz + 1 })}</span>}
                          preview={<Rob3FirstAyahPreview rob3Number={rub} className="block text-xs" wordCount={6} />}
                          meta={t("onboarding.pagesRange", { start: r.startPage, end: r.endPage })}
                        />
                      );
                    })}
                  </ul>
                </div>
              ))}
            </TabsContent>

            <TabsContent value="pages" className="mt-3 space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[90px]">
                  <label className="text-xs text-muted-foreground">{t("onboarding.fromPage")}</label>
                  <Input type="number" min={1} max={604} value={pageStart} onChange={e => setPageStart(e.target.value)} data-testid="scope-page-start" />
                </div>
                <div className="flex-1 min-w-[90px]">
                  <label className="text-xs text-muted-foreground">{t("onboarding.toPage")}</label>
                  <Input type="number" min={1} max={604} value={pageEnd} onChange={e => setPageEnd(e.target.value)} data-testid="scope-page-end" />
                </div>
                <Button type="button" onClick={addPageRange} className="gap-1.5" data-testid="scope-add-range">
                  <Plus className="w-4 h-4" /> {t("onboarding.addRange")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t("scopeSetup.pagesHint")}</p>
              {items.some(i => i.kind === "pages") && (
                <div className="flex flex-wrap gap-2">
                  {items.filter(i => i.kind === "pages").map(i => (
                    <span key={i.id} className="inline-flex items-center gap-1 rounded-full border bg-muted/40 ps-3 pe-1 py-1 text-xs">
                      {itemTitle(i)}
                      <button type="button" onClick={() => removeItem(i.id)} className="p-0.5 rounded-full hover:bg-muted" aria-label={t("scopeSetup.remove")}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>

          <div className={stickyBar}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground" data-testid="scope-pick-summary">
                {t("scopeSetup.selectionSummary", { count: items.length, pages: totalPages })}
              </span>
              <Button
                type="button"
                onClick={() => setStep("details")}
                disabled={items.length === 0}
                className="gap-1.5"
                data-testid="scope-next"
              >
                {t("scopeSetup.next")} <ArrowRight className="w-4 h-4 rtl:rotate-180" />
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Apply to all */}
          {items.length > 1 && (
            <div className="rounded-lg border border-dashed bg-muted/20 p-3 space-y-2" data-testid="scope-apply-all">
              <p className="text-xs font-semibold">{t("scopeSetup.applyAll")}</p>
              <QualityChips onPick={q => applyAll({ quality: q })} testPrefix="scope-all-quality" />
              <RecencyChips onPick={r => applyAll({ recency: r })} testPrefix="scope-all-recency" />
            </div>
          )}

          <ul className="space-y-3" data-testid="scope-items">
            {items.map((item, index) => (
              <li key={item.id} className="rounded-lg border bg-card p-3 space-y-3" data-testid={`scope-item-${item.id}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-sm">{itemTitle(item)}</p>
                    <p className="text-xs text-muted-foreground">{itemSubtitle(item)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
                    aria-label={t("scopeSetup.remove")}
                    data-testid={`scope-item-remove-${item.id}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{t("scopeSetup.statusLabel")}</p>
                  <QualityChips value={item.quality} onPick={q => updateItem(item.id, { quality: q })} testPrefix={`scope-item-quality-${item.id}`} />
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{t("scopeSetup.recencyLabel")}</p>
                  <RecencyChips value={item.recency} onPick={r => updateItem(item.id, { recency: r })} testPrefix={`scope-item-recency-${item.id}`} />
                </div>
                {welcome && item.id === FATIHAH_EXAMPLE.id && (
                  <p className="flex gap-1.5 text-xs text-muted-foreground" data-testid="scope-fatihah-example">
                    <Sparkles className="w-3.5 h-3.5 text-primary shrink-0 mt-px" />
                    {t("scopeSetup.example.itemNote")}
                  </p>
                )}
                {settings && (
                  <ScheduleEquation
                    quality={item.quality}
                    recency={item.recency}
                    settings={settings}
                    overriddenPages={overriddenCount(item)}
                    testId={`scope-item-schedule-${item.id}`}
                  />
                )}
                {index === 0 && settings && <ScheduleHowItWorks settings={settings} />}
              </li>
            ))}
          </ul>

          <button
            type="button"
            onClick={() => setStep("pick")}
            className="w-full rounded-lg border-2 border-dashed py-3 text-sm font-medium text-primary hover:bg-primary/5 flex items-center justify-center gap-1.5"
            data-testid="scope-add-more"
          >
            <Plus className="w-4 h-4" /> {t("scopeSetup.addMore")}
          </button>

          {overlapPages > 0 && (
            <div className="rounded-lg border bg-amber-50/60 border-amber-200 p-3 space-y-2" data-testid="scope-overlap">
              <p className="text-sm font-medium">{t("scopeSetup.overlapTitle", { count: overlapPages })}</p>
              <p className="text-xs text-muted-foreground">{t("scopeSetup.overlapBody")}</p>
              <div className="grid grid-cols-2 gap-2">
                {(["recent", "best"] as OverlapRule[]).map(r => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRule(r)}
                    className={cn(
                      "rounded-md border-2 px-3 py-2 text-start text-xs transition-colors",
                      rule === r ? "border-primary bg-background" : "border-transparent bg-background/60 hover:border-primary/30",
                    )}
                    aria-pressed={rule === r}
                    data-testid={`scope-overlap-${r}`}
                  >
                    <span className="font-semibold block">{t(`scopeSetup.overlap.${r}`)}</span>
                    <span className="text-muted-foreground">{t(`scopeSetup.overlap.${r}Hint`)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {preview && totalPages > 0 && (
            <div className="rounded-lg border p-3 space-y-2" data-testid="scope-preview">
              <p className="text-sm font-medium">{t("scopeSetup.previewTitle")}</p>
              <div className="flex h-2.5 rounded-full overflow-hidden bg-muted">
                <div className="bg-rose-500" style={{ width: `${(preview.overdue / totalPages) * 100}%` }} />
                <div className="bg-amber-400" style={{ width: `${(preview.due_soon / totalPages) * 100}%` }} />
                <div className="bg-emerald-500" style={{ width: `${(preview.on_track / totalPages) * 100}%` }} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <Legend color="bg-rose-500" label={t("dashboard.stats.overdue")} value={preview.overdue} testId="scope-preview-overdue" />
                <Legend color="bg-amber-400" label={t("dashboard.stats.dueSoon")} value={preview.due_soon} testId="scope-preview-due-soon" />
                <Legend color="bg-emerald-500" label={t("dashboard.stats.onTrack")} value={preview.on_track} testId="scope-preview-on-track" />
              </div>
              {alreadyInScope > 0 && (
                <p className="text-xs text-muted-foreground">{t("scopeSetup.alreadyInScope", { count: alreadyInScope })}</p>
              )}
            </div>
          )}

          <div className={cn(stickyBar, "rounded-lg")}>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => setStep("pick")} className="gap-1.5" data-testid="scope-back">
                <ArrowLeft className="w-4 h-4 rtl:rotate-180" /> {t("scopeSetup.back")}
              </Button>
              <Button
                type="button"
                className="flex-1"
                onClick={handleSave}
                disabled={totalPages === 0 || setupScope.isPending}
                data-testid="scope-save"
              >
                {setupScope.isPending ? t("onboarding.submitting") : t("scopeSetup.save", { count: totalPages })}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function parsePagesParam(raw: string | null): ScopeItem[] {
  if (!raw) return [];
  const out: ScopeItem[] = [];
  for (const part of raw.split(",")) {
    const [a, b] = part.split("-").map(n => parseInt(n, 10));
    const start = a;
    const end = Number.isFinite(b) ? b : a;
    if (!Number.isFinite(start) || start < 1 || end > 604 || start > end) continue;
    out.push({ id: itemId("pages", start, end), kind: "pages", ref: start, endRef: end, quality: DEFAULT_QUALITY, recency: DEFAULT_RECENCY });
  }
  return out;
}

function PickRow({
  checked,
  onToggle,
  testId,
  lead,
  title,
  preview,
  meta,
}: {
  checked: boolean;
  onToggle: () => void;
  testId: string;
  lead?: React.ReactNode;
  title: React.ReactNode;
  preview?: React.ReactNode;
  meta: string;
}) {
  return (
    <li>
      <label
        className={cn("flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors", checked ? "bg-primary/5" : "hover:bg-muted/40")}
        data-testid={testId}
      >
        <Checkbox checked={checked} onCheckedChange={onToggle} />
        {lead}
        <div className="flex-1 min-w-0">
          {title}
          {preview}
        </div>
        <span className="text-[11px] text-muted-foreground shrink-0 ms-2">{meta}</span>
      </label>
    </li>
  );
}

function QualityChips({ value, onPick, testPrefix }: { value?: Quality; onPick: (q: Quality) => void; testPrefix: string }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {SETUP_QUALITIES.map(q => (
        <button
          key={q}
          type="button"
          onClick={() => onPick(q)}
          aria-pressed={value === q}
          className={cn(
            "rounded-md border px-1.5 py-1.5 text-xs font-medium transition-colors",
            value === q ? qualityStyle[q].active : cn("bg-background", qualityStyle[q].hover),
          )}
          data-testid={`${testPrefix}-${q}`}
        >
          {t(`quality.${q}`)}
        </button>
      ))}
    </div>
  );
}

function RecencyChips({ value, onPick, testPrefix }: { value?: Recency; onPick: (r: Recency) => void; testPrefix: string }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
      {RECENCIES.map(r => (
        <button
          key={r}
          type="button"
          onClick={() => onPick(r)}
          aria-pressed={value === r}
          className={cn(
            "rounded-md border px-1.5 py-1.5 text-xs font-medium transition-colors",
            value === r ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:border-primary/40",
          )}
          data-testid={`${testPrefix}-${r}`}
        >
          {t(`scopeSetup.recency.${r}`)}
        </button>
      ))}
    </div>
  );
}

function Legend({ color, label, value, testId }: { color: string; label: string; value: number; testId: string }) {
  return (
    <span className="inline-flex items-center gap-1.5" data-testid={testId}>
      <span className={cn("w-2.5 h-2.5 rounded-sm", color)} />
      {label} <span className="font-semibold">{value}</span>
    </span>
  );
}
