import { convertFileSrc } from "@tauri-apps/api/core";
import type {
  ConflictFile,
  ConflictResolution,
  ConnectVaultInput,
  DeviceCodeResponse,
  DeviceTokenResponse,
  RepoStatusPayload,
  RoughNoteFile,
  SyncResult,
  VaultEntry,
  VaultInfo,
  WorkspaceList,
} from "./types";

const inNativeApp = (): boolean =>
  typeof window !== "undefined" && Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

/** Links the app hands to the system: web pages and email. Anything else in a note is ignored. */
const EXTERNAL_LINK = /^(https?:\/\/|mailto:)/i;

/**
 * Opens a web page in the system browser. In the apps this goes through the opener plugin; a
 * target="_blank" link or window.open() isn't reliably handed to the browser by a Tauri webview
 * (on Android it can do nothing), and the sign-in screens depend on it.
 *
 * Links come from notes, which can arrive from another device, so only web and email addresses
 * are opened: a `javascript:` or `file:` link does nothing.
 */
export async function openExternal(url: string): Promise<void> {
  const target = url.trim();
  if (!EXTERNAL_LINK.test(target)) {
    console.warn("[Noetic] not opening a link that isn't a web or email address");
    return;
  }
  if (inNativeApp()) {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(target);
      return;
    } catch (err) {
      console.warn("[Noetic] opener failed, falling back to window.open:", err);
    }
  }
  window.open(target, "_blank", "noopener,noreferrer");
}

/** Tauri rejects with a plain string (the Rust `Err(String)`); make that a normal Error. */
function nativeError(err: unknown, cmd: string): Error {
  if (err instanceof Error) return err;
  if (typeof err === "string" && err) return new Error(err);
  if (err && typeof err === "object" && "message" in err) return new Error(String((err as { message: unknown }).message));
  return new Error(`${cmd} failed`);
}

/**
 * Runs a backend command: Tauri in the desktop and mobile apps, or the Vite server's API
 * (dev-server/) in a browser. A failure is thrown with the backend's own message.
 *
 * Commands that reach the cloud are in account/cloud.ts, which renews the sign-in first.
 */
export async function runCommand<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (inNativeApp()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<T>(cmd, args);
    } catch (err) {
      throw nativeError(err, cmd);
    }
  }
  const res = await fetch(`/api/noetic/${cmd}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (res.ok) return (await res.json()) as T;
  const answer = await res.json().catch(() => ({}));
  throw new Error(answer.error || `${cmd} failed (HTTP ${res.status})`);
}

/** The backend's commands. `vaultPath` is the open notes folder; other paths are relative to it. */
export const NoeticBridge = {
  /** Opens the notes folder. The app decides where it is; the page is told, not asked. */
  initOrOpenVault: () => runCommand<VaultInfo>("init_or_open_vault"),

  listVaultFiles: (vaultPath: string) => runCommand<VaultEntry[]>("list_vault_files", { vault_path: vaultPath }),

  readFile: (vaultPath: string, path: string) =>
    runCommand<string>("read_file_content", { vault_path: vaultPath, rel_path: path }),

  writeFile: (vaultPath: string, path: string, content: string) =>
    runCommand<void>("write_file_content", { vault_path: vaultPath, rel_path: path, content }),

  createFile: (vaultPath: string, path: string) =>
    runCommand<void>("create_file", { vault_path: vaultPath, rel_path: path }),

  createFolder: (vaultPath: string, path: string) =>
    runCommand<void>("create_folder", { vault_path: vaultPath, rel_path: path }),

  deleteFile: (vaultPath: string, path: string) =>
    runCommand<void>("delete_file", { vault_path: vaultPath, rel_path: path }),

  renameFile: (vaultPath: string, oldPath: string, newPath: string) =>
    runCommand<void>("rename_file", { vault_path: vaultPath, old_path: oldPath, new_path: newPath }),

  /** `dataBase64` is the image as base64, with or without a `data:` URL prefix. */
  saveImageFile: (vaultPath: string, path: string, dataBase64: string) =>
    runCommand<void>("save_image_file", { vault_path: vaultPath, rel_path: path, data_base64: dataBase64 }),

  getRepoStatus: (vaultPath: string) => runCommand<RepoStatusPayload>("get_repo_status", { vault_path: vaultPath }),

  getConflicts: (vaultPath: string) => runCommand<ConflictFile[]>("get_conflicts", { vault_path: vaultPath }),

  resolveConflicts: (vaultPath: string, resolutions: ConflictResolution[]) =>
    runCommand<RepoStatusPayload>("resolve_conflicts", { vault_path: vaultPath, resolutions }),

  /** Brings the update waiting for a note into it, merged with what was typed meanwhile. */
  applyUpdate: (vaultPath: string, path: string) =>
    runCommand<SyncResult>("apply_update", { vault_path: vaultPath, path }),

  /** After an automatic merge: put back this device's version (`undo`), or keep the merge. */
  settleMerge: (vaultPath: string, path: string, undo: boolean) =>
    runCommand<RepoStatusPayload>("settle_merge", { vault_path: vaultPath, path, undo }),

  /** Links the notes folder to the account's storage and returns the workspaces found there. */
  connectVault: (input: ConnectVaultInput) => runCommand<WorkspaceList>("connect_vault", { ...input }),

  /** The token the notes folder syncs with; empty when signed out. */
  setGitHubToken: (vaultPath: string, token: string) =>
    runCommand<void>("set_github_token", { vault_path: vaultPath, token }),

  /** The workspaces this device knows of, without asking the cloud. */
  listKnownWorkspaces: (vaultPath: string) =>
    runCommand<WorkspaceList>("list_workspaces", { vault_path: vaultPath, refresh: false }),

  startDeviceFlow: () => runCommand<DeviceCodeResponse>("github_start_device_flow"),

  pollDeviceToken: (deviceCode: string) =>
    runCommand<DeviceTokenResponse>("github_poll_device_token", { device_code: deviceCode }),

  refreshGitHubToken: (refreshToken: string) =>
    runCommand<DeviceTokenResponse>("github_refresh_token", { refresh_token: refreshToken }),

  /** The rough notes in a workspace's inbox (never synced; see src/rough-notes/roughNotes.ts). */
  listRoughNotes: (vaultPath: string, workspace: string) =>
    runCommand<RoughNoteFile[]>("list_rough_notes", { vault_path: vaultPath, workspace }),

  /** Whether this build can suggest notes for rough notes (the app with its model). */
  suggestionsAvailable: async (): Promise<boolean> =>
    inNativeApp() && runCommand<boolean>("suggestions_available").catch(() => false),

  /** Each note's best-matching section for a rough note; brings the index up to date first. */
  scoreNotes: (vaultPath: string, workspace: string, text: string) =>
    runCommand<{ path: string; score: number }[]>("score_notes", { vault_path: vaultPath, workspace, text }),

  /** Embeds notes changed since last time, in the background. */
  refreshNoteIndex: (vaultPath: string, workspace: string) =>
    runCommand<void>("refresh_note_index", { vault_path: vaultPath, workspace }),

  /** While the index is being built: how many notes of how many are done. */
  indexProgress: () => runCommand<{ done: number; total: number } | null>("index_progress"),

  logFilingChoice: (workspace: string, text: string, chosen: string, action: string) =>
    runCommand<void>("log_filing_choice", { workspace, text, chosen, action }),
};

/** An address this webview can load for an image in a note: on the web, or a path in the notes. */
export function resolveImageUrl(src: string, vaultPath: string): string {
  if (!src || /^(https?:|data:|blob:)/.test(src)) return src;
  const path = src.replace(/^\/+/, "");
  // Tauri's asset protocol. The notes folder is allowed for it in init_or_open_vault (lib.rs).
  if (inNativeApp()) return convertFileSrc(`${vaultPath}/${path}`.replace(/\\/g, "/"));
  return `/api/noetic/image?${new URLSearchParams({ vault_path: vaultPath, rel_path: path })}`;
}
