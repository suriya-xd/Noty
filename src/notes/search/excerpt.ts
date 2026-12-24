import { stripMarkdownMarkers } from "../../canvas/plainText";
import { bestPassage, matchesIn } from "./textSearch";
import type { Range } from "./textSearch";

export interface Excerpt {
  text: string;
  /** Offsets in `text`. */
  matches: Range[];
}

const BEFORE_MATCH = 50;
const MAX_CHARS = 160;

/** The passage of a text that fits the query best, short and without Markdown; null when none does. */
export function excerptOf(text: string, query: string): Excerpt | null {
  const best = bestPassage(text, query);
  if (!best) return null;
  const lines = text.slice(best.from, best.to).split("\n");
  const joined = (list: string[]) => list.map((l) => l.trim()).filter(Boolean).join(" ");
  let shown = joined(lines.map(stripMarkdownMarkers));
  // The match can be in what was taken out, such as a link's address.
  if (!matchesIn(shown, query).length) shown = joined(lines);
  const first = matchesIn(shown, query)[0];

  let from = 0;
  if (shown.length > MAX_CHARS && first.from > BEFORE_MATCH) {
    const space = shown.indexOf(" ", first.from - BEFORE_MATCH);
    from = space >= 0 && space < first.from ? space + 1 : first.from;
  }
  let to = shown.length;
  if (to - from > MAX_CHARS) {
    const space = shown.lastIndexOf(" ", from + MAX_CHARS);
    to = space > first.to ? space : Math.max(from + MAX_CHARS, first.to);
  }
  const cut = `${from > 0 ? "…" : ""}${shown.slice(from, to)}${to < shown.length ? "…" : ""}`;
  return { text: cut, matches: matchesIn(cut, query) };
}
