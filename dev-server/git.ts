import { execFile } from "node:child_process";
import os from "node:os";
import util from "node:util";

const execFileAsync = util.promisify(execFile);

/**
 * Runs git with an argument list. Nothing is passed through a shell, so values that came from a
 * request (remote URL, branch, name, email, token, commit message) can't be turned into commands.
 */
export const git = (args: string[], cwd: string) => execFileAsync("git", args, { cwd, maxBuffer: 256 * 1024 * 1024 });

/** The paths git answers with. `-z` is what makes it give names with spaces or accents as they are. */
export const gitPaths = async (args: string[], cwd: string): Promise<string[]> =>
  (await git([...args, "-z"], cwd)).stdout.split("\0").filter(Boolean);

/** The branch every notes repository keeps empty; workspaces are the other branches. */
export const STORAGE_BRANCH = "main";

/** Branch names go to git as arguments; refuse anything that could be read as an option. */
export function safeBranch(name: unknown): string {
  const value = typeof name === "string" ? name.trim() : "";
  if (!/^[A-Za-z0-9._][A-Za-z0-9._/-]*$/.test(value)) throw new Error(`Invalid branch name: ${value}`);
  return value;
}

/** Remote URLs: https or ssh forms only, never something git would read as an option. */
export function safeRemoteUrl(url: unknown): string {
  const value = typeof url === "string" ? url.trim() : "";
  if (!/^(https:\/\/|http:\/\/|ssh:\/\/|git@)[^\s"'`$;&|<>]+$/.test(value)) throw new Error("Invalid remote URL");
  return value;
}

/** Where the notes folder syncs to; null when it isn't linked to an account. */
export const remoteUrl = (cwd: string): Promise<string | null> =>
  git(["remote", "get-url", "origin"], cwd).then((r) => r.stdout.trim() || null, () => null);

export const fetchOrigin = (cwd: string) => git(["fetch", "--prune", "origin"], cwd);

export async function refExists(cwd: string, ref: string): Promise<boolean> {
  try {
    await git(["rev-parse", "--verify", "--quiet", ref], cwd);
    return true;
  } catch {
    return false;
  }
}

/** The open workspace: the checked-out branch, unless it has no saves yet or is the storage branch. */
export async function currentWorkspace(cwd: string): Promise<string | null> {
  try {
    const { stdout } = await git(["symbolic-ref", "--short", "-q", "HEAD"], cwd);
    const name = stdout.trim();
    if (!name || name === STORAGE_BRANCH) return null;
    return (await refExists(cwd, `refs/heads/${name}`)) ? name : null;
  } catch {
    return null;
  }
}

export async function requireWorkspace(cwd: string): Promise<string> {
  const workspace = await currentWorkspace(cwd);
  if (!workspace) throw new Error("Choose or create a workspace first.");
  return safeBranch(workspace);
}

/** A commit with no files and no parent. */
export async function emptyRootCommit(cwd: string): Promise<string> {
  // Git's well-known id for a tree with nothing in it; written so it exists before it is pushed.
  let tree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
  try {
    const { stdout: written } = await git(["hash-object", "-t", "tree", "-w", os.devNull], cwd);
    tree = written.trim() || tree;
  } catch {}
  const { stdout } = await git(["commit-tree", tree, "-m", "Noetic storage"], cwd);
  return stdout.trim();
}
