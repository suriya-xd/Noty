import fs from "node:fs";
import path from "node:path";
import type { ConnectVaultInput, RepoStatusPayload, VaultInfo, WorkspaceList } from "../src/platform/types";
import { hasNotes, removeEmptyFolders, writeDisk } from "./files";
import { STORAGE_BRANCH, currentWorkspace, emptyRootCommit, fetchOrigin, git, refExists, remoteUrl, safeBranch, safeRemoteUrl } from "./git";
import { loadHeld } from "./held";
import { ensureInboxExcluded } from "./roughNotes";
import { getStatus } from "./status";
import { commitAll, saveBeforeLeaving } from "./sync";

const WELCOME_NOTE =
  "Noetic keeps your notes as plain Markdown files on this device and backs them up to your account.\n\n- **Sync now** uploads your changes and brings in the ones made on your other devices.\n- **Workspaces** keep separate sets of notes apart, for example Personal and Work. Switch or add one from the workspace menu.\n";

/** Changes an AI app is proposing (skills/noetic), not a workspace. */
const DRAFT = /-agent-draft(-\d+)?$/;

export async function listWorkspaces(cwd: string): Promise<WorkspaceList> {
  const current = await currentWorkspace(cwd);
  const names = new Set<string>();
  try {
    const { stdout } = await git(
      ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"],
      cwd
    );
    for (const ref of stdout.split("\n").map((l) => l.trim()).filter(Boolean)) {
      const name = ref.replace(/^refs\/heads\//, "").replace(/^refs\/remotes\/origin\//, "");
      if (name !== STORAGE_BRANCH && name !== "HEAD" && (!DRAFT.test(name) || name === current)) names.add(name);
    }
  } catch {}
  const workspaces = [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  return { current, workspaces };
}

/** Where a new workspace starts: the empty commit on the storage branch. */
async function workspaceBase(cwd: string): Promise<string> {
  const ref = `refs/remotes/origin/${STORAGE_BRANCH}`;
  if (await refExists(cwd, ref)) {
    const { stdout: files } = await git(["ls-tree", "--name-only", ref], cwd);
    if (!files.trim()) {
      const { stdout } = await git(["rev-parse", ref], cwd);
      return stdout.trim();
    }
  }
  return emptyRootCommit(cwd);
}

export async function openVault(cwd: string): Promise<VaultInfo> {
  fs.mkdirSync(cwd, { recursive: true });
  if (!fs.existsSync(path.join(cwd, ".git"))) await git(["init"], cwd);
  ensureInboxExcluded(cwd);
  return { path: cwd, remote_url: await remoteUrl(cwd) };
}

/** Links the notes folder to the account's storage and makes sure its empty branch exists. */
export async function connectVault(cwd: string, input: ConnectVaultInput): Promise<WorkspaceList> {
  await git(["remote", (await remoteUrl(cwd)) ? "set-url" : "add", "origin", safeRemoteUrl(input.remote_url)], cwd);
  const settings = { "user.name": input.user_name, "user.email": input.user_email, "noetic.token": input.github_token };
  for (const [key, value] of Object.entries(settings)) {
    if (value) await git(["config", key, String(value)], cwd);
  }
  await fetchOrigin(cwd);
  if (!(await refExists(cwd, `refs/remotes/origin/${STORAGE_BRANCH}`))) {
    await git(["push", "origin", `${await emptyRootCommit(cwd)}:refs/heads/${STORAGE_BRANCH}`], cwd);
    await fetchOrigin(cwd);
  }
  return listWorkspaces(cwd);
}

async function newWorkspaceName(cwd: string, typed: unknown): Promise<string> {
  const name = String(typed ?? "").trim().split(/\s+/).filter(Boolean).join("-");
  if (!name) throw new Error("Give the workspace a name.");
  if (name.toLowerCase() === STORAGE_BRANCH || name.toUpperCase() === "HEAD") {
    throw new Error(`"${name}" is reserved. Pick a different name.`);
  }
  if (DRAFT.test(name)) throw new Error('Names ending in "agent draft" are kept for AI apps. Pick a different name.');
  const valid =
    !name.startsWith("-") &&
    !name.includes("/") &&
    (await git(["check-ref-format", "--branch", name], cwd).then(() => true, () => false));
  if (!valid) throw new Error("Workspace names can use letters, numbers, spaces, dashes and underscores.");
  if ((await listWorkspaces(cwd)).workspaces.some((w) => w.toLowerCase() === name.toLowerCase())) {
    throw new Error(`A workspace named "${name}" already exists.`);
  }
  return name;
}

export async function createWorkspace(cwd: string, typed: unknown): Promise<RepoStatusPayload> {
  const name = await newWorkspaceName(cwd, typed);
  const current = await currentWorkspace(cwd);
  if (current) {
    // A later workspace starts blank; the open one is saved first.
    await saveBeforeLeaving(cwd, current);
    await git(["branch", name, await workspaceBase(cwd)], cwd);
    await git(["checkout", "-f", name], cwd);
    removeEmptyFolders(cwd);
  } else {
    // The first workspace on this device takes the notes already in the folder.
    await git(["update-ref", `refs/heads/${name}`, await workspaceBase(cwd)], cwd);
    await git(["symbolic-ref", "HEAD", `refs/heads/${name}`], cwd);
    await git(["reset", "-q"], cwd);
    if (!hasNotes(cwd)) writeDisk(cwd, "Welcome.md", WELCOME_NOTE);
    await commitAll(cwd, "First notes in this workspace");
  }
  // Offline is fine: it is uploaded with the next sync.
  await git(["push", "-u", "origin", name], cwd).catch(() => {});
  return getStatus(cwd);
}

export async function switchWorkspace(cwd: string, typed: unknown): Promise<RepoStatusPayload> {
  const name = String(typed ?? "").trim();
  const { current, workspaces } = await listWorkspaces(cwd);
  if (current === name) return getStatus(cwd);
  if (!workspaces.includes(name)) throw new Error(`The workspace "${name}" no longer exists.`);
  const target = safeBranch(name);

  if (current) await saveBeforeLeaving(cwd, current);
  if (!(await refExists(cwd, `refs/heads/${target}`))) await git(["branch", target, `origin/${target}`], cwd);
  if (current) {
    await git(["checkout", "-f", target], cwd);
    for (const [p, note] of Object.entries(loadHeld(cwd, target))) writeDisk(cwd, p, note.local ?? null);
    removeEmptyFolders(cwd);
  } else {
    // Notes in the folder belong to no workspace yet: keep them, refuse on a name clash.
    await git(["checkout", target], cwd).catch(() => {
      throw new Error(
        "Some notes on this device have the same names as notes in this workspace. Rename or move them, then try again."
      );
    });
  }
  return getStatus(cwd);
}
