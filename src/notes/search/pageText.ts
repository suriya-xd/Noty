import { parseCanvas } from "../../canvas/parser";
import { isCanvas } from "../paths";

/** What a page says: a note as it is written, a canvas's cards, group labels and links. */
export function pageText(path: string, raw: string): string {
  if (!isCanvas(path)) return raw;
  const nodes = parseCanvas(raw)?.nodes ?? [];
  return nodes
    .map((n) => (n.type === "text" ? n.text : n.type === "group" ? n.label : n.type === "link" ? n.url : ""))
    .filter(Boolean)
    .join("\n\n");
}
