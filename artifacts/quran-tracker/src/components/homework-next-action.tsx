import { useGetHomeworkNextAction, getGetHomeworkNextActionQueryKey } from "@workspace/api-client-react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { BookOpen, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function HomeworkNextAction({ homeworkId }: { homeworkId?: number }) {
  const { t } = useTranslation();
  const params = homeworkId === undefined ? undefined : { homeworkId };
  const query = useGetHomeworkNextAction(params, {
    query: { queryKey: getGetHomeworkNextActionQueryKey(params), staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true },
  });
  const id = homeworkId === undefined ? "homework-next-action" : `homework-next-action-${homeworkId}`;
  if (query.isError) return (
    <div className="rounded-lg border p-3 space-y-2" data-testid={`${id}-error`}>
      <p className="text-sm text-destructive">{t("homework.nextAction.failed")}</p>
      <Button variant="outline" size="sm" onClick={() => query.refetch()}>{t("actions.dayGoal.retry")}</Button>
    </div>
  );
  if (query.isFetching || !query.data) return (
    <Button className="w-full h-auto min-h-12 py-3 whitespace-normal" disabled data-testid={`${id}-loading`}>
      {t("homework.nextAction.loading")}
    </Button>
  );
  const action = query.data;
  if (action.reason === "none" || action.pageNumber == null) return null;
  const Icon = action.reason === "daily-read" ? BookOpen : action.reason === "incomplete" ? Play : RotateCcw;
  const href = `/reader/${action.pageNumber}${action.hideReaderOnJump ? "?hide=1" : ""}`;
  return (
    <div className="space-y-1.5" data-testid={`${id}-section`}>
      <Button asChild className="w-full h-auto min-h-12 py-3 whitespace-normal">
        <Link href={href} data-testid={id}>
          <Icon className="w-5 h-5 me-2 shrink-0" />
          {t(`homework.nextAction.${action.reason}`, { page: action.pageNumber })}
        </Link>
      </Button>
      <p className="text-xs text-muted-foreground text-center">
        {homeworkId === undefined && <span>{action.homeworkTitle} · </span>}
        {t(`homework.nextAction.${action.reason}Hint`)}
      </p>
    </div>
  );
}
