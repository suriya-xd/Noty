import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { errorText } from "../lib/errorText";
import { plural } from "../lib/plural";
import { useLatest } from "../lib/useLatest";
import { NoeticBridge } from "../platform/noeticBridge";
import type { RepoStatusPayload, VaultEntry, VaultInfo } from "../platform/types";
import type { ShowToast } from "../ui/Toast";
import { withoutAssets } from "./assets";
import { followRenameInOrder } from "./customOrder";
import { saveImageToAssets } from "./imageUpload";
import { linkIndex } from "./links/linkIndex";
import { renameWithLinks } from "./links/renameWithLinks";
import { isPage, isWithin, movedPath } from "./paths";
import { flushPendingEdits, pausingEdits } from "./pendingEdits";
import { pagesListed, pagesRead } from "./readPages";
import { recordOpened, removeFromQuickAccess, renameInQuickAccess, setQuickAccessScope } from "./quickAccess";

export interface OpenFileOptions {
  newTab?: boolean;
  /** Opens find in the note with these words in it. */
  find?: string;
}

/**
 * Renames or moves a file or folder. Resolves to false when refused (the name is taken) or failed.
 * `fromTitle`: the note's own title was edited, which needs no "Renamed" message.
 */
export type RenameHandler = (oldPath: string, newPath: string, options?: { fromTitle?: boolean }) => Promise<boolean>;

const STATUS_CHECK_MS = 12_000;

/**
 * The open notes folder: what is in it, which notes are open, and everything that changes a file.
 * Syncing and rough notes build on it; it knows nothing of them.
 */
export function useNotes(showToast: ShowToast) {
  const [vaultPath, setVaultPath] = useState("");
  const [isOpened, setIsOpened] = useState(false);
  const [files, setFiles] = useState<VaultEntry[]>([]);
  const [status, setStatus] = useState<RepoStatusPayload | null>(null);
  /** The note on screen; null shows the dashboard. */
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [openContent, setOpenContent] = useState("");
  /** Notes open as tabs (desktop). A normal open reuses the current tab; "new tab" adds one. */
  const [tabs, setTabs] = useState<string[]>([]);
  /** Advances when the open note changed on disk, so its editor is rebuilt from the file. */
  const [editorVersion, setEditorVersion] = useState(0);
  /** Words to find in the note just opened, until its editor has done so. */
  const [findRequest, setFindRequest] = useState<{ path: string; query: string } | null>(null);
  const findRequestUsed = useCallback(() => setFindRequest(null), []);
  /** Counts edits written to disk. */
  const [saves, setSaves] = useState(0);

  const filesRef = useLatest(files);
  const statusRef = useLatest(status);
  // Written ahead of the next render too: a rename moves the open note while its files refresh.
  const openPathRef = useRef(openPath);
  openPathRef.current = openPath;
  const openContentRef = useRef(openContent);
  openContentRef.current = openContent;

  const workspace = status?.branch ?? "";
  // A layout effect, so the dashboard never paints the previous workspace's pins.
  useLayoutEffect(() => setQuickAccessScope(vaultPath, workspace), [vaultPath, workspace]);

  const closeNote = useCallback(() => {
    setOpenPath(null);
    setOpenContent("");
  }, []);

  const refreshStatus = useCallback(async (path = vaultPath): Promise<RepoStatusPayload | null> => {
    try {
      const next = await NoeticBridge.getRepoStatus(path);
      setStatus(next);
      return next;
    } catch (err) {
      console.error("Failed to get repo status:", err);
      return null;
    }
  }, [vaultPath]);

  /** What each note looked like on disk when its links were last read: path → `<modified>:<size>`. */
  const indexed = useRef(new Map<string, string>());
  /** Reads the links of notes that changed on disk since they were last read. */
  const indexLinks = useCallback(async (path: string, list: VaultEntry[]) => {
    const pages = list.filter((f) => !f.is_directory && isPage(f.path));
    pagesListed(pages.map((f) => f.path));
    const known = indexed.current;
    const present = new Set(pages.map((f) => f.path));
    for (const old of known.keys()) if (!present.has(old)) known.delete(old);
    const texts = await Promise.all(
      pages.map(async (page) => {
        const stamp = `${page.modified_ms}:${page.size_bytes}`;
        if (known.get(page.path) === stamp) return null;
        known.set(page.path, stamp);
        try {
          return [page.path, await NoeticBridge.readFile(path, page.path)] as const;
        } catch {
          // Not read: try again on the next refresh.
          if (known.get(page.path) === stamp) known.delete(page.path);
          return null;
        }
      })
    );
    pagesRead(texts.filter((t) => t !== null));
  }, []);

  const refreshFiles = useCallback(async (path = vaultPath) => {
    try {
      const list = await NoeticBridge.listVaultFiles(path);
      setFiles(list);
      void indexLinks(path, list);
      // A note whose file is gone (deleted here, or removed by a sync) is closed.
      const existing = new Set(list.filter((f) => !f.is_directory).map((f) => f.path));
      setTabs((open) => (open.every((t) => existing.has(t)) ? open : open.filter((t) => existing.has(t))));
      if (openPathRef.current && !existing.has(openPathRef.current)) closeNote();
    } catch (err) {
      console.error("Failed to list vault files:", err);
    }
  }, [vaultPath, indexLinks, closeNote]);

  const refresh = useCallback(() => Promise.all([refreshFiles(), refreshStatus()]), [refreshFiles, refreshStatus]);

  /** Opens the notes folder on start-up. */
  const openVault = useCallback(async (): Promise<{ info: VaultInfo; status: RepoStatusPayload | null }> => {
    const info = await NoeticBridge.initOrOpenVault();
    setVaultPath(info.path);
    const [, opened] = await Promise.all([refreshFiles(info.path), refreshStatus(info.path)]);
    setIsOpened(true);
    return { info, status: opened };
  }, [refreshFiles, refreshStatus]);

  useEffect(() => {
    if (!vaultPath) return;
    const check = () => {
      if (!document.hidden) void refreshStatus();
    };
    const interval = setInterval(check, STATUS_CHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", check);
    };
  }, [vaultPath, refreshStatus]);

  const openNote = useCallback(
    async (path: string, options?: OpenFileOptions) => {
      if (filesRef.current.some((f) => f.path === path && f.is_directory)) return;
      try {
        const content = await NoeticBridge.readFile(vaultPath, path);
        const previous = openPathRef.current;
        setOpenContent(content);
        setOpenPath(path);
        setFindRequest(options?.find ? { path, query: options.find } : null);
        setTabs((open) => {
          if (open.includes(path)) return open;
          const slot = previous ? open.indexOf(previous) : -1;
          if (slot === -1) return [...open, path];
          return [...open.slice(0, options?.newTab ? slot + 1 : slot), path, ...open.slice(slot + 1)];
        });
        pagesRead([[path, content]]);
        recordOpened(path, false);
      } catch (err) {
        console.error("Failed to read file:", err);
        showToast(`Error reading file: ${errorText(err)}`, "error");
      }
    },
    [vaultPath, filesRef, showToast]
  );

  const closeTab = (path: string) => {
    const index = tabs.indexOf(path);
    const remaining = tabs.filter((t) => t !== path);
    setTabs(remaining);
    if (openPath !== path) return;
    const neighbour = remaining[Math.min(index, remaining.length - 1)];
    if (neighbour) void openNote(neighbour);
    else closeNote();
  };

  const saveNote = useCallback(
    async (path: string, content: string) => {
      // A save can arrive just after its note was closed, switched away from, or deleted (the
      // editor flushes pending edits when it is torn down). Never recreate a deleted file, and
      // never let a background note's text replace what the visible note shows.
      const isOpen = openPathRef.current === path;
      if (!isOpen && !filesRef.current.some((f) => f.path === path)) return;
      if (isOpen) openContentRef.current = content;
      try {
        await NoeticBridge.writeFile(vaultPath, path, content);
        if (openPathRef.current === path) setOpenContent(content);
        pagesRead([[path, content]]);
        setSaves((n) => n + 1);
        await refreshStatus();
      } catch (err) {
        console.error("Failed to write to disk:", err);
        showToast(`Disk write failed: ${errorText(err)}`, "error");
      }
    },
    [vaultPath, filesRef, refreshStatus, showToast]
  );

  /**
   * Shows the open note as it is on disk now. Without this its editor would keep the text from
   * before a sync and write that back over the synced note with the next autosave.
   */
  const reloadOpenNote = async () => {
    const path = openPathRef.current;
    if (!path) return;
    const content = await NoeticBridge.readFile(vaultPath, path).catch(() => null);
    // Gone: refreshFiles closes it. Same as what the editor opened or last wrote: leave it, the
    // user may be typing.
    if (content === null || content === openContentRef.current || openPathRef.current !== path) return;
    setOpenContent(content);
    setEditorVersion((v) => v + 1);
    pagesRead([[path, content]]);
  };

  /**
   * Runs something that may change notes on disk: pending typing is written first, and what is on
   * screen is brought up to date after. `lock` pauses typing meanwhile, for a change to the open
   * note itself, so an autosave can't land in the middle of it.
   */
  const changeOnDisk = <T>(lock: boolean, change: () => Promise<T>): Promise<T> => {
    const run = async () => {
      try {
        return await change();
      } finally {
        await reloadOpenNote();
        await refresh();
      }
    };
    return lock ? pausingEdits(run) : flushPendingEdits().then(run);
  };

  const createNote = async (path: string, options?: OpenFileOptions) => {
    try {
      await NoeticBridge.createFile(vaultPath, path);
      await refresh();
      void openNote(path, options);
      showToast(`Created ${path}`, "success");
    } catch (err) {
      showToast(`Failed to create file: ${errorText(err)}`, "error");
    }
  };

  /** Saves an image with the notes. Resolves to its path, or null when it couldn't be saved. */
  const addImage = useCallback(
    async (file: File): Promise<string | null> => {
      try {
        const path = await saveImageToAssets(vaultPath, file, filesRef.current.map((f) => f.path));
        await refreshFiles();
        return path;
      } catch (err) {
        showToast(`Couldn't save the image: ${errorText(err)}`, "error");
        return null;
      }
    },
    [vaultPath, filesRef, refreshFiles, showToast]
  );

  const createFolder = async (path: string) => {
    try {
      await NoeticBridge.createFolder(vaultPath, path);
      await refresh();
      showToast(`Created folder "${path}"`, "success");
    } catch (err) {
      showToast(`Failed to create folder: ${errorText(err)}`, "error");
    }
  };

  const remove = async (path: string) => {
    try {
      await NoeticBridge.deleteFile(vaultPath, path);
      removeFromQuickAccess(path);
      setTabs((open) => open.filter((t) => !isWithin(t, path)));
      if (openPath && isWithin(openPath, path)) closeNote();
      await refresh();
      showToast(`Deleted ${path}`, "info");
    } catch (err) {
      showToast(`Failed to delete: ${errorText(err)}`, "error");
    }
  };

  const rename: RenameHandler = async (oldPath, newPath, options) => {
    if (oldPath === newPath) return true;
    // The filesystem rename overwrites silently, so a taken name must be refused here. Compared
    // case-insensitively (macOS, Windows), except for the entry being renamed itself.
    if (filesRef.current.some((f) => f.path !== oldPath && f.path.toLowerCase() === newPath.toLowerCase())) {
      showToast(`"${newPath}" already exists. Pick a different name.`, "error");
      return false;
    }
    try {
      const updated = await changeOnDisk(false, async () => {
        const result = await renameWithLinks(
          oldPath,
          newPath,
          {
            read: (path) => NoeticBridge.readFile(vaultPath, path),
            write: (path, text) => NoeticBridge.writeFile(vaultPath, path, text),
            rename: (from, to) => NoeticBridge.renameFile(vaultPath, from, to),
          },
          linkIndex
        );
        setTabs((open) => open.map((t) => movedPath(t, oldPath, newPath)));
        renameInQuickAccess(oldPath, newPath);
        followRenameInOrder(vaultPath, oldPath, newPath);
        if (openPathRef.current) {
          openPathRef.current = movedPath(openPathRef.current, oldPath, newPath);
          setOpenPath(openPathRef.current);
        }
        return result;
      });
      if (updated.links > 0) {
        const links = plural(updated.links, "wikilink");
        showToast(`Renamed to ${newPath} & updated ${links} across ${plural(updated.pages, "note")}!`, "success");
      } else if (!options?.fromTitle) {
        showToast(`Renamed to ${newPath}`, "success");
      }
      return true;
    } catch (err) {
      showToast(`Failed to rename: ${errorText(err)}`, "error");
      return false;
    }
  };

  /** Another workspace is open: every note in the folder was replaced. */
  const showWorkspace = async (newStatus: RepoStatusPayload) => {
    setStatus(newStatus);
    setTabs([]);
    closeNote();
    await refreshFiles();
  };

  const listed = useMemo(() => withoutAssets(files), [files]);

  return {
    vaultPath,
    /** The notes folder is open and has been read. */
    isOpened,
    files,
    /** What the notes lists show: everything but the assets folder, browsed from Settings. */
    listed,
    /** Every listed path, and whether it is a folder. */
    kinds: useMemo<ReadonlyMap<string, boolean>>(() => new Map(listed.map((f) => [f.path, f.is_directory])), [listed]),
    filesRef,
    status,
    statusRef,
    workspace,
    openPath,
    openPathRef,
    openContent,
    editorVersion,
    findRequest,
    findRequestUsed,
    tabs,
    saves,
    openVault,
    refresh,
    refreshFiles,
    refreshStatus,
    openNote,
    closeNote,
    closeTab,
    saveNote,
    changeOnDisk,
    createNote,
    addImage,
    createFolder,
    remove,
    rename,
    showWorkspace,
  };
}

export type Notes = ReturnType<typeof useNotes>;
