"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useDashboardLayoutStore,
  type WidgetConfig,
  type WidgetId,
  type WidgetSpan,
} from "@/modules/report_task/store/dashboard-layout-store";
import { widgetRegistry } from "./widget-registry";
import { cn } from "@/modules/report_task/lib/utils";
import { GripVertical, EyeOff } from "lucide-react";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { canViewWidget } from "@/modules/report_task/lib/dashboard-widget-roles";
import { useTranslations } from "next-intl";
import { useLabel } from "@/modules/report_task/lib/use-label";
import { useReportSharedTx } from "@/lib/area-tx/report-shared";

const spanClass: Record<WidgetSpan, string> = {
  1: "lg:col-span-1",
  2: "lg:col-span-2",
};

const spanLabel: Record<WidgetSpan, string> = {
  1: "ครึ่ง",
  2: "เต็ม",
};

function SortableWidget({ widget, editing }: { widget: WidgetConfig; editing: boolean }) {
  const txa = useReportSharedTx();
  const tl = useLabel();
  const tx = useTranslations("rt");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: widget.id,
    disabled: !editing,
  });
  const toggleWidget = useDashboardLayoutStore((s) => s.toggleWidget);
  const setSpan = useDashboardLayoutStore((s) => s.setSpan);
  const { Component, label: thaiLabel } = widgetRegistry[widget.id];
  const label = tl(thaiLabel);

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("col-span-1 h-full flex flex-col", spanClass[widget.span], isDragging && "opacity-50 z-10")}
    >
      {editing && (
        <div className="flex items-center gap-2 mb-1.5 rounded-lg border border-dashed border-[var(--brand-green)]/40 bg-[var(--accent)] px-2 py-1.5">
          <button
            {...attributes}
            {...listeners}
            className="cursor-grab active:cursor-grabbing text-[var(--ink-soft)] hover:text-[var(--ink)]"
            title={tx.raw("k71")}
            aria-label={tx("k72", { p0: String(label) })}
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <span className="text-xs font-medium truncate">{label}</span>

          <div className="ml-auto flex items-center gap-1">
            {([1, 2] as WidgetSpan[]).map((s) => (
              <button
                key={s}
                onClick={() => setSpan(widget.id, s)}
                className={cn(
                  "rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                  widget.span === s
                    ? "bg-[var(--brand-green)] text-[var(--ink)]"
                    : "bg-white text-[var(--ink-soft)] hover:text-[var(--ink)]"
                )}
                title={tx("k73", { p0: String(txa.label(spanLabel[s])) })}
              >
                {tl(spanLabel[s])}
              </button>
            ))}
            <button
              onClick={() => toggleWidget(widget.id)}
              className="rounded px-1 py-0.5 text-[var(--ink-soft)] hover:text-[var(--chart-red)]"
              title={tx.raw("k74")}
              aria-label={tx("k75", { p0: String(label) })}
            >
              <EyeOff className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      <div className={cn("flex-1 min-h-0", editing && "pointer-events-none select-none")}>
        <Component />
      </div>
    </div>
  );
}

export function DashboardGrid({ editing }: { editing: boolean }) {
  const widgets = useDashboardLayoutStore((s) => s.widgets);
  const reorder = useDashboardLayoutStore((s) => s.reorder);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  // A widget removed from the registry (e.g. "trend") can still be sitting in
  // someone's already-persisted layout from before it was removed — skip it
  // rather than crash on widgetRegistry[w.id] being undefined.
  //
  // Deliberately NOT filtering on `w.visible` here — the "ปรับแต่ง" button
  // that let someone toggle a widget off (and the only way to toggle it back
  // on) has been removed from the Dashboard page. Honoring a stale `false`
  // from someone's old persisted layout would permanently hide that widget
  // with no way left in the UI to bring it back.
  const visible = widgets.filter((w) => w.id in widgetRegistry && canViewWidget(w.id, viewingAsUserId));

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      reorder(active.id as WidgetId, over.id as WidgetId);
    }
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={visible.map((w) => w.id)} strategy={rectSortingStrategy}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-10 items-start">
          {visible.map((w) => (
            <SortableWidget key={w.id} widget={w} editing={editing} />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
