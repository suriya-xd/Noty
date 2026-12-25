import type { ReactNode } from "react";
import type { PreviewImage } from "../editor/NotePage";
import type { Notes } from "../notes/useNotes";
import type { RepoStatusPayload } from "../platform/types";
import type { Sync } from "../sync/useSync";

/** What App gives each shell: the phone screens, the tablet panes and the desktop window. */
export interface ShellProps {
  notes: Notes;
  sync: Sync;
  /** Shown above the open note: updates from other devices, conflicts and merges. */
  noteBanner: ReactNode;
  /** The rough notes inbox, for a shell that shows it as a page of its own. */
  inboxPage: ReactNode;
  /** Rough notes waiting to be filed. */
  inboxCount: number;
  /** A shared text just landed in the inbox: show it. A new object on each ask. */
  inboxRequest: object | null;
  /** A folder to show, from a tap in the home screen gallery widget. A new object on each tap. */
  folderRequest: { path: string } | null;
  /** The workspaces; asks to sign in first while the notes aren't linked to an account's storage. */
  openWorkspaces: () => void;
  openSignIn: () => void;
  openSettings: () => void;
  /** The uploaded images (the assets folder), which are kept out of the notes lists. */
  openAssets: () => void;
  /** The guide to using the notes with an AI app. */
  openAiGuide: () => void;
  openInbox: () => void;
  newRoughNote: () => void;
  previewImage: PreviewImage;
}

/** Does what the sync summary offers. */
export const runSyncAction = ({ sync, openSignIn }: Pick<ShellProps, "sync" | "openSignIn">): void => {
  const { action } = sync.summary;
  if (action === "connect") openSignIn();
  else if (action === "conflicts") void sync.openConflicts();
  else void sync.syncNow();
};

/** What the workspace switcher says. */
export const workspaceLabel = (status: RepoStatusPayload | null): string =>
  status?.branch || (status && !status.remote_url ? "My notes" : "Choose workspace");
