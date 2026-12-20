import type { FileStatus, RepoStatusPayload } from "../src/platform/types";
import { STORAGE_BRANCH, currentWorkspace, git, gitPaths, refExists, remoteUrl, safeBranch } from "./git";
import { FORMAT_PATH } from "./format";
import { loadHeld } from "./held";

/** Other workspaces whose commits the cloud doesn't have, and whether they can go up as they are. */
export async function otherWorkspacesWaiting(cwd: string, current: string): Promise<{ name: string; ready: boolean }[]> {
  const out: { name: string; ready: boolean }[] = [];
  let names: string[] = [];
  try {
    names = (await git(["for-each-ref", "--format=%(refname:short)", "refs/heads"], cwd)).stdout.split("\n").filter(Boolean);
  } catch {
    return out;
  }
  const isAncestor = (a: string, b: string) =>
    git(["merge-base", "--is-ancestor", a, b], cwd).then(() => true, () => false);
  for (const name of names) {
    if (name === current || name === STORAGE_BRANCH) continue;
    const remote = `refs/remotes/origin/${name}`;
    if (!(await refExists(cwd, remote))) out.push({ name, ready: true });
    else if (!(await isAncestor(`refs/heads/${name}`, remote))) {
      out.push({ name, ready: await isAncestor(remote, `refs/heads/${name}`) });
    }
  }
  return out;
}

export async function getStatus(cwd: string): Promise<RepoStatusPayload> {
  const branch = (await currentWorkspace(cwd)) ?? "";
  const held = branch ? loadHeld(cwd, safeBranch(branch)) : {};
  const files = new Map<string, FileStatus>();
  const mark = (path: string, marks: Partial<FileStatus>) => {
    const known = files.get(path) ?? {
      path,
      is_modified: false,
      is_untracked: false,
      has_remote_update: false,
      not_uploaded: false,
      conflict: false,
      update_waiting: false,
      merged: false,
    };
    files.set(path, { ...known, ...marks });
  };

  let dirty = 0;
  for (const line of await gitPaths(["status", "--porcelain=v1", "--untracked-files=all", "--no-renames"], cwd)) {
    const path = line.substring(3);
    // Held notes differ from what is committed on purpose; they are marked, not counted as edits.
    if (held[path] || path === FORMAT_PATH) continue;
    const isUntracked = line.substring(0, 2).includes("?");
    mark(path, { is_modified: !isUntracked, is_untracked: isUntracked, not_uploaded: true });
    dirty++;
  }

  const upstream = `refs/remotes/origin/${branch}`;
  const hasUpstream = branch !== "" && (await refExists(cwd, upstream));
  let ahead = 0;
  let behind = 0;
  if (hasUpstream) {
    const { stdout } = await git(["rev-list", "--count", "--left-right", `HEAD...${upstream}`], cwd);
    [ahead, behind] = stdout.trim().split(/\s+/).map(Number);
  } else if (branch) {
    // Not uploaded yet: every save on it is waiting.
    ahead = Number((await git(["rev-list", "--count", "HEAD"], cwd)).stdout);
  }
  if (behind > 0) {
    for (const path of await gitPaths(["diff", "--name-only", `HEAD...${upstream}`], cwd)) mark(path, { has_remote_update: true });
  }
  if (ahead > 0) {
    const paths = hasUpstream
      ? await gitPaths(["diff", "--name-only", `${upstream}...HEAD`], cwd)
      : await gitPaths(["ls-tree", "-r", "--name-only", "HEAD"], cwd);
    for (const path of paths) mark(path, { not_uploaded: true });
  }
  for (const [path, note] of Object.entries(held)) {
    mark(path, { not_uploaded: false, conflict: note.waiting === "conflict", update_waiting: note.waiting === "update" });
  }

  files.delete(FORMAT_PATH);

  return {
    dirty_count: dirty,
    behind_count: behind,
    ahead_count: ahead,
    has_conflict: Object.values(held).some((n) => n.waiting === "conflict"),
    other_workspaces_not_uploaded: (await otherWorkspacesWaiting(cwd, branch)).map((w) => w.name),
    branch,
    remote_url: await remoteUrl(cwd),
    files: [...files.values()],
  };
}
