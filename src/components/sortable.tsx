"use client";

import React from "react";
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { dndAccessibility } from "@/i18n/dnd";
import { useT } from "@/i18n/provider";

/**
 * Makes the items of a list movable. `layout` is "list" for cards one under the other and "wrap" for chips in rows.
 * With a finger the item has to be held for a moment, so swiping over the list still scrolls the page.
 */
export function SortableList({ ids, layout = "list", onMove, children }: { ids: string[]; layout?: "list" | "wrap"; onMove: (from: number, to: number) => void; children: React.ReactNode }) {
  const { tr } = useT();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const end = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from >= 0 && to >= 0) onMove(from, to);
  };
  return (
    <DndContext accessibility={dndAccessibility(tr)} sensors={sensors} collisionDetection={closestCenter} modifiers={layout === "list" ? [restrictToVerticalAxis] : []} onDragEnd={end}>
      <SortableContext items={ids} strategy={layout === "list" ? verticalListSortingStrategy : rectSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

export { arrayMove };

const moving = (transform: Parameters<typeof CSS.Translate.toString>[0], transition: string | undefined, isDragging: boolean): React.CSSProperties => ({
  transform: CSS.Translate.toString(transform),
  transition,
  position: "relative",
  zIndex: isDragging ? 30 : undefined,
});

/** A chip that can be dragged from anywhere on it; its buttons (like remove) still work with a click. */
export function SortableChip({ id, className = "", label, children }: { id: string; className?: string; label: React.ReactNode; children?: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li ref={setNodeRef} style={moving(transform, transition, isDragging)} {...listeners} className={`cursor-grab select-none active:cursor-grabbing ${isDragging ? "shadow-lg ring-2 ring-blue-500/40" : ""} ${className}`}>
      <span ref={setActivatorNodeRef} {...attributes}>
        {label}
      </span>
      {children}
    </li>
  );
}

/** A card of a list. It is moved by the handle given to `children`, so its fields can be used as always. */
export function SortableCard({
  id,
  as: Tag = "div",
  title,
  className = "",
  disabled,
  children,
}: {
  id: string;
  as?: "div" | "li";
  /** what is moved, for people who use a screen reader */
  title: string;
  className?: string;
  /** a list of one has nothing to reorder: no handle */
  disabled?: boolean;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const { tr } = useT();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const handle = disabled ? null : (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={tr("Move {title}", { title })}
      title={tr("Drag to change the order")}
      className="ml-1 flex h-10 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground/60 hover:bg-accent hover:text-foreground active:cursor-grabbing"
    >
      <GripVertical className="h-4 w-4" />
    </button>
  );
  return (
    <Tag ref={setNodeRef as React.Ref<never>} style={moving(transform, transition, isDragging)} className={`${className} ${isDragging ? "shadow-2xl ring-2 ring-blue-500/40" : ""}`}>
      {children(handle)}
    </Tag>
  );
}
