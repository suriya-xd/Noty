import { foldersThenName } from "../../notes/customOrder";
import { allNodes, findNode } from "../../notes/noteTree";
import type { TreeNode } from "../../notes/noteTree";
import { folderOf, isCanvas, titleOf } from "../../notes/paths";

/** The three places the tablet's navigation leads to. */
export type Section = "home" | "notes" | "inbox";

/**
 * What is directly inside `folder` ("" = the top). A folder that no longer exists (deleted or
 * renamed elsewhere) gives way to its nearest parent.
 */
export function listFolder(tree: TreeNode[], folder: string): { folder: string; items: TreeNode[] } {
  for (let at = folder; at; at = folderOf(at)) {
    const node = findNode(tree, at);
    if (node?.isDirectory) return { folder: at, items: [...node.children].sort(foldersThenName) };
  }
  return { folder: "", items: [...tree].sort(foldersThenName) };
}

/** The path as a trail of names, each with the path it leads to; a note's extension dropped. */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split("/");
  return parts.map((part, i) => ({
    name: i === parts.length - 1 ? titleOf(part) : part,
    path: parts.slice(0, i + 1).join("/"),
  }));
}

/** How many notes, canvases and folders these are, with everything inside them. */
export function countInside(nodes: TreeNode[]): { notes: number; canvases: number; folders: number } {
  const all = allNodes(nodes);
  const folders = all.filter((n) => n.isDirectory).length;
  const canvases = all.filter((n) => !n.isDirectory && isCanvas(n.path)).length;
  return { notes: all.length - folders - canvases, canvases, folders };
}
