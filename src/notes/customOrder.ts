import { useSyncExternalStore } from "react";
import { folderOf, isWithin, joinPath, movedPath, nameOf } from "./paths";

/**
 * The order notes and folders are listed in: by name, or arranged by hand. Kept on this device
 * (localStorage) for each notes folder.
 */

type CustomOrderMap = Record<string, string[]>; // parentPath -> array of child names

export type SortMode = "custom" | "alpha-asc" | "alpha-desc";
export const SORT_LABEL: Record<SortMode, string> = { custom: "Custom order", "alpha-asc": "Name A–Z", "alpha-desc": "Name Z–A" };
export const SORT_MODES = Object.keys(SORT_LABEL) as SortMode[];

const ORDER_KEY = "noetic_custom_order_";
const SORT_MODE_KEY = "noetic_sort_mode_";

interface NoteOrder {
  order: CustomOrderMap;
  sortMode: SortMode;
}

const loaded = new Map<string, NoteOrder>();
const listeners = new Set<() => void>();

function load(vaultPath: string): NoteOrder {
  const result: NoteOrder = { order: {}, sortMode: "custom" };
  try {
    result.order = JSON.parse(localStorage.getItem(ORDER_KEY + vaultPath) ?? "{}");
    const mode = localStorage.getItem(SORT_MODE_KEY + vaultPath);
    if (mode === "alpha-asc" || mode === "alpha-desc") result.sortMode = mode;
  } catch (err) {
    console.warn("Failed to load the note order:", err);
  }
  return result;
}

export function getNoteOrder(vaultPath: string): NoteOrder {
  const known = loaded.get(vaultPath) ?? load(vaultPath);
  loaded.set(vaultPath, known);
  return known;
}

export function saveNoteOrder(vaultPath: string, change: Partial<NoteOrder>): void {
  const next = { ...getNoteOrder(vaultPath), ...change };
  loaded.set(vaultPath, next);
  try {
    localStorage.setItem(ORDER_KEY + vaultPath, JSON.stringify(next.order));
    localStorage.setItem(SORT_MODE_KEY + vaultPath, next.sortMode);
  } catch (err) {
    console.warn("Failed to save the note order:", err);
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useNoteOrder = (vaultPath: string): NoteOrder =>
  useSyncExternalStore(subscribe, () => getNoteOrder(vaultPath));

/** Keeps a renamed or moved item, and a folder's contents, where they were arranged. */
export const followRenameInOrder = (vaultPath: string, oldPath: string, newPath: string): void =>
  saveNoteOrder(vaultPath, { order: renameInCustomOrder(getNoteOrder(vaultPath).order, oldPath, newPath) });

/** The names in a folder in their saved order; ones it doesn't know yet come last. */
function arrangedNames(order: CustomOrderMap, parentPath: string, names: string[]): string[] {
  const saved = order[parentPath] ?? [];
  return [...saved.filter((name) => names.includes(name)), ...names.filter((name) => !saved.includes(name))];
}

function reorderItem(
  currentOrder: CustomOrderMap,
  parentPath: string,
  allSiblingNames: string[],
  movedName: string,
  targetName: string,
  position: "before" | "after"
): CustomOrderMap {
  const list = arrangedNames(currentOrder, parentPath, allSiblingNames).filter((name) => name !== movedName);

  const targetIndex = list.indexOf(targetName);
  if (targetIndex === -1) {
    if (position === "before") list.unshift(movedName);
    else list.push(movedName);
  } else {
    const insertIndex = position === "before" ? targetIndex : targetIndex + 1;
    list.splice(insertIndex, 0, movedName);
  }

  return {
    ...currentOrder,
    [parentPath]: list,
  };
}

export function moveItemStep(
  currentOrder: CustomOrderMap,
  parentPath: string,
  allSiblingNames: string[],
  itemName: string,
  direction: "up" | "down"
): CustomOrderMap {
  const list = arrangedNames(currentOrder, parentPath, allSiblingNames);
  const idx = list.indexOf(itemName);
  if (idx === -1) return currentOrder;

  const newIdx = direction === "up" ? idx - 1 : idx + 1;
  if (newIdx < 0 || newIdx >= list.length) return currentOrder; // Already at boundary

  const temp = list[idx];
  list[idx] = list[newIdx];
  list[newIdx] = temp;

  return {
    ...currentOrder,
    [parentPath]: list,
  };
}

/**
 * Handles path renaming inside the custom order map. A renamed or moved folder takes the saved
 * order of everything inside it along, so its contents keep their arrangement.
 */
export function renameInCustomOrder(
  currentOrder: CustomOrderMap,
  oldPath: string,
  newPath: string
): CustomOrderMap {
  const oldParent = folderOf(oldPath);
  const newParent = folderOf(newPath);
  const oldName = nameOf(oldPath);
  const newName = nameOf(newPath);

  const updated: CustomOrderMap = {};
  // Re-key the folder's own order and that of every folder inside it.
  for (const [key, list] of Object.entries(currentOrder)) {
    updated[movedPath(key, oldPath, newPath)] = list;
  }

  if (oldParent === newParent) {
    if (updated[oldParent]) {
      updated[oldParent] = updated[oldParent].map((n) => (n === oldName ? newName : n));
    }
  } else {
    if (updated[oldParent]) {
      updated[oldParent] = updated[oldParent].filter((n) => n !== oldName);
    }
    if (updated[newParent]) {
      if (!updated[newParent].includes(newName)) {
        updated[newParent] = [...updated[newParent], newName];
      }
    }
  }

  return updated;
}

export type DropPosition = "before" | "after" | "inside";

/**
 * Whether `source` can be dropped at `target`. Nothing can be dropped on itself, and a folder
 * can't go inside itself or anything it contains. Only folders take an "inside" drop.
 */
export function canDrop(source: string, target: string, position: DropPosition, targetIsDir: boolean): boolean {
  if (!source) return false;
  if (isWithin(target, source)) return false;
  if (position === "inside" && !targetIsDir) return false;
  return true;
}

/**
 * Where a drop on a row of the list lands, `fraction` of the way down it: beside a folder in its
 * top and bottom quarter and inside it between them; a note's row splits in half. null: nowhere.
 */
export function dropPositionAt(source: string, row: string, isFolder: boolean, fraction: number): DropPosition | null {
  const beside: DropPosition = fraction < 0.5 ? "before" : "after";
  const inMiddle = isFolder && fraction >= 0.25 && fraction <= 0.75;
  if (inMiddle && folderOf(source) !== row && canDrop(source, row, "inside", true)) return "inside";
  return canDrop(source, row, beside, isFolder) ? beside : null;
}

interface DropPlan {
  /** Where the dragged item ends up; equal to the source when it only changes order. */
  newPath: string;
  /** The custom order with the item in its new place. */
  order: CustomOrderMap;
}

/**
 * Works out a drag-and-drop in the notes tree. `target` is "" with "inside" for the top level.
 *
 * `siblingNames` is the on-screen order of the target's siblings (for before/after), and
 * `childNames` the on-screen order of the folder's contents (for inside). When the list isn't in
 * custom order (`fromScreen`), the arrangement on screen becomes the starting point, so dropping
 * one item doesn't shuffle the rest.
 */
export function planDrop(
  order: CustomOrderMap,
  drop: {
    source: string;
    target: string;
    position: DropPosition;
    siblingNames: string[];
    childNames: string[];
    fromScreen: boolean;
  }
): DropPlan {
  const { source, target, position, siblingNames, childNames, fromScreen } = drop;
  const name = nameOf(source);
  const dest = position === "inside" ? target : folderOf(target);
  const newPath = joinPath(dest, name);

  let next = newPath === source ? { ...order } : renameInCustomOrder(order, source, newPath);

  if (position === "inside") {
    const base = fromScreen || !next[dest] ? childNames : next[dest];
    next[dest] = [...base.filter((n) => n !== name), name];
    return { newPath, order: next };
  }

  const names = Array.from(new Set([...siblingNames, name]));
  if (fromScreen || !next[dest]) next = { ...next, [dest]: siblingNames.filter((n) => n !== name) };
  next = reorderItem(next, dest, names, name, nameOf(target), position);
  return { newPath, order: next };
}

type Listed = { name: string; isDirectory: boolean };
const byName = (a: Listed, b: Listed) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
const foldersFirst = (a: Listed, b: Listed) => Number(b.isDirectory) - Number(a.isDirectory);
export const foldersThenName = (a: Listed, b: Listed) => foldersFirst(a, b) || byName(a, b);

/** The tree in the chosen order, all the way down. Items not arranged by hand yet come last, by name. */
export function sortTreeNodes<T extends Listed & { children: T[] }>(
  nodes: T[],
  parentPath: string,
  sortMode: SortMode,
  customOrder: CustomOrderMap
): T[] {
  const arranged = customOrder[parentPath] ?? [];
  const rank = (node: T) => (arranged.includes(node.name) ? arranged.indexOf(node.name) : arranged.length);
  const compare: Record<SortMode, (a: T, b: T) => number> = {
    "alpha-asc": foldersThenName,
    "alpha-desc": (a, b) => foldersFirst(a, b) || byName(b, a),
    custom: (a, b) => rank(a) - rank(b) || foldersThenName(a, b),
  };
  return nodes
    .map((node) => ({ ...node, children: sortTreeNodes(node.children, joinPath(parentPath, node.name), sortMode, customOrder) }))
    .sort(compare[sortMode]);
}
