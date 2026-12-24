import { RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import type { EditorState, Extension, TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { bestPassage, matchesIn } from "../notes/search/textSearch";
import type { Range } from "../notes/search/textSearch";
import { tableAt } from "./markdownTables";

/**
 * Find in the open note: every match is highlighted and one is current. It starts in the passage
 * that fits best (BM25), and steps through the note from top to bottom. The find bar (FindBar)
 * is drawn by the editor.
 */
export interface FindState {
  query: string;
  matches: Range[];
  /** Index of the current match; -1 when there is none. */
  current: number;
}

const NOTHING: FindState = { query: "", matches: [], current: -1 };

const setFind = StateEffect.define<FindState>();

const highlight = {
  match: Decoration.mark({ class: "cm-find-match" }),
  current: Decoration.mark({ class: "cm-find-match cm-find-current" }),
};

function highlights({ matches, current }: FindState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  matches.forEach((m, i) => builder.add(m.from, m.to, i === current ? highlight.current : highlight.match));
  return builder.finish();
}

/** The first match from `pos` on, or the first of all. */
function matchFrom(matches: Range[], pos: number): number {
  if (!matches.length) return -1;
  return Math.max(0, matches.findIndex((m) => m.from >= pos));
}

export const findField = StateField.define<FindState>({
  create: () => NOTHING,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFind)) return e.value;
    if (!tr.docChanged || !value.query) return value;
    const matches = matchesIn(tr.state.doc.toString(), value.query);
    const old = value.matches[value.current];
    return { query: value.query, matches, current: matchFrom(matches, old ? tr.changes.mapPos(old.from, 1) : 0) };
  },
  provide: (f) => EditorView.decorations.compute([f], (state) => highlights(state.field(f))),
});

/** Makes a match current: brings it to the middle of the page and selects it. */
function show(state: EditorState, find: FindState): TransactionSpec {
  const match = find.matches[find.current];
  if (!match) return { effects: setFind.of(find) };
  return {
    effects: [setFind.of(find), EditorView.scrollIntoView(match.from, { y: "center" })],
    // The line with the selection shows its Markdown, so a match in a link's address can be seen.
    // A table is always drawn as a table: its cell is marked instead.
    selection: tableAt(state, match.from) ? undefined : { anchor: match.from, head: match.to },
  };
}

/** Finds a query, starting in the passage that fits it best, or at `near`. "" ends find. */
export function findSpec(state: EditorState, query: string, near?: number): TransactionSpec {
  const text = state.doc.toString();
  const matches = matchesIn(text, query);
  if (!matches.length) return { effects: setFind.of({ query, matches, current: -1 }) };
  return show(state, { query, matches, current: matchFrom(matches, near ?? bestPassage(text, query)?.from ?? 0) });
}

/** Goes to the next match down the page, or up, round the ends; null without matches. */
export function stepSpec(state: EditorState, by: 1 | -1): TransactionSpec | null {
  const find = state.field(findField);
  const count = find.matches.length;
  if (!count) return null;
  return show(state, { ...find, current: (find.current + by + count) % count });
}

/** Where a place in a note is after its text was replaced by another version, as a sync does. */
export function samePlace(before: string, after: string, pos: number): number {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start++;
  if (pos < start) return pos;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return before.length - pos <= end ? after.length - (before.length - pos) : start;
}

/** Highlights cannot reach into a table, which is a widget, so its cells with a match are marked. */
const tableCells = ViewPlugin.fromClass(
  class {
    /** The current match still has to be scrolled to, once its cell is drawn. */
    toReveal = false;
    marked: HTMLElement[] = [];

    update(update: ViewUpdate) {
      const asked = update.transactions.some((tr) => tr.effects.some((e) => e.is(setFind)));
      if (asked) this.toReveal = true;
      if (asked || ((update.docChanged || update.viewportChanged) && update.state.field(findField).query)) {
        update.view.requestMeasure({ key: this, read: () => null, write: (_, view) => this.mark(view) });
      }
    }

    mark(view: EditorView) {
      for (const el of this.marked) el.classList.remove("cm-find-match", "cm-find-current");
      this.marked = [];
      const { matches, current } = view.state.field(findField);
      if (!matches.length) return;
      const blocks = new Map<number, HTMLElement>();
      for (const el of view.contentDOM.querySelectorAll<HTMLElement>(".cm-md-table-block")) blocks.set(view.posAtDOM(el), el);
      let currentCell: HTMLElement | null = null;
      if (blocks.size) {
        matches.forEach((match, i) => {
          const at = tableAt(view.state, match.from);
          if (!at?.cell) return;
          const el = blocks.get(at.from)?.querySelector<HTMLElement>(`[data-row="${at.cell.row}"][data-col="${at.cell.col}"]`);
          if (!el) return;
          el.classList.add("cm-find-match");
          this.marked.push(el);
          if (i === current) currentCell = el;
        });
      }
      (currentCell as HTMLElement | null)?.classList.add("cm-find-current");
      if (!this.toReveal) return;
      // Outside a table the editor has scrolled to it already.
      if (currentCell) (currentCell as HTMLElement).scrollIntoView({ block: "center", inline: "nearest" });
      if (currentCell || !matches[current] || !tableAt(view.state, matches[current].from)) this.toReveal = false;
    }
  }
);

export function findInNote(): Extension {
  return [findField, tableCells];
}
