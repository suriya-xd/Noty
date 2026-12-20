import { runCommand } from "../platform/noeticBridge";
import type { RepoStatusPayload, SyncResult, WorkspaceList } from "../platform/types";
import { GitHubService } from "./githubService";

const run = <T>(vaultPath: string, cmd: string, args: Record<string, unknown> = {}) =>
  GitHubService.withFreshSignIn(vaultPath, () => runCommand<T>(cmd, { vault_path: vaultPath, ...args }));

/**
 * The commands that reach the cloud. Each renews an expiring sign-in first, and tries once more if
 * GitHub turns the token down, so the user is never signed out by a token running out.
 */
export const Cloud = {
  /** `openNote` is the note on screen: changes to it wait for the user to tap the banner. */
  syncNow: (vaultPath: string, openNote: string | null) =>
    run<SyncResult>(vaultPath, "sync_now", { open_note: openNote }),

  /** The workspaces on this device and any made on the others. */
  listWorkspaces: (vaultPath: string) => run<WorkspaceList>(vaultPath, "list_workspaces", { refresh: true }),

  createWorkspace: (vaultPath: string, name: string) => run<RepoStatusPayload>(vaultPath, "create_workspace", { name }),

  switchWorkspace: (vaultPath: string, name: string) => run<RepoStatusPayload>(vaultPath, "switch_workspace", { name }),
};
