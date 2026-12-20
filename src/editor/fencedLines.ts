import type { Text } from "@codemirror/state";
import { findFences } from "../notes/codeFences";

const fencedIn = new WeakMap<Text, Set<number>>();

/** Whether a line (1-based, as CodeMirror counts them) is part of a fenced code block. */
export function isFenced(doc: Text, lineNumber: number): boolean {
  let fenced = fencedIn.get(doc);
  if (!fenced) {
    fenced = new Set();
    for (const { from, to } of findFences(doc.toJSON())) for (let i = from; i <= to; i++) fenced.add(i + 1);
    fencedIn.set(doc, fenced);
  }
  return fenced.has(lineNumber);
}
