export type SyncState =
  | "CleanSynced"
  | "DirtySynced"
  | "CleanBehind"
  | "DirtyBehind"
  | "AheadOffline";

export interface FileStatus {
  path: string;
  is_modified: boolean;
  is_untracked: boolean;
  has_remote_update: boolean;
  /** Changed here and not in the cloud copy yet. */
  not_uploaded: boolean;
  /** Changed in the same place here and on another device; held until a version is chosen. */
  conflict: boolean;
  /** The note was open when another device changed it; the update waits for the banner. */
  update_waiting: boolean;
  /** Combined automatically with another device's changes; this device's version can be restored. */
  merged: boolean;
}

export interface RepoStatusPayload {
  state: SyncState;
  dirty_count: usize;
  behind_count: usize;
  ahead_count: usize;
  /** A note changed here and on another device; a version has to be chosen. */
  has_conflict: boolean;
  /** Other workspaces with commits that aren't in the cloud yet. */
  other_workspaces_not_uploaded: string[];
  /** The open workspace. Empty until one is created or chosen. */
  branch: string;
  remote_name: string | null;
  remote_url: string | null;
  files: FileStatus[];
  last_synced_at?: string;
}

export type usize = number;

export interface ConflictHunk {
  id: string;
  base_lines: string;
  local_lines: string;
  remote_lines: string;
}

export interface ConflictFile {
  path: string;
  base_content: string;
  local_content: string;
  remote_content: string;
  local_deleted?: boolean;
  remote_deleted?: boolean;
  /** Which cloud version was shown, so a newer one is never resolved unseen. */
  remote_id?: string;
  hunks: ConflictHunk[];
}

export interface SyncResult {
  success: boolean;
  message: string;
  state: SyncState;
  /** Notes waiting for a version to be chosen. The resolver opens only when the user asks. */
  conflicts: ConflictFile[];
  /** Things worth telling the user, such as a deleted note that came back. */
  notices: string[];
}

export interface ConflictResolution {
  path: string;
  resolution_type: "local" | "remote" | "custom";
  custom_content?: string;
  /** The `remote_id` of the conflict that was shown. */
  remote_id?: string;
}

export interface VaultEntry {
  path: string;
  name: string;
  is_directory: boolean;
  size_bytes: number;
  modified_ms: number;
}

/** A rough note file in a workspace's inbox, as the backend lists it. */
export interface RoughNoteFile {
  path: string;
  content: string;
  modified_ms: number;
}

export interface VaultInfo {
  path: string;
  name: string;
  is_git_repo: boolean;
  remote_url: string | null;
}

export interface VaultConfig {
  vault_path: string;
  remote_url: string | null;
  branch: string;
  user_name: string | null;
  user_email: string | null;
  has_token: boolean;
}

export interface VaultConfigInput {
  user_name?: string;
  user_email?: string;
  github_token?: string;
}

export interface GitHubUser {
  login: string;
  name: string | null;
  avatar_url: string;
  email: string | null;
  html_url: string;
}

/** The workspaces in the user's notes storage. Each one is a separate set of notes. */
export interface WorkspaceList {
  /** The open workspace; null until one is created or chosen. */
  current: string | null;
  workspaces: string[];
}

export interface ConnectVaultInput {
  vault_path: string;
  remote_url: string;
  github_token?: string;
  user_name?: string;
  user_email?: string;
}

export interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export interface DeviceTokenResponse {
  status: "approved" | "pending" | "slow_down" | "expired" | "denied" | "error";
  access_token?: string;
  token_type?: string;
  scope?: string;
  interval?: number;
  error_description?: string;
  /** Sent when GitHub issues expiring (8-hour) tokens; used to renew the sign-in silently. */
  refresh_token?: string;
  /** Seconds until access_token expires. */
  expires_in?: number;
  /** Seconds until refresh_token expires. */
  refresh_token_expires_in?: number;
}
