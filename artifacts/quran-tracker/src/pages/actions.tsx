import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Settings } from "lucide-react";
import { DailyGoals } from "@/components/daily-goals";
import { RewardsSummaryCard } from "@/components/rewards/rewards-summary-card";

export default function ActionsPage() {
  const { t } = useTranslation();
  return <div className="space-y-5 max-w-2xl">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-2xl font-semibold">{t("actions.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("actions.subtitle")}</p>
      </div>
      <Link href="/settings?goal=homework" className="inline-flex items-center gap-1 text-sm text-primary underline">
        <Settings className="w-4 h-4" />{t("actions.changeGoals")}
      </Link>
    </div>
    <DailyGoals />
    <RewardsSummaryCard testId="actions-rewards-card" />
  </div>;
}
