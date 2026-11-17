import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Mic, ClipboardList, BookOpenText, NotebookPen, Target, Sparkles, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RewardGroup } from "./reward-groups";

const GROUP_STYLE = {
  telawa: { icon: BookOpen, color: "bg-teal-500/10 text-teal-700 dark:text-teal-300" },
  recitation: { icon: Mic, color: "bg-blue-500/10 text-blue-700 dark:text-blue-300" },
  homework: { icon: ClipboardList, color: "bg-violet-500/10 text-violet-700 dark:text-violet-300" },
  tafsir: { icon: BookOpenText, color: "bg-amber-500/10 text-amber-800 dark:text-amber-300" },
  tadabbor: { icon: NotebookPen, color: "bg-rose-500/10 text-rose-700 dark:text-rose-300" },
  combined: { icon: Target, color: "bg-primary/10 text-primary" },
  other: { icon: Sparkles, color: "bg-muted text-muted-foreground" },
} as const;

export function RewardGroupSection({ group, count, onAdd, children }: {
  group: RewardGroup;
  count: number;
  onAdd: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { icon: Icon, color } = GROUP_STYLE[group];
  return (
    <section id={`reward-group-${group}`} aria-labelledby={`reward-group-heading-${group}`}
      className="scroll-mt-24 rounded-xl border bg-muted/15 p-3 sm:p-4 space-y-4"
      data-testid={`reward-group-${group}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${color}`}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 id={`reward-group-heading-${group}`} className="text-lg font-bold leading-snug">
              {t(`rewards.groups.${group}.title`)}
            </h3>
            <p className="text-xs text-muted-foreground">{t("rewards.groups.ruleCount", { count })}</p>
          </div>
        </div>
        <Button size="sm" variant="outline" className="gap-1.5" onClick={onAdd}
          aria-label={t("rewards.groups.addToGroup", { group: t(`rewards.groups.${group}.title`) })}
          data-testid={`reward-group-${group}-add`}>
          <Plus className="h-3.5 w-3.5" />{t("rewards.rules.add")}
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{t(`rewards.groups.${group}.description`)}</p>
      {children}
    </section>
  );
}
