# Search across and inside notes

Status: approved 2026-12-24.

## Why

You often remember what you wrote, but not where. One search should lead from "which note was that
in?" to the exact spot in it.

Today the phone searches names and folder paths only, the desktop dashboard filters top-level names
only, the tablet has no search, and no layout can find text inside a note.

## Goals

- **Main search** covers note names and text, ranked by BM25, name matches weighted higher. Each
  result shows its best passage with the matching words highlighted. Matching folders still appear.
- **Find in note** highlights every match, starts at the passage BM25 ranks best, and next/previous
  then follow the page from top to bottom, with a count ("3 of 12").
- **Connected:** opening a main search result opens the note at its best passage, with find open and
  filled in with the same words.
- **Matching** ignores case and matches the beginnings of words as you type ("conf" finds
  "conflict"). Notes with more of the words rank higher.
- **Always current:** new typing is searchable immediately.
- Works offline, on desktop, phone and tablet.

## Where

- Desktop: main search replaces the dashboard's "Filter top hierarchy" box and opens from anywhere
  with Cmd/Ctrl+Shift+F. Cmd/Ctrl+F finds in the open note.
- Phone: the existing search box and page. A search button in the open note.
- Tablet: a new search box, and a search button in the open note.
- Esc or Back closes find.

## Non-goals

- Typo correction, search by meaning, replace.
- Jumping to the matching card in a canvas. Canvases do appear in the main search, by their text.
- Rough notes in the inbox.

## Constraints

- The app already reads every page at start-up, and again when it changes, for the links index. Search
  is fed from the same reads; it adds no file access.
- Notes are never changed by searching; highlights are drawn only.

## Approaches

1. **A small BM25 index in the page's own code, fed by the existing reads (chosen).** One
   implementation serves the main search, the passages and find in note, on every platform and in the
   browser dev server. Costs memory for the text of the notes.
2. **An index in the Rust side (for example Tantivy or SQLite FTS5).** Scales further, but adds a
   dependency, does not run under the dev server, and would lag behind unsaved typing.
3. **A ready-made JavaScript search library.** Less code to write, but passages and in-note ranking
   would still be ours to build.

For moving inside a note, a ranked list of passages was considered and dropped: it covers the page and
jumps around. Page order starting from the best passage feels like normal find.

## Left to the builder

Tokenizing, BM25 constants, passage size, exact styling within each layout's existing look.
