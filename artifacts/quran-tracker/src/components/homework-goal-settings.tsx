import { Input } from "@/components/ui/input";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export type HomeworkGoalMode = "overall" | "separate" | "off";

interface Props {
  mode: HomeworkGoalMode;
  onModeChange: (mode: HomeworkGoalMode) => void;
  overall: string;
  onOverallChange: (v: string) => void;
  hifz: string;
  onHifzChange: (v: string) => void;
  revision: string;
  onRevisionChange: (v: string) => void;
}

const MODES: HomeworkGoalMode[] = ["overall", "separate", "off"];

/**
 * Homework daily goal mode + targets. Switching modes never clears any
 * value: inactive targets stay visible and editable, just dimmed and
 * labelled as "kept for later" so nothing is silently lost.
 */
export function HomeworkGoalSettings(p: Props) {
  const { t } = useTranslation();
  const overallActive = p.mode === "overall";
  const separateActive = p.mode === "separate";

  const field = (opts: {
    id: string;
    anchor: string;
    label: string;
    desc: string;
    value: string;
    onChange: (v: string) => void;
    active: boolean;
    placeholder?: string;
    testId: string;
  }) => (
    <div
      id={opts.anchor}
      className={cn(
        "scroll-mt-6 rounded-lg border bg-card p-3 transition-opacity",
        opts.active ? "border-primary/40" : "border-dashed opacity-70 focus-within:opacity-100",
      )}
      data-testid={`setting-${opts.testId}`}
    >
      <div className="flex items-start justify-between gap-2">
        <label htmlFor={opts.id} className="font-medium text-sm">{opts.label}</label>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
            opts.active ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
          )}
          data-testid={`status-${opts.testId}`}
        >
          {opts.active ? t("settings.homeworkGoals.active") : t("settings.homeworkGoals.inactive")}
        </span>
      </div>
      <div id={`${opts.id}-desc`} className="text-xs text-muted-foreground mt-0.5 mb-2">{opts.desc}</div>
      <Input
        id={opts.id}
        type="number"
        inputMode="numeric"
        min={0}
        max={200}
        step={1}
        className="w-full sm:w-48"
        value={opts.value}
        placeholder={opts.placeholder}
        onChange={e => opts.onChange(e.target.value)}
        aria-describedby={`${opts.id}-desc`}
        data-testid={`input-${opts.testId}`}
      />
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <div className="text-sm font-medium">{t("settings.homeworkGoals.modeLabel")}</div>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
          {MODES.map(m => (
            <label
              key={m}
              className={cn(
                "relative cursor-pointer rounded-md px-2 py-1.5 text-center text-xs sm:text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                p.mode === m ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <input className="sr-only" type="radio" name="homework-goal-mode"
                value={m} checked={p.mode === m} onChange={() => p.onModeChange(m)}
                data-testid={`button-homework-goal-mode-${m}`} />
              {t(`settings.homeworkGoals.mode.${m}`)}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground" data-testid="text-homework-goal-mode-help">
          {t(`settings.homeworkGoals.modeHelp.${p.mode}`)}
        </p>
      </div>

      {field({
        id: "homework-daily-read-goal",
        anchor: "goal-homework",
        label: t("settings.homeworkDailyReadGoal.label"),
        desc: t("settings.homeworkDailyReadGoal.description"),
        value: p.overall,
        onChange: p.onOverallChange,
        active: overallActive,
        placeholder: t("settings.homeworkDailyReadGoal.automatic"),
        testId: "homework-daily-read-goal",
      })}

      <div className="grid gap-3 sm:grid-cols-2">
        {field({
          id: "homework-hifz-daily-read-goal",
          anchor: "goal-homeworkHifz",
          label: t("settings.homeworkGoals.hifz.label"),
          desc: t("settings.homeworkGoals.hifz.description"),
          value: p.hifz,
          onChange: p.onHifzChange,
          active: separateActive,
          placeholder: t("settings.homeworkGoals.offPlaceholder"),
          testId: "homework-hifz-daily-read-goal",
        })}
        {field({
          id: "homework-revision-daily-read-goal",
          anchor: "goal-homeworkRevision",
          label: t("settings.homeworkGoals.revision.label"),
          desc: t("settings.homeworkGoals.revision.description"),
          value: p.revision,
          onChange: p.onRevisionChange,
          active: separateActive,
          placeholder: t("settings.homeworkGoals.offPlaceholder"),
          testId: "homework-revision-daily-read-goal",
        })}
      </div>
    </div>
  );
}
