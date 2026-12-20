import fs from "node:fs";
import path from "node:path";
import type { VaultEntry } from "../src/platform/types";

/** Folders the notes list leaves out, like the app's (src-tauri/src/fs_engine.rs). */
const IGNORED = new Set(["node_modules", "target", "dist"]);

/** A path from git or a request, refused if it would leave the notes folder. */
export function vaultRelative(cwd: string, p: string): string {
  const full = path.resolve(cwd, p);
  const rel = path.relative(cwd, full);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || rel.split(path.sep)[0] === ".git") {
    throw new Error("That file is outside the notes folder.");
  }
  return rel.split(path.sep).join("/");
}

export function readDisk(cwd: string, p: string): string | null {
  try {
    return fs.readFileSync(path.join(cwd, p), "utf-8");
  } catch {
    return null;
  }
}

export function writeDisk(cwd: string, p: string, text: string | null): void {
  const full = path.join(cwd, vaultRelative(cwd, p));
  if (text === null) return fs.rmSync(full, { force: true });
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text, "utf-8");
}

export function hasNotes(dir: string): boolean {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.name.startsWith(".")) continue;
    if (item.isDirectory() ? hasNotes(path.join(dir, item.name)) : /\.(md|canvas)$/.test(item.name)) return true;
  }
  return false;
}

/** Empty folders aren't part of a save, so they would otherwise follow the user between workspaces. */
export function removeEmptyFolders(dir: string): boolean {
  let empty = true;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory() && item.name !== ".git" && removeEmptyFolders(full)) fs.rmdirSync(full);
    else empty = false;
  }
  return empty;
}

/** A request's path as a full one, refused if it would leave the notes folder. */
export const inVault = (cwd: string, p: unknown) => path.join(cwd, vaultRelative(cwd, String(p ?? "")));

export function listFiles(cwd: string): VaultEntry[] {
  const entries: VaultEntry[] = [];
  const scan = (dir: string, prefix: string) => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      if (item.name.startsWith(".") || IGNORED.has(item.name)) continue;
      const rel = prefix + item.name;
      const full = path.join(dir, item.name);
      const stat = fs.statSync(full, { throwIfNoEntry: false });
      if (!stat) continue;
      entries.push({
        path: rel,
        name: item.name,
        is_directory: item.isDirectory(),
        size_bytes: stat.size,
        modified_ms: stat.mtimeMs,
      });
      if (item.isDirectory()) scan(full, `${rel}/`);
    }
  };
  scan(cwd, "");
  return entries.sort((a, b) => Number(b.is_directory) - Number(a.is_directory) || a.path.localeCompare(b.path));
}

export function createFile(cwd: string, p: unknown): void {
  const full = inVault(cwd, p);
  if (fs.existsSync(full)) throw new Error("File already exists");
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, full.endsWith(".canvas") ? JSON.stringify({ nodes: [], edges: [] }, null, 2) : "");
}

export function createFolder(cwd: string, p: unknown): void {
  const full = inVault(cwd, p);
  if (fs.existsSync(full)) throw new Error("Folder already exists");
  fs.mkdirSync(full, { recursive: true });
}

export function renameFile(cwd: string, from: unknown, to: unknown): void {
  const full = inVault(cwd, to);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.renameSync(inVault(cwd, from), full);
}

export function saveImage(cwd: string, p: unknown, base64: string): void {
  const full = inVault(cwd, p);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, Buffer.from(base64.replace(/^data:[^;]+;base64,/, ""), "base64"));
}
