import { convertFileSrc } from "@tauri-apps/api/core";
import {
  ConflictFile,
  ConflictResolution,
  ConnectVaultInput,
  DeviceCodeResponse,
  RoughNoteFile,
  DeviceTokenResponse,
  RepoStatusPayload,
  SyncResult,
  VaultConfig,
  VaultConfigInput,
  VaultEntry,
  VaultInfo,
  WorkspaceList,
} from "../types/noetic";

// Check if Tauri runtime is present
export const isTauriEnvironment = (): boolean => {
  return typeof window !== "undefined" && Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
};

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
  if (isTauriEnvironment()) {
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

/**
 * Wraps every command that talks to the cloud. The GitHub service installs one that renews an
 * expiring sign-in first (and retries once if GitHub turns the token down), so the user is never
 * signed out by token expiry. Kept as a hook to avoid a circular import.
 */
type CloudGuard = <T>(repoPath: string, run: () => Promise<T>) => Promise<T>;
let cloudGuard: CloudGuard | null = null;
export function setCloudGuard(guard: CloudGuard): void {
  cloudGuard = guard;
}
function viaCloud<T>(repoPath: string, run: () => Promise<T>): Promise<T> {
  return cloudGuard ? cloudGuard(repoPath, run) : run();
}

/** Tauri rejects with a plain string (the Rust `Err(String)`); make that a normal Error. */
function nativeError(err: unknown, cmd: string): Error {
  if (err instanceof Error) return err;
  if (typeof err === "string" && err) return new Error(err);
  if (err && typeof err === "object" && "message" in err) return new Error(String((err as { message: unknown }).message));
  return new Error(`${cmd} failed`);
}

// Runs a backend command: Tauri IPC in the desktop and mobile apps, or the Vite dev server API in
// a browser during development. In the native apps a failure is the real answer and is thrown as
// is. (It used to fall through to the browser mock, which replied "Unknown command" and hid why
// GitHub sign-in failed.) The mock is only for a plain browser with no backend at all.
async function invokeTauri<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (isTauriEnvironment()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<T>(cmd, args);
    } catch (err) {
      throw nativeError(err, cmd);
    }
  }

  // In browser dev mode: call the Vite dev server API, which works on a real notes folder.
  try {
    const res = await fetch(`/api/noetic/${cmd}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (res.ok) {
      return (await res.json()) as T;
    }
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `HTTP ${res.status}: Failed to execute ${cmd}`);
  } catch (apiErr) {
    console.warn(`[Noetic Web API] failed for ${cmd}, falling back to mock:`, apiErr);
    return mockInvoke<T>(cmd, args);
  }
}

// ---------------------------------------------------------------------------
// In-Memory Mock Store for Browser Preview & Visual Testing
// ---------------------------------------------------------------------------
const MOCK_FILES: Record<string, string> = {
  "Welcome.md": `Noetic keeps your notes as plain Markdown files on this device and backs them up to your account.
`,
};

const MOCK_FOLDERS = new Set<string>();

let mockRemoteAhead = 0;
let mockAheadOffline = 0;
let mockConflict: ConflictFile | null = null;
let mockDirtySet = new Set<string>();
let mockRemoteUrl: string | null = null;
let mockWorkspaces: string[] = [];
let mockWorkspace: string | null = null;
const mockWorkspaceList = (): WorkspaceList => ({ current: mockWorkspace, workspaces: [...mockWorkspaces] });
let mockUserName = "Noetic User";
let mockUserEmail = "vault@noetic.local";

function computeMockStatus(): RepoStatusPayload {
  const fileStatuses = Object.keys(MOCK_FILES).map((path) => {
    const isModified = mockDirtySet.has(path);
    const hasRemote = mockRemoteAhead > 0 && path === "Architecture.md";
    return {
      path,
      is_modified: isModified,
      is_untracked: false,
      has_remote_update: hasRemote,
      not_uploaded: isModified && mockConflict?.path !== path,
      conflict: mockConflict?.path === path,
      update_waiting: false,
      merged: false,
    };
  });

  const dirtyCount = [...mockDirtySet].filter((p) => p !== mockConflict?.path).length;

  let state: RepoStatusPayload["state"] = "CleanSynced";
  if (mockRemoteAhead > 0) {
    state = dirtyCount > 0 ? "DirtyBehind" : "CleanBehind";
  } else if (mockAheadOffline > 0) {
    state = "AheadOffline";
  } else if (dirtyCount > 0) {
    state = "DirtySynced";
  } else {
    state = "CleanSynced";
  }

  return {
    state,
    dirty_count: dirtyCount,
    behind_count: mockRemoteAhead,
    ahead_count: mockAheadOffline,
    has_conflict: mockConflict !== null,
    other_workspaces_not_uploaded: [],
    branch: mockWorkspace ?? "",
    remote_name: mockRemoteUrl ? "origin" : null,
    remote_url: mockRemoteUrl,
    files: fileStatuses,
    last_synced_at: new Date().toLocaleTimeString(),
  };
}

async function mockInvoke<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  await new Promise((res) => setTimeout(res, 80)); // Simulate async latency

  switch (cmd) {
    case "get_repo_status":
    case "fetch_remote": {
      return computeMockStatus() as unknown as T;
    }

    case "list_vault_files": {
      const entries: VaultEntry[] = [];
      for (const folder of MOCK_FOLDERS) {
        entries.push({
          path: folder,
          name: folder.split("/").pop() || folder,
          is_directory: true,
          size_bytes: 0,
          modified_ms: Date.now(),
        });
      }
      for (const p of Object.keys(MOCK_FILES)) {
        if (p.startsWith(".")) continue; // hidden, like the real listing (the rough notes inbox)
        entries.push({
          path: p,
          name: p.split("/").pop() || p,
          is_directory: false,
          size_bytes: MOCK_FILES[p].length,
          modified_ms: Date.now(),
        });
      }
      entries.sort((a, b) => {
        if (a.is_directory !== b.is_directory) return b.is_directory ? 1 : -1;
        return a.path.localeCompare(b.path);
      });
      return entries as unknown as T;
    }

    case "list_rough_notes": {
      const prefix = `.noetic/inbox/${String(args.workspace || "") .replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+|\.+$/g, "") || "_local"}/`;
      return Object.keys(MOCK_FILES)
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((k) => ({ path: k, content: MOCK_FILES[k], modified_ms: Date.now() })) as unknown as T;
    }

    case "read_file_content": {
      const fullPath = args.full_path as string;
      const key = Object.keys(MOCK_FILES).find((k) => fullPath.endsWith(k)) || "Welcome.md";
      return (MOCK_FILES[key] ?? "# Empty Note") as unknown as T;
    }

    case "write_file_content": {
      const fullPath = args.full_path as string;
      const content = args.content as string;
      // New files: key by the path inside the vault, not the vault folder itself
      // (otherwise "Noetic/Note.md" shows up as a stray "Noetic" folder).
      const key =
        Object.keys(MOCK_FILES).find((k) => fullPath.endsWith(k)) ||
        fullPath.replace(/\\/g, "/").replace(/^\/?[^/]+\//, "");
      MOCK_FILES[key] = content;
      mockDirtySet.add(key);
      return undefined as unknown as T;
    }

    case "save_image_file": {
      const relPath = args.rel_path as string;
      const base64Data = (args.data_base64 as string) || "";
      MOCK_FILES[relPath] = base64Data;
      mockDirtySet.add(relPath);
      return undefined as unknown as T;
    }

    case "create_file": {
      const relPath = args.rel_path as string;
      if (relPath.endsWith(".canvas")) {
        MOCK_FILES[relPath] = JSON.stringify({ nodes: [], edges: [] }, null, 2);
      } else {
        MOCK_FILES[relPath] = ""; // the title is the file name (inline title)
      }
      mockDirtySet.add(relPath);
      return undefined as unknown as T;
    }

    case "create_folder": {
      const relPath = args.rel_path as string;
      MOCK_FOLDERS.add(relPath);
      return undefined as unknown as T;
    }

    case "delete_file": {
      const relPath = args.rel_path as string;
      MOCK_FOLDERS.delete(relPath);
      delete MOCK_FILES[relPath];
      mockDirtySet.delete(relPath);
      for (const k of Object.keys(MOCK_FILES)) {
        if (k.startsWith(relPath + "/")) {
          delete MOCK_FILES[k];
          mockDirtySet.delete(k);
        }
      }
      for (const f of Array.from(MOCK_FOLDERS)) {
        if (f.startsWith(relPath + "/")) {
          MOCK_FOLDERS.delete(f);
        }
      }
      return undefined as unknown as T;
    }

    case "rename_file": {
      const oldPath = args.old_path as string;
      const newPath = args.new_path as string;
      if (MOCK_FOLDERS.has(oldPath)) {
        MOCK_FOLDERS.delete(oldPath);
        MOCK_FOLDERS.add(newPath);
        for (const f of Array.from(MOCK_FOLDERS)) {
          if (f.startsWith(oldPath + "/")) {
            MOCK_FOLDERS.delete(f);
            MOCK_FOLDERS.add(newPath + f.slice(oldPath.length));
          }
        }
        for (const k of Object.keys(MOCK_FILES)) {
          if (k.startsWith(oldPath + "/")) {
            const content = MOCK_FILES[k];
            delete MOCK_FILES[k];
            MOCK_FILES[newPath + k.slice(oldPath.length)] = content;
          }
        }
      }
      if (MOCK_FILES[oldPath] !== undefined) {
        MOCK_FILES[newPath] = MOCK_FILES[oldPath];
        delete MOCK_FILES[oldPath];
        if (mockDirtySet.has(oldPath)) {
          mockDirtySet.delete(oldPath);
          mockDirtySet.add(newPath);
        }
      }
      return undefined as unknown as T;
    }

    case "sync_now": {
      if (mockRemoteAhead > 0 && mockDirtySet.has("ConflictTest.md")) {
        // Return 3-way conflict simulation matching our test scenario
        const conflict: ConflictFile = {
          path: "ConflictTest.md",
          base_content: `# Project Roadmap\n- Milestone 1: Core Engine\n- Milestone 2: Baseline Architecture\n- Milestone 3: Platform Release`,
          local_content: `# Project Roadmap\n- Milestone 1: Core Engine\n- Milestone 2: LOCAL UPDATE (Added Offline Local-First Worktree)\n- Milestone 3: Platform Release`,
          remote_content: `# Project Roadmap\n- Milestone 1: Core Engine\n- Milestone 2: REMOTE UPDATE (Added Cloud Sync Engine)\n- Milestone 3: Platform Release`,
          hunks: [
            {
              id: "hunk_1",
              base_lines: "- Milestone 2: Baseline Architecture",
              local_lines: "- Milestone 2: LOCAL UPDATE (Added Offline Local-First Worktree)",
              remote_lines: "- Milestone 2: REMOTE UPDATE (Added Cloud Sync Engine)",
            },
          ],
        };
        // Held: this device's version stays, everything else syncs.
        mockConflict = conflict;
        mockRemoteAhead = 0;
        mockAheadOffline = 0;
        const res: SyncResult = {
          success: true,
          message: "Synced, except 1 note(s) changed in the same place here and on another device. Open the marked note to choose a version.",
          state: "CleanSynced",
          conflicts: [conflict],
          notices: [],
        };
        return res as unknown as T;
      }
      mockRemoteAhead = 0;
      mockAheadOffline = 0;
      for (const p of [...mockDirtySet]) if (p !== mockConflict?.path) mockDirtySet.delete(p);
      const res: SyncResult = {
        success: true,
        message: "Synced. Your changes are backed up.",
        state: "CleanSynced",
        conflicts: mockConflict ? [mockConflict] : [],
        notices: [],
      };
      return res as unknown as T;
    }

    case "get_conflicts": {
      return (mockConflict ? [mockConflict] : []) as unknown as T;
    }

    case "apply_update": {
      const res: SyncResult = { success: true, message: "Updated.", state: computeMockStatus().state, conflicts: [], notices: [] };
      return res as unknown as T;
    }

    case "settle_merge": {
      return computeMockStatus() as unknown as T;
    }

    case "resolve_conflicts": {
      const resolutions = args.resolutions as ConflictResolution[];
      for (const res of resolutions) {
        if (res.custom_content) {
          MOCK_FILES[res.path] = res.custom_content;
        }
      }
      mockConflict = null;
      return computeMockStatus() as unknown as T;
    }

    case "init_or_open_vault": {
      const p = (args.vault_path as string) || "Noetic";
      return {
        path: p,
        name: "Noetic",
        is_git_repo: true,
        remote_url: mockRemoteUrl,
      } as unknown as T;
    }

    case "get_vault_config": {
      return {
        vault_path: (args.repo_path as string) || "Noetic",
        remote_url: mockRemoteUrl,
        branch: mockWorkspace ?? "",
        user_name: mockUserName,
        user_email: mockUserEmail,
        has_token: false,
      } as unknown as T;
    }

    case "set_vault_config": {
      const cfg = (args.config || {}) as VaultConfigInput;
      if (cfg.user_name !== undefined) mockUserName = cfg.user_name || "Noetic User";
      if (cfg.user_email !== undefined) mockUserEmail = cfg.user_email || "vault@noetic.local";
      return {
        vault_path: (args.repo_path as string) || "Noetic",
        remote_url: mockRemoteUrl,
        branch: mockWorkspace ?? "",
        user_name: mockUserName,
        user_email: mockUserEmail,
        has_token: Boolean(cfg.github_token),
      } as unknown as T;
    }

    case "connect_vault": {
      mockRemoteUrl = args.remote_url as string;
      if (args.user_name) mockUserName = args.user_name as string;
      if (args.user_email) mockUserEmail = args.user_email as string;
      return mockWorkspaceList() as unknown as T;
    }

    case "list_workspaces":
      return mockWorkspaceList() as unknown as T;

    case "create_workspace": {
      const name = String(args.name ?? "").trim().split(/\s+/).filter(Boolean).join("-");
      if (!name) throw new Error("Give the workspace a name.");
      if (mockWorkspaces.some((w) => w.toLowerCase() === name.toLowerCase())) {
        throw new Error(`A workspace named "${name}" already exists.`);
      }
      mockWorkspaces.push(name);
      mockWorkspace = name;
      return computeMockStatus() as unknown as T;
    }

    case "switch_workspace": {
      const name = String(args.name ?? "");
      if (!mockWorkspaces.includes(name)) throw new Error(`The workspace "${name}" no longer exists.`);
      mockWorkspace = name;
      return computeMockStatus() as unknown as T;
    }

    case "github_start_device_flow":
    case "github_poll_device_token":
      // GitHub's sign-in endpoints don't allow calls from a web page, so a browser with no backend
      // can't do the code sign-in. The apps and the dev server can.
      throw new Error(
        "Signing in with GitHub works in the Noetic desktop and mobile apps, not in a plain web browser."
      );

    default:
      throw new Error(`Unknown command: ${cmd}`);
  }
}

// ---------------------------------------------------------------------------
// Public API Bridge
// ---------------------------------------------------------------------------

export const NoeticBridge = {
  getRepoStatus: (repoPath: string): Promise<RepoStatusPayload> => {
    return invokeTauri<RepoStatusPayload>("get_repo_status", { repo_path: repoPath });
  },

  fetchRemote: (repoPath: string): Promise<RepoStatusPayload> => {
    return viaCloud(repoPath, () => invokeTauri<RepoStatusPayload>("fetch_remote", { repo_path: repoPath }));
  },

  /** `openNote` is the note on screen: changes to it wait for the user to tap the banner. */
  syncNow: (repoPath: string, openNote: string | null = null): Promise<SyncResult> => {
    return viaCloud(repoPath, () =>
      invokeTauri<SyncResult>("sync_now", { repo_path: repoPath, open_note: openNote })
    );
  },

  getConflicts: (repoPath: string): Promise<ConflictFile[]> => {
    return invokeTauri<ConflictFile[]>("get_conflicts", { repo_path: repoPath });
  },

  /** Brings the update waiting for a note into it, merged with what was typed meanwhile. */
  applyUpdate: (repoPath: string, path: string): Promise<SyncResult> => {
    return invokeTauri<SyncResult>("apply_update", { repo_path: repoPath, path });
  },

  /** After an automatic merge: put back this device's version (`undo`), or keep the merge. */
  settleMerge: (repoPath: string, path: string, undo: boolean): Promise<RepoStatusPayload> => {
    return invokeTauri<RepoStatusPayload>("settle_merge", { repo_path: repoPath, path, undo });
  },

  resolveConflicts: (
    repoPath: string,
    resolutions: ConflictResolution[]
  ): Promise<RepoStatusPayload> => {
    return invokeTauri<RepoStatusPayload>("resolve_conflicts", {
      repo_path: repoPath,
      resolutions,
    });
  },

  getVaultConfig: (repoPath: string): Promise<VaultConfig> => {
    return invokeTauri<VaultConfig>("get_vault_config", { repo_path: repoPath });
  },

  setVaultConfig: (repoPath: string, config: VaultConfigInput): Promise<VaultConfig> => {
    return invokeTauri<VaultConfig>("set_vault_config", {
      repo_path: repoPath,
      config,
    });
  },

  /** Links the notes folder to the account's storage and returns the workspaces found there. */
  connectVault: (input: ConnectVaultInput): Promise<WorkspaceList> => {
    return invokeTauri<WorkspaceList>("connect_vault", {
      vault_path: input.vault_path,
      remote_url: input.remote_url,
      github_token: input.github_token,
      user_name: input.user_name,
      user_email: input.user_email,
    });
  },

  /** `refresh` checks the cloud for workspaces made on other devices first. */
  listWorkspaces: (repoPath: string, refresh = false): Promise<WorkspaceList> => {
    const run = () => invokeTauri<WorkspaceList>("list_workspaces", { repo_path: repoPath, refresh });
    return refresh ? viaCloud(repoPath, run) : run();
  },

  createWorkspace: (repoPath: string, name: string): Promise<RepoStatusPayload> => {
    return viaCloud(repoPath, () => invokeTauri<RepoStatusPayload>("create_workspace", { repo_path: repoPath, name }));
  },

  switchWorkspace: (repoPath: string, name: string): Promise<RepoStatusPayload> => {
    return viaCloud(repoPath, () => invokeTauri<RepoStatusPayload>("switch_workspace", { repo_path: repoPath, name }));
  },

  startDeviceFlow: (clientId?: string): Promise<DeviceCodeResponse> => {
    return invokeTauri<DeviceCodeResponse>("github_start_device_flow", {
      client_id: clientId,
    });
  },

  pollDeviceToken: (deviceCode: string, clientId?: string): Promise<DeviceTokenResponse> => {
    return invokeTauri<DeviceTokenResponse>("github_poll_device_token", {
      device_code: deviceCode,
      client_id: clientId,
    });
  },

  refreshGitHubToken: (refreshToken: string, clientId?: string): Promise<DeviceTokenResponse> => {
    return invokeTauri<DeviceTokenResponse>("github_refresh_token", {
      refresh_token: refreshToken,
      client_id: clientId,
    });
  },

  listVaultFiles: (vaultPath: string): Promise<VaultEntry[]> => {
    return invokeTauri<VaultEntry[]>("list_vault_files", { vault_path: vaultPath });
  },

  /** The rough notes in a workspace's inbox (never synced; see src/utils/roughNotes.ts). */
  listRoughNotes: (vaultPath: string, workspace: string): Promise<RoughNoteFile[]> => {
    return invokeTauri<RoughNoteFile[]>("list_rough_notes", { vault_path: vaultPath, workspace });
  },

  /** Whether this build can suggest notes for rough notes (the app with its model). */
  suggestionsAvailable: async (): Promise<boolean> => {
    if (!isTauriEnvironment()) return false;
    return invokeTauri<boolean>("suggestions_available").catch(() => false);
  },

  /** Each note's best-matching section for a rough note; brings the index up to date first. */
  scoreNotes: (vaultPath: string, workspace: string, text: string): Promise<{ path: string; score: number }[]> => {
    return invokeTauri("score_notes", { vault_path: vaultPath, workspace, text });
  },

  /** Embeds notes changed since last time, in the background. */
  refreshNoteIndex: (vaultPath: string, workspace: string): Promise<void> => {
    return invokeTauri<void>("refresh_note_index", { vault_path: vaultPath, workspace });
  },

  /** While the index is being built: how many notes of how many are done. */
  indexProgress: (): Promise<{ done: number; total: number } | null> => {
    return invokeTauri("index_progress");
  },

  logFilingChoice: (workspace: string, text: string, chosen: string, action: string): Promise<void> => {
    return invokeTauri<void>("log_filing_choice", { workspace, text, chosen, action });
  },

  readFileContent: (fullPath: string): Promise<string> => {
    return invokeTauri<string>("read_file_content", { full_path: fullPath });
  },

  writeFileContent: (fullPath: string, content: string): Promise<void> => {
    return invokeTauri<void>("write_file_content", { full_path: fullPath, content });
  },

  createFile: (vaultPath: string, relPath: string): Promise<void> => {
    return invokeTauri<void>("create_file", { vault_path: vaultPath, rel_path: relPath });
  },

  createFolder: (vaultPath: string, relPath: string): Promise<void> => {
    return invokeTauri<void>("create_folder", { vault_path: vaultPath, rel_path: relPath });
  },

  deleteFile: (vaultPath: string, relPath: string): Promise<void> => {
    return invokeTauri<void>("delete_file", { vault_path: vaultPath, rel_path: relPath });
  },

  renameFile: (vaultPath: string, oldPath: string, newPath: string): Promise<void> => {
    return invokeTauri<void>("rename_file", {
      vault_path: vaultPath,
      old_path: oldPath,
      new_path: newPath,
    });
  },

  /** Opens the notes folder. The app decides where it is; the page is told, not asked. */
  initOrOpenVault: (): Promise<VaultInfo> => {
    return invokeTauri<VaultInfo>("init_or_open_vault");
  },

  /** `dataBase64` is the image as base64, with or without a `data:` URL prefix. */
  saveImageFile: (vaultPath: string, relPath: string, dataBase64: string): Promise<void> => {
    return invokeTauri<void>("save_image_file", {
      vault_path: vaultPath,
      rel_path: relPath,
      data_base64: dataBase64,
    });
  },

  resolveImageUrl: (src: string, vaultPath: string): string => {
    return resolveImageUrl(src, vaultPath);
  },

  // Test Simulation Triggers (for verifying all 5 states and 3-way conflicts in UI)
  simulateRemoteAhead: (aheadCount = 1) => {
    mockRemoteAhead = aheadCount;
  },
  simulateOfflineCommit: () => {
    mockAheadOffline += 1;
    mockDirtySet.clear();
  },
  resetMockState: () => {
    mockConflict = null;
    mockRemoteAhead = 0;
    mockAheadOffline = 0;
    mockDirtySet.clear();
  },
};

export function resolveImageUrl(src: string, vaultPath: string): string {
  if (!src) return "";
  if (
    src.startsWith("http://") ||
    src.startsWith("https://") ||
    src.startsWith("data:") ||
    src.startsWith("blob:")
  ) {
    return src;
  }

  // Notes store images as paths relative to the notes folder (e.g. `assets/x.png`), so each
  // device loads its own synced copy. Turn that into a URL this webview can load.
  const cleanSrc = src.replace(/^\/+/, "");
  const full = `${vaultPath}/${cleanSrc}`.replace(/\\/g, "/");

  // Desktop and mobile apps: read straight from disk through Tauri's asset protocol. The notes
  // folder is allowed for it in init_or_open_vault (src-tauri/src/lib.rs).
  if (isTauriEnvironment()) {
    return convertFileSrc(full);
  }

  // Browser during development: the Vite dev server serves the file (vite-noetic-plugin.ts).
  return `/api/noetic/raw?full_path=${encodeURIComponent(full)}`;
}

