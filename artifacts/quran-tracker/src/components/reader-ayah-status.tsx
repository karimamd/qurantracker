import { Check, Link2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

/** Saved status indicators are independent of the selected editing controls. */
export function ReaderAyahStatus({
  globalAyahNumber,
  ayahNumber,
  correct,
  mistake,
  linking,
}: {
  globalAyahNumber: number;
  ayahNumber: number;
  correct: boolean;
  mistake: boolean;
  linking: boolean;
}) {
  const { t } = useTranslation();
  if (!correct && !mistake && !linking) return null;
  return (
    <span className="inline-flex items-center gap-0.5 mx-1 align-middle" dir="ltr">
      {correct && (
        <span
          className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
          role="img"
          aria-label={t("reader.statusCorrect", { n: ayahNumber })}
          title={t("reader.statusCorrect", { n: ayahNumber })}
          data-testid={`reader-ayah-status-correct-${globalAyahNumber}`}
        >
          <Check className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      )}
      {mistake && (
        <span
          className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
          role="img"
          aria-label={t("reader.statusMistake", { n: ayahNumber })}
          title={t("reader.statusMistake", { n: ayahNumber })}
          data-testid={`reader-ayah-status-mistake-${globalAyahNumber}`}
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      )}
      {linking && (
        <span
          className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
          role="img"
          aria-label={t("reader.statusLink", { n: ayahNumber })}
          title={t("reader.statusLink", { n: ayahNumber })}
          data-testid={`reader-ayah-status-link-${globalAyahNumber}`}
        >
          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}