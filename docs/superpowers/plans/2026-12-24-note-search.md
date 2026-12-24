# Note Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One BM25 search over note names and text that opens a note at its best passage, with find in note already filled in.

**Architecture:** Pure text functions (words, matches, BM25, passages) sit under both features. A `NoteIndex` holds every page's text and is fed by the reads that already feed `linkIndex`. Find in note is a CodeMirror state field plus a bar drawn by `Editor`, so all three layouts share it; each layout adds its own entry point and results list.

**Tech Stack:** TypeScript, React 19, CodeMirror 6, Tailwind 4, `tsx --test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-note-search-design.md`

## Global Constraints

- Ignores case; matches the beginnings of words ("conf" finds "conflict"). No typo correction, search by meaning or replace.
- Notes with more of the query's words rank higher; name matches are weighted higher than text.
- Find: "3 of 12"; starts at the best passage, then next/previous follow the page and wrap round.
- No added file access, and searching never changes a note.
- Canvases appear in the main search by their text but have no find. Inbox rough notes are not searched.
- Cmd/Ctrl+F finds in the open note; Cmd/Ctrl+Shift+F opens the main search on desktop; Esc or Back closes find.
- Comments and copy follow the repo's style: plain sentences, no jargon.

## Review Focus

1. "don't" must be one word: split at the apostrophe, its "t" would light up every word starting with t. (Task 1)
2. Accents and scripts without spaces: "cafe" finds "Café"; "会議" finds "明日の会議". (Task 1)
3. A result that matched by name only opens the note plainly, not with "No matches". (Task 4)
4. Typing, or a sync, while find is open: highlights follow the text, and the page never jumps back to the first match. (Tasks 3, 4)
5. Matches in tables and hidden link addresses, which the editor doesn't draw as plain text, must still be visible when stepped to. (Task 3)

---

### Task 1: Words, matches and ranking

**Files:** Create `src/notes/search/textSearch.ts`; Test `tests/text-search.test.ts` (uses `eq` from `tests/check.ts`)

**Interfaces — Produces:**

```ts
export interface Range { from: number; to: number }            // offsets in the text given
export interface Word extends Range { word: string }           // folded: lower case, no accents, ’ → '
export function wordsIn(text: string): Word[]
export function queryWords(query: string): string[]            // folded, no duplicates
/** 1 for the same word, 0.6 for its beginning, else 0. */
export function wordMatch(wanted: string, word: string): number
/** Matches in order; neighbours on one line with no unmatched word between become one. */
export function matchesIn(text: string, query: string): Range[]
export interface Countable { length: number; counts(wanted: string): number }
/** Best first; only documents matching something. More query words first, then BM25 (k1 1.2, b 0.75). */
export function rank<T extends Countable>(docs: T[], wanted: string[]): { doc: T; score: number }[]
/** Paragraphs (split at blank lines), those over 400 characters split again at line ends. */
export function passagesIn(text: string): Range[]
/** The best ranked passage; the earlier one on a tie. */
export function bestPassage(text: string, query: string): Range | null
```

Words are `[\p{L}\p{N}\p{M}]+` joined by inner apostrophes; each Han, Hiragana or Katakana character is a word of its own. Fold each word separately, so offsets always refer to the original text. IDF is `ln(1 + (N - n + 0.5) / (n + 0.5))`, with `n` the documents matching that query word.

- [ ] **Step 1: Write the failing tests**

```ts
const found = (t: string, q: string) => matchesIn(t, q).map((r) => t.slice(r.from, r.to));
eq("beginnings of words, any case", found("Conflict, reconfirm, CONF", "conf"), ["Conflict", "CONF"]);
eq("neighbours are one match", found("a sync conflict, then sync", "sync conflict"), ["sync conflict", "sync"]);
eq("not across lines", found("sync\nconflict", "sync conflict"), ["sync", "conflict"]);
eq("apostrophes stay inside a word", found("don’t take two", "don't"), ["don’t"]);
eq("accents", found("Un Café noir", "cafe"), ["Café"]);
eq("no spaces between words", found("明日の会議です", "会議"), ["会議"]);
eq("nothing to look for", matchesIn("text", " ** "), []);

const best = (t: string, q: string) => { const p = bestPassage(t, q); return p && t.slice(p.from, p.to); };
eq("the passage with more of the words", best("sync sync sync\n\nother\n\nsync conflict", "sync conflict"), "sync conflict");
eq("earlier on a tie", bestPassage("same\n\nsame", "same"), { from: 0, to: 4 });
eq("no match", bestPassage("text", "zebra"), null);
eq("long paragraphs are split", passagesIn(`${"word ".repeat(60)}\n${"word ".repeat(60)}`).length, 2);
```

Also for `rank`, with documents built from `wordsIn`: a rarer word outweighs a common one; a shorter document wins on equal counts; an exact word beats a longer word starting with it.

- [ ] **Step 2:** `npm test -- text-search` → fails, module not found
- [ ] **Step 3:** Implement the functions above
- [ ] **Step 4:** `npm test -- text-search` → pass; `npx tsc --noEmit` → clean
- [ ] **Step 5:** Commit `feat: rank text with BM25`

### Task 2: The notes index

**Files:** Create `src/notes/search/noteIndex.ts`, `src/notes/search/pageText.ts`, `src/notes/search/useSearch.ts`, `src/notes/readPages.ts`; Modify `src/notes/useNotes.ts`, `src/editor/Editor.tsx`; Test `tests/note-index.test.ts`

**Interfaces — Consumes:** Task 1. **Produces:**

```ts
// pageText.ts: a note's text as is; a canvas's text cards, group labels and link addresses
// (via parseCanvas), a blank line between each; "" when it can't be read
export function pageText(path: string, raw: string): string
// noteIndex.ts
export interface NoteHit { path: string; passage: { text: string; matches: Range[] } | null } // null: name only
export class NoteIndex {
  version: number;
  setPages(pages: string[]): void;                              // forgets pages no longer listed
  setTexts(texts: Iterable<readonly [path: string, raw: string]>): void;
  search(query: string, limit?: number): NoteHit[];             // default 50
  subscribe(listener: () => void): () => void;
}
export const noteIndex: NoteIndex
// readPages.ts: the one way page text reaches both linkIndex and noteIndex
export function pagesListed(pages: string[]): void
export function pagesRead(texts: Iterable<readonly [path: string, raw: string]>): void
// useSearch.ts
export function useSearch(query: string, listed: VaultEntry[]): { folders: string[]; notes: NoteHit[] }
```

- A document's count for a word is 4 × title + 1 × folder path + text.
- `setTexts` only stores the text; its words are counted at the next `search`, so typing stays cheap.
- A title containing the whole query mid-word is also a hit, after the ranked ones: name search finds those today.
- `passage.text` is the best passage with `stripMarkdownMarkers` applied per line and lines joined by a space, cut to about 160 characters around the first match at word boundaries with "…" where cut. If stripping removed the match (a link address), use the raw passage.
- `useSearch` defers the query (`useDeferredValue`), follows `version`, drops hits not in `listed` (the assets folder), and returns up to 6 folders by name, as `SearchPage` does now.

- [ ] **Step 1: Write the failing tests** for: a name match ranks above a text match; both words rank above one repeated word; a folder name matches; new text replaces old for the same path; an unlisted page is gone; a page listed but not read is found by name with `passage: null`; "flict" finds "Conflict.md" by name; the passage for `"## Plan\n\n**sync** the [notes](https://x.com)"` and "sync" is `sync the notes` with match `{ from: 0, to: 4 }`; "x.com" gives a passage with a match; a canvas is found by its card text; a broken canvas is found by name only
- [ ] **Step 2:** `npm test -- note-index` → fails
- [ ] **Step 3:** Implement; replace every `linkIndex.setPages`/`setTexts` call in `useNotes.ts` and `Editor.tsx` with `pagesListed`/`pagesRead`
- [ ] **Step 4:** `npm test` and `npx tsc --noEmit` → pass; `grep -rn "linkIndex.set" src` shows only `readPages.ts`
- [ ] **Step 5:** Commit `feat: index note text for search`

### Task 3: Find in the open note

**Files:** Create `src/editor/findInNote.ts`, `src/editor/FindBar.tsx`; Modify `src/editor/Editor.tsx`, `src/editor/EditorHeader.tsx`, `src/editor/markdownTables.ts`, `src/shells/phone/NoteScreen.tsx`, `src/shells/tablet/TabletPage.tsx`, `src/index.css`; Test `tests/find-in-note.test.ts`

**Interfaces — Consumes:** `matchesIn`, `bestPassage`. **Produces:**

```ts
// findInNote.ts
export interface FindState { query: string; matches: Range[]; current: number }   // current -1: none
export const findField: StateField<FindState>
export function findInNote(): Extension                                            // field, highlights, table cells
export function findSpec(state: EditorState, query: string): TransactionSpec       // lands in the best passage
export function stepSpec(state: EditorState, by: 1 | -1): TransactionSpec | null   // wraps; null without matches
// EditorHandle gains
openFind: () => void
// FindBar props
{ query: string; count: number; current: number; touch: boolean; focusRequest: number;
  onQuery(q: string): void; onStep(by: 1 | -1): void; onClose(): void }
```

- `findSpec` and `stepSpec` select the match and scroll it to the centre without focusing the editor. Selecting it makes the live preview show that line's Markdown, so a match in a hidden link address becomes visible.
- Tables are drawn as widgets, so a match in one isn't selected. Instead a view plugin marks its cell (`data-row`, `data-col`) with the same classes and scrolls the current cell into view. Export `findTables`'s cell positions as needed.
- When the document changes, matches are found again; `current` becomes the first match at or after the old one's mapped position, with no scrolling.
- Classes `cm-find-match` and `cm-find-current`, coloured in `index.css` with the theme's amber.
- `FindBar` sits above the text in `Editor`: input, "3 of 12" (or "No matches"), previous, next, close, with `data-find-bar` on its root. Touch buttons are 44px. Enter is next, Shift+Enter previous, Esc closes and focuses the editor on desktop.
- Cmd/Ctrl+F is a window listener in `Editor` (focus is often outside the text), ignored when `defaultPrevented` or Shift is held. A selection on one line fills the box; opening again focuses it and selects its text.
- `useBackLayer(chrome === "minimal" && findOpen, closeFind)`. Opening a different note closes find.
- The phone's swipe back is refused while a `[data-find-bar]` is on the screen: Back would only close find and leave the swiped note off the screen.
- Entry points: a Search button in `EditorHeader`, "Find in note" first in the phone's note menu, a Search button in the tablet's toolbar.

- [ ] **Step 1: Write the failing tests** (`EditorState` only, no DOM): `findSpec` lands on the match in the best passage, not the first in the note; `stepSpec` goes in page order, wraps both ways, and returns null without matches; inserting text above keeps the same match current with moved offsets; deleting the current match moves to the next one; the edit's transaction asks for no scrolling; an empty query has no matches; a match in a table leaves the selection alone
- [ ] **Step 2:** `npm test -- find-in-note` → fails
- [ ] **Step 3:** Implement `findInNote.ts`; run the test → pass
- [ ] **Step 4:** Implement `FindBar`, the `Editor` wiring and the three entry points; `npx tsc --noEmit` → clean
- [ ] **Step 5:** In `npm run dev`, check on a scratch note: Cmd+F, stepping, a match in a table cell, one in a link address, typing in the note while find is open, Esc
- [ ] **Step 6:** Commit `feat: find in the open note`

### Task 4: Main search on desktop, opening at the match

**Files:** Create `src/ui/MatchedText.tsx`, `src/shells/desktop/SearchPalette.tsx`; Modify `src/notes/useNotes.ts`, `src/editor/NotePage.tsx`, `src/editor/Editor.tsx`, `src/shells/desktop/DesktopShell.tsx`, `src/shells/desktop/Dashboard.tsx`

**Interfaces — Consumes:** `useSearch`, `NoteHit`, `findSpec`. **Produces:**

```ts
interface OpenFileOptions { newTab?: boolean; find?: string }
// on Notes; a new object on each ask, null once used
findRequest: { path: string; query: string } | null
findRequestUsed: () => void
// MatchedText.tsx: text with its matches in <mark>
export const MatchedText: FC<{ text: string; matches: Range[] }>
/** What opening a hit asks for: find only when the text matched. Put in useSearch.ts. */
export function openOptions(hit: NoteHit, query: string): OpenFileOptions
```

- `openNote` sets `findRequest` together with the path; without `find` it sets null. A canvas ignores it.
- `Editor` runs the request in an effect once its view for that path exists, opens find without focusing the box, then calls `findRequestUsed`. That way a sync that rebuilds the editor doesn't repeat the jump, and on touch the note's Back layer is added before find's.
- Palette: a centred dialog; box, folders (shown in the sidebar when chosen), then notes with title, folder and passage. Up/Down move, Enter opens, Shift+Enter or Shift+click opens in a new tab, Esc or a click outside closes. Empty text: "Nothing found for “…”".
- `DesktopShell` owns the open state and the Cmd/Ctrl+Shift+F listener. The dashboard's filter box becomes a button, "Search notes" with the shortcut shown, that opens the palette; the `wanted` filtering goes.

- [ ] **Step 1:** Add failing tests to `tests/note-index.test.ts`: `openOptions` gives `{ find: "sync" }` for a hit with a passage and `{}` for a name-only hit
- [ ] **Step 2:** Implement; `npm test` and `npx tsc --noEmit` → pass
- [ ] **Step 3:** In `npm run dev`, check: open a result from the dashboard and from another note; choose a result in the note already open; a name-only result; a canvas result; new typing is found straight away
- [ ] **Step 4:** Commit `feat: search note text from anywhere on desktop`

### Task 5: Main search on phone and tablet

**Files:** Create `src/shells/tablet/TabletSearch.tsx`; Modify `src/shells/phone/SearchPage.tsx`, `src/shells/phone/NotesTab.tsx`, `src/shells/phone/usePhoneNavigation.ts`, `src/shells/tablet/TabletList.tsx`, `src/shells/tablet/TabletShell.tsx`

**Interfaces — Consumes:** `useSearch`, `openOptions`, `MatchedText`. **Produces:** `nav.openFile(path, options?: OpenFileOptions)` on the phone; `openFile(path, options?)` in `TabletShell`.

- Phone: `SearchPage` keeps its look, uses `useSearch`, and adds two lines of passage under a note's title and folder. Placeholder "Search notes"; empty text "Search looks at names and at the text of your notes."
- Tablet: a 44px search box at the top of the index, in Home and Notes but not Inbox. While it holds text, `TabletSearch` replaces the rows, with folders first. The query lives in `TabletShell`; opening a folder or changing section clears it, opening a note keeps it. Back clears it.

- [ ] **Step 1:** Implement; `npm test` and `npx tsc --noEmit` → pass
- [ ] **Step 2:** In `npm run dev` at phone and tablet sizes, check: result → passage highlighted with no keyboard; Back closes find, Back again returns to the results; the swipe back is refused with find open and works after; tablet portrait drawer closes on opening a result
- [ ] **Step 3:** Commit `feat: search note text on phone and tablet`

### Task 6: Write it down

**Files:** Modify `SPEC.md`, `README.md`

- [ ] **Step 1:** Add a "Search" section to `SPEC.md` with the rules under Global Constraints and in Tasks 2 and 4; add search and its shortcuts to the README's features
- [ ] **Step 2:** `npm run build` and `npm test` → pass
- [ ] **Step 3:** Commit `docs: describe search`
