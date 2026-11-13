import { useId, type ReactNode } from "react";
import {
  DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors,
} from "@dnd-kit/core";
import {
  SortableContext, verticalListSortingStrategy, useSortable, sortableKeyboardCoordinates, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function SortableItem({ id, label, index, count, disabled, move, children }: {
  id: number; label: string; index: number; count: number; disabled: boolean;
  move: (from: number, to: number) => void; children: ReactNode;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id, disabled });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : null), transition }}
      className={cn("relative flex gap-2 rounded-xl border bg-background p-3", isDragging && "z-20 shadow-lg ring-2 ring-primary")}
      data-testid={`sortable-reward-${id}`}
    >
      <div className="min-w-0 flex-1">{children}</div>
      <div className="flex shrink-0 flex-col items-center gap-1 border-s ps-2">
        <Button
          ref={setActivatorNodeRef}
          variant="ghost" size="icon"
          className="h-9 w-8 cursor-grab touch-none active:cursor-grabbing"
          disabled={disabled || count < 2}
          {...attributes} {...listeners}
          aria-label={t("rewards.dragItem", { name: label })}
          data-testid={`reward-drag-${id}`}
        ><GripVertical className="h-4 w-4" /></Button>
        <Button
          variant="ghost" size="icon" className="h-8 w-8"
          disabled={disabled || index === 0} onClick={() => move(index, index - 1)}
          aria-label={t("rewards.moveItemUp", { name: label })}
          data-testid={`reward-up-${id}`}
        ><ArrowUp className="h-3.5 w-3.5" /></Button>
        <Button
          variant="ghost" size="icon" className="h-8 w-8"
          disabled={disabled || index === count - 1} onClick={() => move(index, index + 1)}
          aria-label={t("rewards.moveItemDown", { name: label })}
          data-testid={`reward-down-${id}`}
        ><ArrowDown className="h-3.5 w-3.5" /></Button>
      </div>
    </div>
  );
}

export function SortableRewardList<T extends { id: number }>({
  items, label, disabled, saving, onReorder, children, testId,
}: {
  items: T[]; label: (item: T) => string; disabled: boolean; saving: boolean;
  onReorder: (ids: number[]) => void; children: (item: T) => ReactNode; testId: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const move = (from: number, to: number) => {
    if (disabled || from < 0 || to < 0 || to >= items.length || from === to) return;
    onReorder(arrayMove(items, from, to).map(item => item.id));
  };
  return (
    <div data-testid={testId} aria-busy={saving}>
      {items.length > 1 && <p className="mb-3 text-xs text-muted-foreground">{t("rewards.reorderHint")}</p>}
      <DndContext
        id={id} sensors={sensors} collisionDetection={closestCenter}
        accessibility={{ screenReaderInstructions: { draggable: t("rewards.dragInstructions") } }}
        onDragEnd={({ active, over }) => {
          if (over) move(items.findIndex(item => item.id === active.id), items.findIndex(item => item.id === over.id));
        }}
      >
        <SortableContext items={items.map(item => item.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-3">
            {items.map((item, index) => (
              <SortableItem key={item.id} id={item.id} label={label(item)} index={index}
                count={items.length} disabled={disabled} move={move}>
                {children(item)}
              </SortableItem>
            ))}
          </div>
        </SortableContext>
      </DndContext>
      {saving && <p role="status" className="mt-2 text-xs text-muted-foreground">{t("rewards.savingOrder")}</p>}
    </div>
  );
}
