import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateRewardPrizeBucket, useUpdateRewardPrizeBucket, useDeleteRewardPrizeBucket,
  getListRewardPrizeBucketsQueryKey, getListRewardPrizesQueryKey, type RewardPrizeBucket,
} from "@workspace/api-client-react";
import { Check, FolderPlus, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { isConflict } from "./prize-buckets";

export function PrizeBucketManager({ open, onOpenChange, buckets, counts }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  buckets: RewardPrizeBucket[]; counts: Map<number, number>;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const create = useCreateRewardPrizeBucket();
  const update = useUpdateRewardPrizeBucket();
  const remove = useDeleteRewardPrizeBucket();
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [removeTarget, setRemoveTarget] = useState<RewardPrizeBucket | null>(null);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: getListRewardPrizeBucketsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListRewardPrizesQueryKey() });
  };
  const fail = (error: unknown, key: "saveFailed" | "removeFailed") =>
    toast({ variant: "destructive", description: t(isConflict(error) ? "rewards.prizeBuckets.duplicate" : `rewards.prizeBuckets.${key}`) });

  const submitNew = () => {
    const name = newName.trim();
    if (!name || create.isPending) return;
    create.mutate({ data: { name } }, {
      onSuccess: () => { setNewName(""); toast({ description: t("rewards.prizeBuckets.created") }); },
      onError: e => fail(e, "saveFailed"),
      onSettled: refresh,
    });
  };
  const submitRename = () => {
    const name = editName.trim();
    if (editingId === null || !name || update.isPending) return;
    update.mutate({ id: editingId, data: { name } }, {
      onSuccess: () => setEditingId(null),
      onError: e => fail(e, "saveFailed"),
      onSettled: refresh,
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={next => {
        if (!next) { setEditingId(null); setNewName(""); }
        onOpenChange(next);
      }}>
        <DialogContent className="max-w-md max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("rewards.prizeBuckets.manageTitle")}</DialogTitle>
            <DialogDescription>{t("rewards.prizeBuckets.manageDescription")}</DialogDescription>
          </DialogHeader>
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); submitNew(); }}>
            <Input
              value={newName} onChange={e => setNewName(e.target.value)} maxLength={80}
              placeholder={t("rewards.prizeBuckets.newPlaceholder")}
              aria-label={t("rewards.prizeBuckets.newPlaceholder")}
              data-testid="bucket-new-input"
            />
            <Button type="submit" className="shrink-0 gap-1" disabled={!newName.trim() || create.isPending} data-testid="bucket-create">
              <FolderPlus className="h-4 w-4" />{t("rewards.prizeBuckets.create")}
            </Button>
          </form>
          {buckets.length === 0 ? (
            <p className="rounded-xl border border-dashed bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
              {t("rewards.prizeBuckets.empty")}
            </p>
          ) : (
            <ul className="divide-y rounded-xl border" data-testid="bucket-manage-list">
              {buckets.map(b => (
                <li key={b.id} className="flex items-center gap-2 px-3 py-2" data-testid={`bucket-manage-row-${b.id}`}>
                  {editingId === b.id ? (
                    <form className="flex flex-1 items-center gap-1" onSubmit={e => { e.preventDefault(); submitRename(); }}>
                      <Input
                        autoFocus value={editName} onChange={e => setEditName(e.target.value)} maxLength={80}
                        className="h-8" aria-label={t("rewards.prizeBuckets.renameLabel", { name: b.name })}
                        data-testid={`bucket-rename-input-${b.id}`}
                      />
                      <Button type="submit" size="icon" variant="ghost" className="h-8 w-8 text-primary"
                        disabled={!editName.trim() || update.isPending} aria-label={t("common.save")}
                        data-testid={`bucket-rename-save-${b.id}`}><Check className="h-4 w-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8"
                        onClick={() => setEditingId(null)} aria-label={t("common.cancel")}><X className="h-4 w-4" /></Button>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{b.name}</p>
                        <p className="text-xs text-muted-foreground">{t("rewards.prizeBuckets.count", { count: counts.get(b.id) ?? 0 })}</p>
                      </div>
                      <Button size="icon" variant="ghost" className="h-8 w-8"
                        onClick={() => { setEditingId(b.id); setEditName(b.name); }}
                        aria-label={t("rewards.prizeBuckets.rename")} data-testid={`bucket-rename-${b.id}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive"
                        onClick={() => setRemoveTarget(b)}
                        aria-label={t("rewards.prizeBuckets.remove")} data-testid={`bucket-remove-${b.id}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={removeTarget !== null} onOpenChange={o => { if (!o) setRemoveTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{removeTarget ? t("rewards.prizeBuckets.removeTitle", { name: removeTarget.name }) : null}</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget ? t("rewards.prizeBuckets.removeDescription", { count: counts.get(removeTarget.id) ?? 0 }) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              data-testid="bucket-remove-confirm"
              onClick={() => {
                if (removeTarget) {
                  remove.mutate({ id: removeTarget.id }, { onError: e => fail(e, "removeFailed"), onSettled: refresh });
                }
                setRemoveTarget(null);
              }}
            >{t("rewards.prizeBuckets.remove")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
