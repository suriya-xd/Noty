import fs from "node:fs";
import path from "node:path";
import type { ConflictFile } from "../src/platform/types";
import { readDisk } from "./files";
import { git, refExists } from "./git";

/** Held notes, in the same file as the app's backend: `.git/noetic/held-<workspace>.json`. */
type HeldNote = { waiting: "conflict" | "update"; base: string | null; local?: string | null };

function heldFile(cwd: string, workspace: string): string {
  return path.join(cwd, ".git", "noetic", `held-${workspace}.json`);
}

export function loadHeld(cwd: string, workspace: string): Record<string, HeldNote> {
  try {
    return JSON.parse(fs.readFileSync(heldFile(cwd, workspace), "utf-8"));
  } catch {
    return {};
  }
}

export function saveHeld(cwd: string, workspace: string, held: Record<string, HeldNote>): void {
  const file = heldFile(cwd, workspace);
  if (Object.keys(held).length === 0) return fs.rmSync(file, { force: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(held, null, 2));
}

/** A saved version of a note (`HEAD:a.md`, or `:2:a.md` during a merge); null when there is none. */
export const savedText = async (cwd: string, version: string): Promise<string | null> =>
  (await refExists(cwd, version)) ? (await git(["show", version], cwd)).stdout : null;

export const headText = (cwd: string, p: string) => savedText(cwd, `HEAD:${p}`);

export async function headId(cwd: string, p: string): Promise<string> {
  try {
    return (await git(["rev-parse", `HEAD:${p}`], cwd)).stdout.trim();
  } catch {
    return "";
  }
}

/** Lets go of conflicts where both versions have become the same. */
export async function settleHeld(cwd: string, workspace: string): Promise<void> {
  const held = loadHeld(cwd, workspace);
  for (const p of Object.keys(held)) {
    if (readDisk(cwd, p) === (await headText(cwd, p))) delete held[p];
  }
  saveHeld(cwd, workspace, held);
}

export async function conflictFiles(cwd: string, workspace: string): Promise<ConflictFile[]> {
  const held = loadHeld(cwd, workspace);
  const out: ConflictFile[] = [];
  for (const [p, note] of Object.entries(held)) {
    if (note.waiting !== "conflict") continue;
    const local = readDisk(cwd, p);
    const remote = await headText(cwd, p);
    out.push({
      path: p,
      base_content: note.base ?? "",
      local_content: local ?? "",
      remote_content: remote ?? "",
      local_deleted: local === null,
      remote_deleted: remote === null,
      remote_id: await headId(cwd, p),
    });
  }
  return out;
}
