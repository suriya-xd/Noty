import type { ConflictResolution, RepoStatusPayload, SyncResult } from "../src/platform/types";
import { readDisk, vaultRelative, writeDisk } from "./files";
import { currentWorkspace, fetchOrigin, git, gitPaths, requireWorkspace, safeBranch } from "./git";
import { checkFormat } from "./format";
import { conflictFiles, headId, headText, loadHeld, saveHeld, savedText, settleHeld } from "./held";
import { cleanUpRoughNotes } from "./roughNotes";
import { getStatus, otherWorkspacesWaiting } from "./status";

export async function commitAll(cwd: string, message: string): Promise<void> {
  await checkFormat(cwd, "HEAD");
  await git(["add", "-A"], cwd);
  // Held notes keep their committed (cloud) version until they are brought together.
  const workspace = await currentWorkspace(cwd);
  const held = workspace ? Object.keys(loadHeld(cwd, safeBranch(workspace))) : [];
  if (held.length > 0) await git(["reset", "-q", "HEAD", "--", ...held], cwd).catch(() => {});
  const { stdout } = await git(["diff", "--cached", "--name-only"], cwd);
  if (stdout.trim()) await git(["commit", "-q", "-m", String(message)], cwd);
}

/**
 * Merges the cloud copy into the workspace with git's line merge. A note changed in the same
 * lines on both is held: the merge takes the cloud version and this device's stays on disk. A note
 * deleted on one side and changed on the other is kept. Returns notices for the user.
 */
async function mergeWorkspace(cwd: string, workspace: string, theirs: string): Promise<string[]> {
  const notices: string[] = [];
  try {
    await git(["merge", "--no-edit", theirs], cwd);
    return notices;
  } catch (e) {
    const paths = await gitPaths(["diff", "--name-only", "--diff-filter=U"], cwd);
    if (paths.length === 0) {
      await git(["merge", "--abort"], cwd).catch(() => {});
      throw e;
    }
    const stage = (n: number, p: string) => savedText(cwd, `:${n}:${p}`);
    const held = loadHeld(cwd, workspace);
    const keepOnDisk: [string, string][] = [];
    for (const p of paths) {
      const [base, local, remote] = await Promise.all([stage(1, p), stage(2, p), stage(3, p)]);
      if (local === null || remote === null) {
        notices.push(`"${p.replace(/\.md$/, "")}" was deleted on one device and changed on another, so it was kept.`);
        writeDisk(cwd, p, local ?? remote);
        await git(["add", "--", p], cwd);
        continue;
      }
      held[p] = { waiting: "conflict", base };
      keepOnDisk.push([p, local]);
      writeDisk(cwd, p, remote);
      await git(["add", "--", p], cwd);
    }
    saveHeld(cwd, workspace, held);
    await git(["commit", "-q", "--no-edit"], cwd);
    for (const [p, local] of keepOnDisk) writeDisk(cwd, p, local);
    return notices;
  }
}

/** Commits the open workspace before another is opened, and uploads it when possible. */
export async function saveBeforeLeaving(cwd: string, workspace: string): Promise<void> {
  // Held notes aren't committed, so this device's versions are kept aside until it comes back.
  const held = loadHeld(cwd, safeBranch(workspace));
  for (const p of Object.keys(held)) held[p].local = readDisk(cwd, p);
  saveHeld(cwd, safeBranch(workspace), held);
  const status = await getStatus(cwd);
  if (status.dirty_count > 0) {
    await commitAll(cwd, `Saved before leaving workspace: ${new Date().toISOString()}`);
    try {
      await git(["push", "-u", "origin", safeBranch(workspace)], cwd);
    } catch {}
  }
  await cleanUpRoughNotes(cwd, workspace);
}

/**
 * Like the app's backend (src-tauri/src/git_engine/sync.rs), except an update to the open note
 * isn't held for its banner, and merges can't be undone.
 */
export async function syncNow(cwd: string): Promise<SyncResult> {
  const before = await getStatus(cwd);
  if (!before.remote_url) {
    throw new Error("Your notes are kept on this device. Sign in to back them up and sync them.");
  }
  const branch = await requireWorkspace(cwd);
  const notUploaded = (why: string) => new Error(`Kept on this device, not uploaded yet: ${why}`);
  await settleHeld(cwd, branch);
  await commitAll(cwd, `Notes update: ${new Date().toISOString()}`);
  await fetchOrigin(cwd).catch((e) => {
    throw notUploaded(`Couldn't reach your cloud storage: ${e.message}`);
  });

  await checkFormat(cwd, `refs/remotes/origin/${branch}`);
  const fetched = await getStatus(cwd);
  const notices = fetched.behind_count > 0 ? await mergeWorkspace(cwd, branch, `origin/${branch}`) : [];
  const merged = await getStatus(cwd);
  if (merged.ahead_count > 0) {
    await git(["push", "-u", "origin", branch], cwd).catch((e) => {
      throw notUploaded(e.message);
    });
  }
  // Commits made in other workspaces go up too; updates for them wait until they are opened.
  for (const w of await otherWorkspacesWaiting(cwd, branch)) {
    if (w.ready) await git(["push", "origin", w.name], cwd).catch(() => {});
  }
  await cleanUpRoughNotes(cwd, branch);
  const conflicts = await conflictFiles(cwd, branch);
  return {
    success: true,
    message:
      conflicts.length > 0
        ? `Synced, except ${conflicts.length} note(s) changed in the same place here and on another device. Open the marked note to choose a version.`
        : fetched.behind_count + merged.ahead_count > 0
          ? "Synced. Your notes are up to date."
          : "Everything is up to date.",
    conflicts,
    notices,
  };
}

export async function getConflicts(cwd: string) {
  const workspace = await currentWorkspace(cwd);
  return workspace ? conflictFiles(cwd, safeBranch(workspace)) : [];
}

export async function resolveConflicts(cwd: string, resolutions: ConflictResolution[]): Promise<RepoStatusPayload> {
  const branch = await requireWorkspace(cwd);
  const held = loadHeld(cwd, branch);
  for (const r of resolutions) {
    const p = vaultRelative(cwd, r.path);
    if (held[p]?.waiting !== "conflict") throw new Error(`"${p}" no longer needs a choice. Sync again.`);
    if (r.remote_id && r.remote_id !== (await headId(cwd, p))) {
      throw new Error(`"${p}" changed again on another device. Open it again to see the newest version.`);
    }
  }
  for (const r of resolutions) {
    const p = vaultRelative(cwd, r.path);
    if (r.resolution_type === "remote") writeDisk(cwd, p, await headText(cwd, p));
    else if (r.resolution_type === "custom") writeDisk(cwd, p, r.custom_content ?? "");
    delete held[p];
  }
  saveHeld(cwd, branch, held);
  await commitAll(cwd, `Chose versions: ${new Date().toISOString()}`);
  return getStatus(cwd);
}
