import { useMemo } from "react";
import { getNoteOrder, moveItemStep, planDrop, saveNoteOrder, sortTreeNodes, useNoteOrder } from "./customOrder";
import type { DropPosition, SortMode } from "./customOrder";
import { buildFileTree, findNode } from "./noteTree";
import type { TreeNode } from "./noteTree";
import { folderOf, nameOf } from "./paths";
import type { Notes } from "./useNotes";

/** The notes as they are listed on this device, and the ways to rearrange them. */
export function useArrangedTree({ vaultPath, listed, rename }: Notes) {
  const { order, sortMode } = useNoteOrder(vaultPath);
  const tree = useMemo(() => sortTreeNodes(buildFileTree(listed), "", sortMode, order), [listed, sortMode, order]);
  /** The contents of a folder ("" = the top), as shown. */
  const childrenAt = (folder: string): TreeNode[] => (folder ? (findNode(tree, folder)?.children ?? []) : tree);
  const namesAt = (folder: string) => childrenAt(folder).map((n) => n.name);

  return {
    tree,
    childrenAt,
    sortMode,
    setSortMode: (mode: SortMode) => saveNoteOrder(vaultPath, { sortMode: mode }),
    /** Back to folders first, then by name, ready to be arranged again. */
    resetOrder: () => saveNoteOrder(vaultPath, { order: {}, sortMode: "custom" }),
    /** Moves an item one place up or down, starting from what is on screen. */
    moveStep: (path: string, direction: "up" | "down") => {
      const parent = folderOf(path);
      const names = namesAt(parent);
      const base = sortMode === "custom" ? order : { ...order, [parent]: names };
      saveNoteOrder(vaultPath, { order: moveItemStep(base, parent, names, nameOf(path), direction), sortMode: "custom" });
    },
    /** Carries out a drag: moves the item if it goes to another folder, then puts it in its place. */
    drop: async (source: string, target: string, position: DropPosition) => {
      const plan = planDrop(order, {
        source,
        target,
        position,
        siblingNames: namesAt(folderOf(target)),
        childNames: position === "inside" ? namesAt(target) : [],
        fromScreen: sortMode !== "custom",
      });
      if (plan.newPath !== source && !(await rename(source, plan.newPath))) return;
      // Put into a folder that is listed by name, it takes its place by name.
      if (position === "inside" && getNoteOrder(vaultPath).sortMode !== "custom") return;
      saveNoteOrder(vaultPath, { order: plan.order, sortMode: "custom" });
    },
  };
}

export type ArrangedTree = ReturnType<typeof useArrangedTree>;
