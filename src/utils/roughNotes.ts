/**
 * Rough notes: quick captures kept in a local inbox that never syncs, then filed into the notes.
 *
 * A rough note is a Markdown file at `.noetic/inbox/<workspace>/<timestamp>.md` with a small
 * frontmatter. The backend lists the inbox and, after a sync, deletes filed rough notes whose
 * changes reached the cloud (src-tauri/src/rough_notes.rs). Everything else is here: pure
 * functions, no UI or filesystem.
 *
 * Frontmatter fields, one `key: value` per line:
 * - status: pending | filed
 * - created: when it was captured (ISO, local time)
 * - filed_at, target, action: when, where and how it was filed
 * - changed: JSON list of the notes filing changed (the backend reads this one)
 * - undo: JSON record of how to take the filing back (see `UndoRecord`)
 * - flag: "missing" when a changed note was renamed or deleted before it was uploaded
 */

import { fileNameFromTitle } from "./noteTitle";

export const INBOX_DIR = ".noetic/inbox";

export type RoughStatus = "pending" | "filed";
export type FilingAction = "standalone" | "append" | "link";

/** How to take a filing back before it is synced. */
export interface UndoRecord {
  /** Notes filing created: deleted again. */
  created?: string[];
  /** Text appended to the end of a note: `block` is removed, and the note's old ending put back. */
  appended?: { path: string; block: string; tail: string };
}

export interface RoughNote {
  /** Relative to the notes folder. */
  path: string;
  status: RoughStatus;
  created: string;
  filedAt?: string;
  target?: string;
  action?: FilingAction;
  changed: string[];
  undo?: UndoRecord;
  flag?: string;
  body: string;
  modifiedMs: number;
}

/** The inbox folder name for a workspace. Must match `inbox_folder` in rough_notes.rs. */
export function inboxFolder(workspace: string): string {
  const cleaned = workspace.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+|\.+$/g, "");
  return cleaned || "_local";
}

export function inboxPath(workspace: string): string {
  return `${INBOX_DIR}/${inboxFolder(workspace)}`;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Local time as `2026-12-10T14:32:05`. */
export function localIso(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes()
  )}:${pad(date.getSeconds())}`;
}

/** Local time as `2026-12-10 14:32`, for the line above appended text. */
export function stampOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Where a new rough note goes; the name is its capture time, so the inbox sorts oldest first. */
export function newRoughNotePath(workspace: string, date: Date): string {
  const name = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(
    date.getMinutes()
  )}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`;
  return `${inboxPath(workspace)}/${name}.md`;
}

export function newRoughNote(workspace: string, date: Date, body = ""): RoughNote {
  return {
    path: newRoughNotePath(workspace, date),
    status: "pending",
    created: localIso(date),
    changed: [],
    body,
    modifiedMs: date.getTime(),
  };
}

export function parseRoughNote(path: string, content: string, modifiedMs = 0): RoughNote {
  const text = content.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  const fields = new Map<string, string>();
  if (match) {
    for (const line of match[1].split("\n")) {
      const i = line.indexOf(":");
      if (i > 0) fields.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
    }
  }
  const json = <T,>(v: string | undefined, fallback: T): T => {
    if (!v) return fallback;
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  };
  const action = fields.get("action");
  return {
    path,
    status: fields.get("status") === "filed" ? "filed" : "pending",
    created: fields.get("created") ?? "",
    filedAt: fields.get("filed_at") || undefined,
    target: fields.get("target") || undefined,
    action: action === "standalone" || action === "append" || action === "link" ? action : undefined,
    changed: json<string[]>(fields.get("changed"), []),
    undo: json<UndoRecord | undefined>(fields.get("undo"), undefined),
    flag: fields.get("flag") || undefined,
    body: match ? text.slice(match[0].length) : text,
    modifiedMs,
  };
}

export function serializeRoughNote(note: RoughNote): string {
  const lines = [`status: ${note.status}`, `created: ${note.created}`];
  if (note.status === "filed") {
    if (note.filedAt) lines.push(`filed_at: ${note.filedAt}`);
    if (note.target) lines.push(`target: ${note.target}`);
    if (note.action) lines.push(`action: ${note.action}`);
    lines.push(`changed: ${JSON.stringify(note.changed)}`);
    if (note.undo) lines.push(`undo: ${JSON.stringify(note.undo)}`);
    if (note.flag) lines.push(`flag: ${note.flag}`);
  }
  return `---\n${lines.join("\n")}\n---\n${note.body}`;
}

/** Back to pending, with everything about the filing forgotten. */
export function unfiled(note: RoughNote): RoughNote {
  return { ...note, status: "pending", filedAt: undefined, target: undefined, action: undefined, changed: [], undo: undefined, flag: undefined };
}

// ---------------------------------------------------------------------------
// Fixed formatting: whitespace is tidied and loose lines that read as a list become bullets.
// The words are never changed: only spaces, blank lines and bullet markers are.
// ---------------------------------------------------------------------------

const LIST_LINE = /^\s*([-*+•‣◦–]|\d+[.)])\s+/;
const STRUCTURE_LINE = /^\s*(#{1,6}\s|>|\||```|~~~|- \[[ xX]\]\s)/;
/** A line short enough to read as a list item, rather than a sentence of prose. */
const MAX_ITEM_LENGTH = 60;

function isItemLike(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > MAX_ITEM_LENGTH) return false;
  if (STRUCTURE_LINE.test(t)) return false;
  // Ending a line mid-sentence ("and", ",") means the lines run on: that's a wrapped paragraph.
  if (/[,;]$/.test(t) || /\b(and|or|the|a|an|to|of|with|but)$/i.test(t)) return false;
  return true;
}

/** Tidies one paragraph (consecutive non-blank lines outside code). */
function formatParagraph(lines: string[]): string[] {
  const trimmed = lines.map((l) => l.replace(/[ \t]+$/, ""));
  // Bullets written with other characters become "-" bullets; the text after them is untouched.
  const normalised = trimmed.map((l) => l.replace(/^(\s*)[*+•‣◦–](\s+)/, "$1- "));
  if (normalised.some((l) => LIST_LINE.test(l) || STRUCTURE_LINE.test(l.trim()))) {
    return normalised;
  }
  // "Groceries:" then short lines: the first line is a lead-in, the rest a list.
  const lead = normalised.length >= 3 && /:$/.test(normalised[0].trim()) ? 1 : 0;
  const items = normalised.slice(lead);
  if (items.length >= 2 && items.every(isItemLike)) {
    return [...normalised.slice(0, lead).map((l) => l.trim()), ...items.map((l) => `- ${l.trim()}`)];
  }
  return normalised.map((l) => l.replace(/^[ \t]+(?=\S)/, (m) => (m.length >= 4 ? m : "")));
}

export function formatRoughContent(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").replace(/ /g, " ").split("\n");
  const out: string[] = [];
  let paragraph: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    if (paragraph.length) {
      if (out.length && out[out.length - 1] !== "") out.push("");
      out.push(...formatParagraph(paragraph));
      paragraph = [];
    }
  };
  for (const line of lines) {
    const fenceMark = /^\s*(```|~~~)/.exec(line)?.[1];
    if (fence) {
      out.push(line);
      if (fenceMark === fence) fence = null;
      continue;
    }
    if (fenceMark) {
      flush();
      if (out.length && out[out.length - 1] !== "") out.push("");
      out.push(line.replace(/[ \t]+$/, ""));
      fence = fenceMark;
      continue;
    }
    if (!line.trim()) {
      flush();
      if (out.length && out[out.length - 1] !== "") out.push("");
      continue;
    }
    paragraph.push(line);
  }
  flush();
  while (out.length && out[out.length - 1] === "") out.pop();
  while (out.length && out[0] === "") out.shift();
  return out.length ? `${out.join("\n")}\n` : "";
}

/** The words of a text, for checking formatting changed none of them. */
export function wordsOf(text: string): string[] {
  return text
    .replace(/^\s*([-*+•‣◦–]|\d+[.)])\s+/gm, "")
    .split(/\s+/)
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// Titles and names
// ---------------------------------------------------------------------------

/** A title from the first line that has words: Markdown markers are left out. */
export function titleFromFirstLine(body: string): string {
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw
      .replace(/^\s*(#{1,6}\s+|>\s*|[-*+•]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")
      .replace(/[*_`~]+/g, "")
      .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
      .trim();
    if (!line || /^(```|~~~|---)/.test(raw.trim())) continue;
    const name = fileNameFromTitle(line.length > 80 ? line.slice(0, 80).replace(/\s+\S*$/, "") : line);
    if (name) return name;
  }
  return "Rough note";
}

const folderOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

/**
 * A path for a new note named `title` in `folder` that no existing file has: " 2", " 3" and so
 * on are added to a name already taken (compared ignoring case, as macOS and Windows do).
 */
export function uniqueNotePath(folder: string, title: string, existing: Iterable<string>): string {
  const taken = new Set([...existing].map((p) => p.replace(/\\/g, "/").toLowerCase()));
  const base = fileNameFromTitle(title) || "Rough note";
  const prefix = folder ? `${folder.replace(/\/+$/, "")}/` : "";
  for (let n = 1; ; n++) {
    const path = `${prefix}${n === 1 ? base : `${base} ${n}`}.md`;
    if (!taken.has(path.toLowerCase())) return path;
  }
}

export function noteNameOf(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/i, "");
}

export { folderOf };

// ---------------------------------------------------------------------------
// Appending and linking
// ---------------------------------------------------------------------------

/** Appends a block at the end of a note. Returns the new text and how to take it back. */
function appendToEnd(note: string, block: string): { text: string; tail: string; block: string } {
  const base = note.replace(/\s+$/, "");
  const tail = note.slice(base.length);
  return { text: base + block, tail, block };
}

/**
 * "Append to X": the content goes at the end, after a divider and the time.
 *
 *     <note>
 *
 *     ---
 *     *2026-12-10 14:32*
 *
 *     <content>
 *
 * The blank line before the divider matters: straight after a line of text, `---` would make
 * that line a heading.
 */
export function appendRoughNote(note: string, content: string, date: Date): { text: string; block: string; tail: string } {
  const body = content.replace(/\s+$/, "");
  const lead = note.trim() ? "\n\n" : "\n";
  return appendToEnd(note, `${lead}---\n*${stampOf(date)}*\n\n${body}\n`);
}

const LINK_ITEM = /^\s*[-*+]\s+\[\[[^\]]+\]\]\s*$/;

/**
 * "Link under X": `- [[Child]]` at the end of the parent. When the parent already ends with a
 * list of links, the new one joins that list.
 */
export function addChildLink(parent: string, childTitle: string): { text: string; block: string; tail: string } {
  const base = parent.replace(/\s+$/, "");
  const lastLine = base.slice(base.lastIndexOf("\n") + 1);
  const lead = !base ? "" : LINK_ITEM.test(lastLine) ? "\n" : "\n\n";
  return appendToEnd(parent, `${lead}- [[${childTitle}]]\n`);
}

/** The text of a child note made by "Link under X": when it was captured, then the content. */
export function childNoteText(created: string, content: string): string {
  return `---\ncreated: ${created}\n---\n${content.replace(/\s+$/, "")}\n`;
}

/**
 * Takes an appended block back off a note. Returns null when it is no longer there as it was
 * added (it was edited since), so nothing else in the note is touched.
 */
export function removeAppended(note: string, block: string, tail: string): string | null {
  const at = note.lastIndexOf(block);
  if (at < 0) return null;
  const before = note.slice(0, at);
  const after = note.slice(at + block.length);
  return after.trim() ? before + after.replace(/^\n+/, "\n\n") : before + tail;
}

// ---------------------------------------------------------------------------
// Append or link
// ---------------------------------------------------------------------------

/** Up to this many characters, a single plain paragraph is appended rather than linked. */
export const APPEND_MAX_CHARS = 280;

/** Append when it's one short paragraph with no headings, lists or code; link anything else. */
export function defaultAction(formatted: string): "append" | "link" {
  const text = formatted.trim();
  if (!text || text.length > APPEND_MAX_CHARS) return "link";
  if (/\n\s*\n/.test(text)) return "link";
  for (const line of text.split("\n")) {
    if (/^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|```|~~~|>|\|)/.test(line) || /^( {4}|\t)/.test(line)) return "link";
  }
  if (/`[^`]+`/.test(text)) return "link";
  return "append";
}

// ---------------------------------------------------------------------------
// The inbox
// ---------------------------------------------------------------------------

/** A rough note's changed notes that are no longer where filing left them. */
export function missingTargets(note: RoughNote, existing: ReadonlySet<string>): string[] {
  return note.changed.filter((p) => !existing.has(p));
}

/** A short preview: the first line with words. */
export function previewOf(body: string): string {
  const line = body
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !/^(```|~~~|---)/.test(l));
  return line ? line.replace(/^#{1,6}\s+/, "") : "Empty rough note";
}

// ---------------------------------------------------------------------------
// Filing and undoing, through the given file operations (paths relative to the notes folder)
// ---------------------------------------------------------------------------

export interface FilingIO {
  /** null when the file doesn't exist. */
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
}

export type FilingChoice =
  | { action: "standalone"; folder: string; title: string }
  | { action: "append"; target: string }
  | { action: "link"; parent: string; title: string };

/**
 * Files a rough note and returns it marked as filed, with what changed and how to undo it.
 * `existing` is every path in the notes folder, for picking a free name.
 */
export async function fileRoughNote(
  note: RoughNote,
  choice: FilingChoice,
  io: FilingIO,
  existing: Iterable<string>,
  now: Date
): Promise<RoughNote> {
  const content = formatRoughContent(note.body);
  const filed = (target: string, changed: string[], undo: UndoRecord): RoughNote => ({
    ...note,
    status: "filed",
    filedAt: localIso(now),
    target,
    action: choice.action,
    changed,
    undo,
    flag: undefined,
  });

  if (choice.action === "standalone") {
    const path = uniqueNotePath(choice.folder, choice.title, existing);
    await io.write(path, content);
    return filed(path, [path], { created: [path] });
  }

  if (choice.action === "append") {
    const current = await io.read(choice.target);
    if (current === null) throw new Error(`"${noteNameOf(choice.target)}" no longer exists.`);
    const { text, block, tail } = appendRoughNote(current, content, now);
    await io.write(choice.target, text);
    return filed(choice.target, [choice.target], { appended: { path: choice.target, block, tail } });
  }

  const parentText = await io.read(choice.parent);
  if (parentText === null) throw new Error(`"${noteNameOf(choice.parent)}" no longer exists.`);
  const child = uniqueNotePath(folderOf(choice.parent), choice.title, existing);
  await io.write(child, childNoteText(note.created, content));
  const { text, block, tail } = addChildLink(parentText, noteNameOf(child));
  await io.write(choice.parent, text);
  return filed(choice.parent, [child, choice.parent], { created: [child], appended: { path: choice.parent, block, tail } });
}

/**
 * Takes a filing back: notes it created are deleted and text it added is removed. Returns the
 * rough note as pending again, and the notes that couldn't be put back as they were (renamed,
 * deleted or edited since), which are left alone.
 */
export async function undoFiling(note: RoughNote, io: FilingIO): Promise<{ note: RoughNote; skipped: string[] }> {
  const skipped: string[] = [];
  for (const path of note.undo?.created ?? []) {
    if ((await io.read(path)) === null) skipped.push(path);
    else await io.remove(path);
  }
  const appended = note.undo?.appended;
  if (appended) {
    const current = await io.read(appended.path);
    const restored = current === null ? null : removeAppended(current, appended.block, appended.tail);
    if (restored === null) skipped.push(appended.path);
    else await io.write(appended.path, restored);
  }
  return { note: unfiled(note), skipped };
}
