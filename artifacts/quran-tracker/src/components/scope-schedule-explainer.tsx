/**
 * Explains, while the user is still building their scope, what each item's
 * status + "last recited" estimate turns into: a due date and a schedule
 * status (overdue / due soon / on track). Mirrors the server's rules via
 * previewSchedule so what they agree to here is what the dashboard shows.
 */
import { useTranslation } from "react-i18next";
import { CalendarClock, Info } from "lucide-react";
import type { Quality } from "@/lib/quality";
import {
  DUE_SOON_DAYS,
  SETUP_QUALITIES,
  intervalDays,
  previewSchedule,
  type IntervalSettings,
  type Recency,
  type ScheduleStatus,
} from "@/lib/scope-builder";
import { cn } from "@/lib/utils";

const statusTone: Record<ScheduleStatus, { pill: string; dot: string; box: string }> = {
  overdue: { pill: "bg-rose-100 text-rose-800 border-rose-200", dot: "bg-rose-500", box: "border-rose-200 bg-rose-50/50" },
  due_soon: { pill: "bg-amber-100 text-amber-800 border-amber-200", dot: "bg-amber-400", box: "border-amber-200 bg-amber-50/50" },
  on_track: { pill: "bg-emerald-100 text-emerald-800 border-emerald-200", dot: "bg-emerald-500", box: "border-emerald-200 bg-emerald-50/50" },
};

function useShortDate() {
  const { i18n } = useTranslation();
  return (d: Date) => d.toLocaleDateString(i18n.language, { day: "numeric", month: "short" });
}

/** Per-item "last recited + interval = due date → status" line. */
export function ScheduleEquation({
  quality,
  recency,
  settings,
  overriddenPages,
  testId,
}: {
  quality: Quality;
  recency: Recency;
  settings: IntervalSettings;
  /** Pages of this item that follow another item because of the overlap rule. */
  overriddenPages: number;
  testId: string;
}) {
  const { t } = useTranslation();
  const fmt = useShortDate();
  const s = previewSchedule({ quality, recency }, settings);
  const tone = statusTone[s.status];

  const statusDetail =
    s.status === "overdue"
      ? t("scopeSetup.schedule.overdueBy", { count: Math.max(1, -s.daysUntilDue) })
      : s.status === "due_soon"
        ? s.daysUntilDue <= 0
          ? t("scopeSetup.schedule.dueToday")
          : t("scopeSetup.schedule.dueIn", { count: s.daysUntilDue })
        : t("scopeSetup.schedule.dueIn", { count: s.daysUntilDue });

  return (
    <div className={cn("rounded-md border p-2.5 space-y-2", tone.box)} data-testid={testId}>
      <div className="flex flex-wrap items-stretch gap-1.5 text-xs">
        <Term label={t("scopeSetup.schedule.lastRecited")} value={`≈ ${fmt(s.recitedAt)}`} />
        <Op>+</Op>
        <Term
          label={t("scopeSetup.schedule.interval", { quality: t(`quality.${quality}`) })}
          value={t("scopeSetup.schedule.days", { count: s.intervalDays })}
        />
        <Op>=</Op>
        <Term label={t("scopeSetup.schedule.dueDate")} value={fmt(s.dueDate)} strong />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold", tone.pill)} data-testid={`${testId}-status`}>
          <span className={cn("w-2 h-2 rounded-full", tone.dot)} />
          {t(`scopeSetup.schedule.status.${s.status}`)}
        </span>
        <span className="text-xs text-muted-foreground">{statusDetail}</span>
      </div>
      {overriddenPages > 0 && (
        <p className="text-[11px] text-muted-foreground">{t("scopeSetup.schedule.overridden", { count: overriddenPages })}</p>
      )}
    </div>
  );
}

function Term({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <span className="flex flex-col rounded bg-background/80 border px-2 py-1 min-w-0">
      <span className="text-[10px] text-muted-foreground leading-tight">{label}</span>
      <span className={cn("leading-tight", strong ? "font-bold" : "font-medium")}>{value}</span>
    </span>
  );
}

function Op({ children }: { children: React.ReactNode }) {
  return <span className="self-center text-muted-foreground font-semibold px-0.5">{children}</span>;
}

/** One-time explanation of the process, shown on the first item. */
export function ScheduleHowItWorks({ settings }: { settings: IntervalSettings }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-md bg-primary/5 border border-primary/20 p-3 space-y-2.5 text-xs" data-testid="scope-how-it-works">
      <p className="font-semibold text-sm flex items-center gap-1.5 text-primary">
        <CalendarClock className="w-4 h-4" /> {t("scopeSetup.how.title")}
      </p>
      <p className="text-muted-foreground">{t("scopeSetup.how.formula")}</p>
      <div className="grid grid-cols-4 gap-1.5">
        {SETUP_QUALITIES.map(q => (
          <div key={q} className="rounded border bg-background px-1.5 py-1 text-center">
            <div className="text-[10px] text-muted-foreground">{t(`quality.${q}`)}</div>
            <div className="font-semibold">{t("scopeSetup.schedule.days", { count: intervalDays(q, settings) })}</div>
          </div>
        ))}
      </div>
      <ul className="space-y-1">
        {(["overdue", "due_soon", "on_track"] as ScheduleStatus[]).map(st => (
          <li key={st} className="flex items-start gap-1.5">
            <span className={cn("w-2 h-2 rounded-full mt-1 shrink-0", statusTone[st].dot)} />
            <span>
              <span className="font-semibold">{t(`scopeSetup.schedule.status.${st}`)}</span>
              <span className="text-muted-foreground"> — {t(`scopeSetup.how.${st}`, { days: DUE_SOON_DAYS })}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground flex items-start gap-1.5">
        <Info className="w-3.5 h-3.5 shrink-0 mt-px" />
        {t("scopeSetup.how.afterwards")}
      </p>
    </div>
  );
}
