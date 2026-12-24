import { EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import { findField, findInNote, findSpec, samePlace, stepSpec } from "../src/editor/findInNote";
import { markdownTables } from "../src/editor/markdownTables";
import { eq } from "./check";

const note = (doc: string) => EditorState.create({ doc, extensions: [findInNote(), markdownTables()] });
const apply = (state: EditorState, spec: TransactionSpec | null) => (spec ? state.update(spec).state : state);
const current = (state: EditorState) => {
  const { matches, current: at } = state.field(findField);
  return at < 0 ? null : [at, matches[at].from, matches.length];
};
const selected = (state: EditorState) => state.sliceDoc(state.selection.main.from, state.selection.main.to);

console.log("\nwhere find starts");
const text = "sync one\n\nsync conflict\n\nconflict two";
const found = apply(note(text), findSpec(note(text), "sync conflict"));
eq("in the best passage", current(found), [1, 10, 3]);
eq("the match is selected", selected(found), "sync conflict");
eq("or from a place asked for", current(apply(note(text), findSpec(note(text), "sync conflict", 20))), [2, 25, 3]);
eq("nothing found", current(apply(note(text), findSpec(note(text), "zebra"))), null);
eq("nothing typed", apply(note(text), findSpec(note(text), "")).field(findField).matches, []);

console.log("\nstepping");
const next = apply(found, stepSpec(found, 1));
eq("next is further down", current(next), [2, 25, 3]);
const wrapped = apply(next, stepSpec(next, 1));
eq("past the last comes the first", current(wrapped), [0, 0, 3]);
eq("before the first comes the last", current(apply(wrapped, stepSpec(wrapped, -1))), [2, 25, 3]);
eq("no matches, no step", stepSpec(note(text), 1), null);

console.log("\ntyping meanwhile");
const above = found.update({ changes: { from: 0, insert: "new " } });
eq("the same match stays current", current(above.state), [1, 14, 3]);
eq("the page is not scrolled", [above.scrollIntoView, above.effects.length], [false, 0]);
eq("a deleted match gives way to the next", current(found.update({ changes: { from: 10, to: 23 } }).state), [1, 12, 2]);
eq("new matches are found", found.update({ changes: { from: 0, insert: "sync " } }).state.field(findField).matches.length, 4);

console.log("\ntables");
const table = "before\n\n| a | b |\n| - | - |\n| c | needle |\n";
const inTable = apply(note(table), findSpec(note(table), "needle"));
eq("found", current(inTable)?.[0], 0);
eq("but not selected", inTable.selection.main.empty, true);

console.log("\nafter a sync rewrote the note");
eq("text added above", samePlace("one sync two", "new one sync two", 4), 8);
eq("text removed above", samePlace("old one sync two", "one sync two", 8), 4);
eq("text changed below", samePlace("one sync two", "one sync two three", 4), 4);
eq("the place itself is gone", samePlace("one sync two", "one", 4), 3);
