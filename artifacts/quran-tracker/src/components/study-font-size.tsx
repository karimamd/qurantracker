import { useRef } from "react";
import { useAuth } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Minus, Plus } from "lucide-react";
import { useGetSettings, useUpdateSettings, getGetSettingsQueryKey, isOfflineQueued, type Settings } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { clampFontSize, readCachedUiSettings, resolveIdentity, writeCachedUiSettings } from "@/lib/ui-settings-cache";

type FontKey = "tafsirFontSize" | "tadabborFontSize";

export function useStudyFontSize(field: FontKey) {
  const { userId } = useAuth();
  const identity = resolveIdentity(userId);
  const query = useGetSettings();
  const mutation = useUpdateSettings();
  const client = useQueryClient();
  const { t } = useTranslation();
  const { toast } = useToast();
  const saving = useRef(false);
  const size = clampFontSize(query.data?.[field] ?? readCachedUiSettings(identity)[field], 14, 64) ?? 16;
  const adjust = (delta: number) => {
    if (saving.current || !query.data) return;
    const next = Math.min(64, Math.max(14, size + delta));
    if (next === size) return;
    saving.current = true;
    const patch = (value: number) => {
      client.setQueryData<Settings>(getGetSettingsQueryKey(), old => old ? { ...old, [field]: value } : old);
      writeCachedUiSettings(identity, { [field]: value });
    };
    patch(next);
    mutation.mutate({ data: { [field]: next } }, {
      onSuccess: () => { patch(next); },
      onError: error => {
        if (isOfflineQueued(error)) {
          toast({ title: t("offline.savedLocally") });
          return;
        }
        patch(size);
        toast({ title: t("settings.saveFailed"), variant: "destructive" });
      },
      onSettled: () => { saving.current = false; },
    });
  };
  return { size, adjust, disabled: mutation.isPending || !query.data };
}

export function StudyFontSizeControl({ field, size, adjust, disabled }: ReturnType<typeof useStudyFontSize> & { field: FontKey }) {
  const { t } = useTranslation();
  const label = t(`settings.${field}.label`);
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 py-2" data-testid={`${field}-control`} role="group" aria-label={label}>
      <span className="text-xs text-muted-foreground me-auto">{label}</span>
      <Button type="button" variant="outline" size="sm" onClick={() => adjust(-2)} disabled={disabled || size <= 14}
        aria-label={`${t("ayahDetail.decreaseFont")} — ${label}`} data-testid={`${field}-minus`}>
        <Minus className="w-4 h-4" />
      </Button>
      <span className="text-xs tabular-nums text-center min-w-10" aria-live="polite" data-testid={`${field}-value`}>{size} px</span>
      <Button type="button" variant="outline" size="sm" onClick={() => adjust(2)} disabled={disabled || size >= 64}
        aria-label={`${t("ayahDetail.increaseFont")} — ${label}`} data-testid={`${field}-plus`}>
        <Plus className="w-4 h-4" />
      </Button>
    </div>
  );
}
