import type { VaultEntry } from "../platform/types";
import { joinPath } from "./paths";

export interface TreeNode {
  path: string;
  name: string;
  isDirectory: boolean;
  /** When it last changed on disk (ms since epoch); 0 for a folder only implied by a file in it. */
  modified: number;
  children: TreeNode[];
}

/** The folders and files as a tree, in the order listed. */
export function buildFileTree(entries: VaultEntry[]): TreeNode[] {
  const top: TreeNode[] = [];
  const byPath = new Map<string, TreeNode>();
  for (const entry of entries) {
    let siblings = top;
    let path = "";
    const parts = entry.path.split("/");
    for (const [i, name] of parts.entries()) {
      path = joinPath(path, name);
      const isEntry = i === parts.length - 1;
      let node = byPath.get(path);
      if (!node) {
        node = { path, name, isDirectory: !isEntry || entry.is_directory, modified: 0, children: [] };
        byPath.set(path, node);
        siblings.push(node);
      }
      if (isEntry) node.modified = entry.modified_ms;
      siblings = node.children;
    }
  }
  return top;
}

/** Everything in the tree, each folder before what is in it. */
export const allNodes = (nodes: TreeNode[]): TreeNode[] => nodes.flatMap((n) => [n, ...allNodes(n.children)]);

export const findNode = (tree: TreeNode[], path: string): TreeNode | undefined => allNodes(tree).find((n) => n.path === path);

/** How many notes and canvases a folder has anywhere inside it. */
export const countNotes = (node: TreeNode): number => allNodes(node.children).filter((n) => !n.isDirectory).length;
