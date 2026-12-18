import type { VaultEntry } from "../../types/noetic";
import { isAssetPath } from "../../utils/assets";

/** The three places the tablet's navigation leads to. */
export type Section = "home" | "notes" | "inbox";

/** A row in the tablet's note list. Folders may exist only as part of a file's path. */
export interface ListItem {
  path: string;
  name: string;
  isDirectory: boolean;
}

const norm = (p: string) => p.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const byName = (a: ListItem, b: ListItem) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });

/** Every folder and file, folders included when only a file's path implies them; assets left out. */
function allItems(files: VaultEntry[]): Map<string, ListItem> {
  const items = new Map<string, ListItem>();
  for (const entry of files) {
    const path = norm(entry.path);
    if (!path || isAssetPath(path)) continue;
    const parts = path.split("/");
    let at = "";
    parts.forEach((part, i) => {
      at = at ? `${at}/${part}` : part;
      const isDirectory = i < parts.length - 1 || entry.is_directory;
      const known = items.get(at);
      if (!known) items.set(at, { path: at, name: part, isDirectory });
      else if (isDirectory) known.isDirectory = true;
    });
  }
  return items;
}

/** The folders at the top of the notes folder, by name. */
export function topFolders(files: VaultEntry[]): ListItem[] {
  return [...allItems(files).values()].filter((i) => i.isDirectory && !i.path.includes("/")).sort(byName);
}

/**
 * The folders and notes directly inside `folder` ("" = the top), folders first, then by name.
 * A folder that no longer exists (deleted or renamed elsewhere) gives way to its nearest parent.
 */
export function listFolder(files: VaultEntry[], folder: string): { folder: string; items: ListItem[] } {
  const items = allItems(files);
  let at = norm(folder);
  while (at && !items.get(at)?.isDirectory) at = parentOf(at);
  const inside = [...items.values()].filter((i) => parentOf(i.path) === at);
  const folders = inside.filter((i) => i.isDirectory).sort(byName);
  const notes = inside.filter((i) => !i.isDirectory).sort(byName);
  return { folder: at, items: [...folders, ...notes] };
}

/** The path as a trail of names, each with the path it leads to; a note's extension dropped. */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = norm(path).split("/").filter(Boolean);
  return parts.map((part, i) => ({
    name: i === parts.length - 1 ? part.replace(/\.(md|canvas)$/, "") : part,
    path: parts.slice(0, i + 1).join("/"),
  }));
}

/** How many notes, canvases and folders are anywhere below `folder` ("" = the whole workspace). */
export function countInside(files: VaultEntry[], folder: string): { notes: number; canvases: number; folders: number } {
  const root = norm(folder);
  const counts = { notes: 0, canvases: 0, folders: 0 };
  for (const item of allItems(files).values()) {
    if (root && !item.path.startsWith(`${root}/`)) continue;
    if (item.isDirectory) counts.folders++;
    else if (item.path.endsWith(".canvas")) counts.canvases++;
    else counts.notes++;
  }
  return counts;
}
