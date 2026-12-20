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
  dirty_count: number;
  behind_count: number;
  ahead_count: number;
  /** A note changed here and on another device; a version has to be chosen. */
  has_conflict: boolean;
  /** Other workspaces with commits that aren't in the cloud yet. */
  other_workspaces_not_uploaded: string[];
  /** The open workspace. Empty until one is created or chosen. */
  branch: string;
  remote_url: string | null;
  files: FileStatus[];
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
}

export interface SyncResult {
  success: boolean;
  message: string;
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
  remote_url: string | null;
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
  interval?: number;
  error_description?: string;
  /** Sent when GitHub issues expiring (8-hour) tokens; used to renew the sign-in silently. */
  refresh_token?: string;
  /** Seconds until access_token expires. */
  expires_in?: number;
  /** Seconds until refresh_token expires. */
  refresh_token_expires_in?: number;
}
