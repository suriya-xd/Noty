import fs from "node:fs";
import path from "node:path";
import type { RoughNoteFile } from "../src/platform/types";
import { INBOX_DIR, inboxPath, parseRoughNote, serializeRoughNote } from "../src/rough-notes/roughNotes";
import { vaultRelative } from "./files";
import { git, safeBranch } from "./git";
import { loadHeld } from "./held";

// Rough notes (src-tauri/src/rough_notes.rs): a local inbox per workspace that never syncs.

const INBOX_EXCLUDE = `/${INBOX_DIR}/`;

export function ensureInboxExcluded(cwd: string): void {
  const gitDir = path.join(cwd, ".git");
  if (!fs.existsSync(gitDir)) return;
  const file = path.join(gitDir, "info", "exclude");
  let text = "";
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch {}
  if (text.split(/\r?\n/).some((l) => l.trim() === INBOX_EXCLUDE)) return;
  if (text && !text.endsWith("\n")) text += "\n";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${text}# Noetic: rough notes stay on this device\n${INBOX_EXCLUDE}\n`);
}

export function listRoughNotes(cwd: string, workspace: string): RoughNoteFile[] {
  ensureInboxExcluded(cwd);
  const dir = path.join(cwd, inboxPath(workspace));
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".md"))
    .sort()
    .map((n) => {
      const full = path.join(dir, n);
      return {
        path: path.relative(cwd, full).split(path.sep).join("/"),
        content: fs.readFileSync(full, "utf-8"),
        modified_ms: Math.round(fs.statSync(full).mtimeMs),
      };
    });
}

/** After a sync: deletes filed rough notes whose changes are in the cloud as they are here. */
export async function cleanUpRoughNotes(cwd: string, workspace: string): Promise<void> {
  const held = loadHeld(cwd, safeBranch(workspace));
  const blob = async (ref: string, p: string) => (await git(["rev-parse", "--verify", "-q", `${ref}:${p}`], cwd).catch(() => ({ stdout: "" }))).stdout.trim();
  for (const note of listRoughNotes(cwd, workspace)) {
    const rough = parseRoughNote(note.path, note.content, note.modified_ms);
    if (rough.status !== "filed") continue;
    const { changed } = rough;
    let missing = false;
    let uploaded = changed.length > 0;
    for (const p of changed) {
      let rel: string;
      try {
        rel = vaultRelative(cwd, p);
      } catch {
        missing = true;
        continue;
      }
      if (!fs.existsSync(path.join(cwd, rel))) {
        missing = true;
        continue;
      }
      const { stdout } = await git(["status", "--porcelain", "--", rel], cwd);
      const head = await blob("HEAD", rel);
      if (held[rel] || stdout.trim() || !head || head !== (await blob(`origin/${safeBranch(workspace)}`, rel))) uploaded = false;
    }
    const full = path.join(cwd, note.path);
    if (!missing && uploaded) {
      fs.rmSync(full, { force: true });
      continue;
    }
    const flag = missing ? "missing" : undefined;
    if (rough.flag !== flag) fs.writeFileSync(full, serializeRoughNote({ ...rough, flag }));
  }
}
