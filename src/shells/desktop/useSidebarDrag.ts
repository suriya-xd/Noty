import { useState } from "react";
import type { DragEvent } from "react";
import { dropPositionAt } from "../../notes/customOrder";
import type { DropPosition } from "../../notes/customOrder";
import { folderOf } from "../../notes/paths";

/** Dragging rows of the sidebar with a mouse. "" is the top level. */
export function useSidebarDrag(onDrop: (source: string, target: string, position: DropPosition) => void) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [target, setTarget] = useState<{ path: string; position: DropPosition } | null>(null);
  const end = () => {
    setDragged(null);
    setTarget(null);
  };
  const over = (e: DragEvent, path: string, position: DropPosition) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (target?.path !== path || target.position !== position) setTarget({ path, position });
  };
  const leave = (e: DragEvent, path: string) => {
    if (target?.path === path && !e.currentTarget.contains(e.relatedTarget as Node | null)) setTarget(null);
  };
  const drop = (e: DragEvent, path: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragged && target?.path === path) onDrop(dragged, path, target.position);
    end();
  };

  return {
    dragged,
    target,
    /** @param isPlace false for a note shown under one that links to it: nothing is dropped there */
    row: (path: string, isFolder: boolean, isPlace: boolean) => ({
      onDragStart: (e: DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.setData("text/plain", path);
        e.dataTransfer.effectAllowed = "move";
        setDragged(path);
      },
      onDragEnd: end,
      onDragOver: (e: DragEvent<HTMLElement>) => {
        // Not the list behind the row either.
        e.stopPropagation();
        if (!dragged || !isPlace) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const position = dropPositionAt(dragged, path, isFolder, (e.clientY - rect.top) / rect.height);
        if (position) over(e, path, position);
      },
      onDragLeave: (e: DragEvent) => leave(e, path),
      onDrop: (e: DragEvent) => drop(e, path),
    }),
    topLevel: {
      onDragOver: (e: DragEvent) => {
        if (dragged && folderOf(dragged)) over(e, "", "inside");
      },
      onDragLeave: (e: DragEvent) => leave(e, ""),
      onDrop: (e: DragEvent) => drop(e, ""),
    },
  };
}

export type SidebarDrag = ReturnType<typeof useSidebarDrag>;
