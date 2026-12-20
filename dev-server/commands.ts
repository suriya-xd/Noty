import fs from "node:fs";
import type { ConnectVaultInput } from "../src/platform/types";
import { createFile, createFolder, inVault, listFiles, renameFile, saveImage, writeDisk } from "./files";
import { fetchOrigin, git } from "./git";
import { pollDeviceToken, refreshToken, startDeviceFlow } from "./githubSignIn";
import { listRoughNotes } from "./roughNotes";
import { getStatus } from "./status";
import { getConflicts, resolveConflicts, syncNow } from "./sync";
import { connectVault, createWorkspace, listWorkspaces, openVault, switchWorkspace } from "./workspaces";

type Args = Record<string, any>;

/**
 * The app's commands (src-tauri/src/lib.rs) for a browser during development: same names, same
 * arguments, same answers. `vault` is the notes folder. Suggestions need the app's own model.
 */
export const commands: Record<string, (vault: string, args: Args) => unknown> = {
  init_or_open_vault: (vault) => openVault(vault),
  list_vault_files: (vault) => listFiles(vault),
  list_rough_notes: (vault, a) => listRoughNotes(vault, String(a.workspace ?? "")),
  read_file_content: (vault, a) => fs.readFileSync(inVault(vault, a.rel_path), "utf-8"),
  write_file_content: (vault, a) => writeDisk(vault, a.rel_path, a.content),
  save_image_file: (vault, a) => saveImage(vault, a.rel_path, a.data_base64),
  create_file: (vault, a) => createFile(vault, a.rel_path),
  create_folder: (vault, a) => createFolder(vault, a.rel_path),
  delete_file: (vault, a) => fs.rmSync(inVault(vault, a.rel_path), { recursive: true }),
  rename_file: (vault, a) => renameFile(vault, a.old_path, a.new_path),

  get_repo_status: (vault) => getStatus(vault),
  sync_now: (vault) => syncNow(vault),
  get_conflicts: (vault) => getConflicts(vault),
  resolve_conflicts: (vault, a) => resolveConflicts(vault, a.resolutions),
  // Updates to the open note aren't held here and merges can't be undone, so nothing is waiting.
  apply_update: async () => ({
    success: true,
    message: "Updated.",
    conflicts: [],
    notices: [],
  }),
  settle_merge: (vault) => getStatus(vault),

  connect_vault: (vault, a) => connectVault(vault, a as ConnectVaultInput),
  set_github_token: async (vault, a) => void (await git(["config", "noetic.token", String(a.token).trim()], vault)),
  list_workspaces: async (vault, a) => {
    // Offline, the list is what this device last saw.
    if (a.refresh) await fetchOrigin(vault).catch(() => {});
    return listWorkspaces(vault);
  },
  create_workspace: (vault, a) => createWorkspace(vault, a.name),
  switch_workspace: (vault, a) => switchWorkspace(vault, a.name),

  github_start_device_flow: () => startDeviceFlow(),
  github_poll_device_token: (_, a) => pollDeviceToken(String(a.device_code)),
  github_refresh_token: (_, a) => refreshToken(String(a.refresh_token)),
};
