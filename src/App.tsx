import { Suspense, lazy, useEffect, useMemo, useRef, useState, useCallback, useLayoutEffect } from "react";
import { Editor } from "./components/Editor";
import type { OpenFileOptions } from "./components/Editor";
import { CanvasView } from "./components/canvas/LazyCanvasView";
import { NoteSyncBanner } from "./components/NoteSyncBanner";
import { NoeticBridge } from "./services/noeticBridge";
import { GitHubService, isAuthError, SIGN_IN_AGAIN_MESSAGE } from "./services/githubService";
import {
  ConflictFile,
  ConflictResolution,
  RepoStatusPayload,
  VaultEntry,
} from "./types/noetic";
import { vaultIndex } from "./utils/wikilinks/vaultIndex";
import { recordOpened, removeFromQuickAccess, renameInQuickAccess, setQuickAccessScope, useQuickAccess } from "./utils/quickAccess";
import { pushWidgetState, takeOpenItem, widgetItems, widgetsAvailable } from "./utils/androidWidgets";
import { backlinksGraph } from "./utils/wikilinks/backlinksGraph";
import { renameFileWithWikilinks } from "./utils/wikilinks/refactorLinks";
import { flushPendingEdits } from "./utils/pendingEdits";
import {
  IDLE_SYNC_MS,
  LEAVING,
  failingForADay,
  hasWaitingUploads,
  loadProblem,
  mayAutoSync,
  problemFrom,
  storeProblem,
} from "./utils/syncStatus";
import type { SyncProblem, SyncReason } from "./utils/syncStatus";
import { isAssetPath, withoutAssets } from "./utils/assets";
import { formatRoughContent, inboxFolder, newRoughNote, parseRoughNote, serializeRoughNote } from "./utils/roughNotes";
import type { FilingChoice, FilingIO, RoughNote } from "./utils/roughNotes";
import { suggestionsFrom } from "./utils/roughSuggestions";
import type { SuggestionResult } from "./utils/roughSuggestions";
import { buildNoteHierarchy } from "./utils/noteHierarchy";
import type { RoughNotesRequest } from "./components/roughnotes/RoughNotesScreen";
import { currentLayout, type LayoutMode } from "./utils/layoutMode";

// Only what every start needs is in the first script. A device uses one of the two layouts, and
// the dialogs are fetched the first time each is opened (see `useOpenedOnce`).
const TopBar = lazy(() => import("./components/TopBar").then((m) => ({ default: m.TopBar })));
const Sidebar = lazy(() => import("./components/Sidebar").then((m) => ({ default: m.Sidebar })));
const NoteTabs = lazy(() => import("./components/NoteTabs").then((m) => ({ default: m.NoteTabs })));
const Dashboard = lazy(() => import("./components/Dashboard").then((m) => ({ default: m.Dashboard })));
const ConflictResolverModal = lazy(() =>
  import("./components/ConflictResolverModal").then((m) => ({ default: m.ConflictResolverModal }))
);
const OnboardingModal = lazy(() => import("./components/OnboardingModal").then((m) => ({ default: m.OnboardingModal })));
const AccountSettingsModal = lazy(() =>
  import("./components/AccountSettingsModal").then((m) => ({ default: m.AccountSettingsModal }))
);
const WorkspaceModal = lazy(() => import("./components/WorkspaceModal").then((m) => ({ default: m.WorkspaceModal })));
const ImagePreviewModal = lazy(() =>
  import("./components/ImagePreviewModal").then((m) => ({ default: m.ImagePreviewModal }))
);
const AssetsModal = lazy(() => import("./components/AssetsModal").then((m) => ({ default: m.AssetsModal })));
const RoughNotesScreen = lazy(() =>
  import("./components/roughnotes/RoughNotesScreen").then((m) => ({ default: m.RoughNotesScreen }))
);
const InboxPage = lazy(() =>
  import("./components/roughnotes/RoughNotesScreen").then((m) => ({ default: m.InboxPage }))
);
/** Narrow windows, and phones in either orientation (a touch screen whose short side is under 500px). */

const MobileShell = lazy(() => import("./components/mobile/MobileShell").then((m) => ({ default: m.MobileShell })));
const TabletShell = lazy(() => import("./components/tablet/TabletShell").then((m) => ({ default: m.TabletShell })));
const MobileConflictView = lazy(() =>
  import("./components/mobile/MobileConflictView").then((m) => ({ default: m.MobileConflictView }))
);
const MobileOnboardingView = lazy(() =>
  import("./components/mobile/MobileOnboardingView").then((m) => ({ default: m.MobileOnboardingView }))
);

/** False until `isOpen` is first true, then true for good: a dialog stays mounted once it has been used. */
function useOpenedOnce(isOpen: boolean): boolean {
  const opened = useRef(false);
  if (isOpen) opened.current = true;
  return opened.current;
}

export default function App() {
  const [vaultPath, setVaultPath] = useState<string>("/vault");
  const [files, setFiles] = useState<VaultEntry[]>([]);
  // The notes list leaves out the assets folder; uploaded files are browsed from Settings.
  const notesOnly = useMemo(() => withoutAssets(files), [files]);
  const [status, setStatus] = useState<RepoStatusPayload | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [activeFileContent, setActiveFileContent] = useState<string>("");
  // Notes open as tabs (desktop). A normal open reuses the current tab; "new tab" adds one.
  const [openTabs, setOpenTabs] = useState<string[]>([]);

  // Latest values for callbacks that outlive a render (late autosaves, tab bookkeeping).
  const activeFilePathRef = useRef<string | null>(null);
  activeFilePathRef.current = activeFilePath;
  const activeFileContentRef = useRef("");
  activeFileContentRef.current = activeFileContent;
  const filesRef = useRef<VaultEntry[]>([]);
  filesRef.current = files;
  /** What each note looked like on disk when its links were last read: `<path>` to `<modified>:<size>`. */
  const indexedNotesRef = useRef<Map<string, string>>(new Map());
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: "success" | "error" | "info" } | null>(null);

  // Image lightbox preview state
  const [previewImage, setPreviewImage] = useState<{ src: string; alt?: string; title?: string } | null>(null);

  // Conflict modal state
  const [isConflictModalOpen, setIsConflictModalOpen] = useState<boolean>(false);
  const [conflictedFiles, setConflictedFiles] = useState<ConflictFile[]>([]);
  /** Why the last sync didn't get through; null once one does. */
  const [syncProblem, setSyncProblemState] = useState<SyncProblem | null>(loadProblem);
  const syncProblemRef = useRef(syncProblem);
  const setSyncProblem = (problem: SyncProblem | null) => {
    syncProblemRef.current = problem;
    setSyncProblemState(problem);
    storeProblem(problem);
  };
  /** A sync is running. A request meanwhile runs once after it, since it may have new edits. */
  const syncingRef = useRef(false);
  const queuedSyncRef = useRef<SyncReason | null>(null);
  /** An automatic sync is running: the sync button spins, nothing else is blocked. */
  const [autoSyncing, setAutoSyncing] = useState(false);
  const lastSyncAtRef = useRef(0);
  /** Notes waiting for a choice after the last sync, so an automatic sync only mentions new ones. */
  const knownConflictsRef = useRef(0);
  /** The over-a-day warning has been shown in this session. */
  const warnedOverdueRef = useRef(false);
  /** Advances when a sync changed the open note on disk, so its editor is rebuilt from the file. */
  const [editorVersion, setEditorVersion] = useState(0);

  // Onboarding wizard state
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);
  const isOnboardingOpenRef = useRef(isOnboardingOpen);
  isOnboardingOpenRef.current = isOnboardingOpen;
  /** The sign-in screen was opened because the saved sign-in lapsed, not for a new account. */
  const reSigningInRef = useRef(false);
  const [isAccountSettingsOpen, setIsAccountSettingsOpen] = useState<boolean>(false);
  const [isAssetsOpen, setIsAssetsOpen] = useState<boolean>(false);
  const [isWorkspaceOpen, setIsWorkspaceOpen] = useState<boolean>(false);
  /** Rough notes in the open workspace's inbox (local only, never synced). */
  const [roughNotes, setRoughNotes] = useState<RoughNote[]>([]);
  const [roughRequest, setRoughRequest] = useState<RoughNotesRequest | null>(null);
  // On a phone the inbox is a tab of MobileShell: asking for it switches to that tab (`seq` changes
  // on each ask). On a desktop it's a view of the rough notes dialog.
  const [inboxTabRequest, setInboxTabRequest] = useState<{ seq: number } | null>(null);

  // Toast helper
  const showToast = (text: string, type: "success" | "error" | "info" = "info") => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Responsive device view detection (Mobile vs Desktop). A phone keeps the phone layout when it's
  // turned on its side (wider than 768 then, but short and touch-driven); MobileShell lays it out
  // for landscape. Tablets and desktop windows get the desktop layout.
  const [layout, setLayout] = useState<LayoutMode>(currentLayout);
  const isMobile = layout === "phone";
  const isTablet = layout === "tablet";

  // Pins and recently opened items belong to the open workspace. A layout effect, so the
  // dashboard never paints the previous workspace's items.
  const quickAccessWorkspace = status?.branch ?? "";
  useLayoutEffect(() => setQuickAccessScope(vaultPath, quickAccessWorkspace), [vaultPath, quickAccessWorkspace]);

  useEffect(() => {
    const handleResize = () => {
      setLayout(currentLayout());
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // The phone layout has its own palette and type (index.css, html.m-theme); the system bars follow it.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("m-theme", isMobile);
    document.documentElement.classList.toggle("t-theme", isTablet);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#101113");
  }, [isMobile, isTablet]);

  // 1. Refresh repository and file status
  const refreshStatus = useCallback(async (path = vaultPath) => {
    try {
      const currentStatus = await NoeticBridge.getRepoStatus(path);
      setStatus(currentStatus);
    } catch (err) {
      console.error("Failed to get repo status:", err);
    }
  }, [vaultPath]);

  // 2. Refresh file list from disk
  const refreshFiles = useCallback(async (path = vaultPath) => {
    try {
      const list = await NoeticBridge.listVaultFiles(path);
      setFiles(list);

      // Re-index vault files in memory
      vaultIndex.reindex(list.map((f) => f.path));

      // Keep the backlinks graph in step with the folder. Only notes that changed on disk since
      // they were last read are read again, so a refresh after one edit doesn't re-read them all.
      const indexed = indexedNotesRef.current;
      const seen = new Set<string>();
      list.forEach((entry) => {
        if (entry.is_directory || !(entry.path.endsWith(".md") || entry.path.endsWith(".canvas"))) return;
        seen.add(entry.path);
        const stamp = `${path}:${entry.modified_ms}:${entry.size_bytes}`;
        if (indexed.get(entry.path) === stamp) return;
        indexed.set(entry.path, stamp);
        NoeticBridge.readFileContent(`${path}/${entry.path}`)
          .then((content) => backlinksGraph.updateFileLinks(entry.path, content))
          .catch(() => {
            // Not read: try again on the next refresh.
            if (indexed.get(entry.path) === stamp) indexed.delete(entry.path);
          });
      });
      for (const known of indexed.keys()) {
        if (!seen.has(known)) indexed.delete(known);
      }

      // If currently active file no longer exists or is a directory, reset to dashboard
      // Read through the ref: a rename updates it right away, while this callback's own
      // `activeFilePath` would still be the old name and wrongly close the renamed note.
      const current = activeFilePathRef.current;
      if (current) {
        const stillExists = list.some((f) => f.path === current && !f.is_directory);
        if (!stillExists) {
          setActiveFilePath(null);
          setActiveFileContent("");
        }
      }
    } catch (err) {
      console.error("Failed to list vault files:", err);
    }
  }, [vaultPath, activeFilePath]);

  // Rough notes: each workspace has its own inbox, read again whenever something may have changed it.
  const roughWorkspace = status?.branch ?? "";
  const refreshRoughNotes = useCallback(async () => {
    try {
      const list = await NoeticBridge.listRoughNotes(vaultPath, roughWorkspace);
      setRoughNotes(list.map((f) => parseRoughNote(f.path, f.content, f.modified_ms)));
    } catch (err) {
      console.error("Failed to read the rough notes inbox:", err);
    }
  }, [vaultPath, roughWorkspace]);
  const refreshRoughNotesRef = useRef(refreshRoughNotes);
  refreshRoughNotesRef.current = refreshRoughNotes;
  useEffect(() => {
    void refreshRoughNotes();
  }, [refreshRoughNotes]);

  // Suggestions for filing come from an embedding model in the app (not in a plain browser). Its
  // index is brought up to date after saves and syncs, so filing finds it ready.
  const [suggestionsOn, setSuggestionsOn] = useState(false);
  useEffect(() => {
    void NoeticBridge.suggestionsAvailable().then(setSuggestionsOn);
  }, []);
  const indexTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshNoteIndex = useCallback(
    (delayMs = 0) => {
      if (!suggestionsOn) return;
      if (indexTimerRef.current) clearTimeout(indexTimerRef.current);
      indexTimerRef.current = setTimeout(() => {
        void NoeticBridge.refreshNoteIndex(vaultPath, roughWorkspace).catch((err) => console.warn("Suggestions index:", err));
      }, delayMs);
    },
    [suggestionsOn, vaultPath, roughWorkspace]
  );
  const refreshNoteIndexRef = useRef(refreshNoteIndex);
  refreshNoteIndexRef.current = refreshNoteIndex;
  useEffect(() => refreshNoteIndex(3000), [refreshNoteIndex]);

  const suggestNotes = useCallback(
    async (text: string, onProgress: (p: { done: number; total: number }) => void): Promise<SuggestionResult> => {
      const poll = setInterval(() => {
        void NoeticBridge.indexProgress()
          .then((p) => p && onProgress(p))
          .catch(() => {});
      }, 400);
      try {
        const scores = await NoeticBridge.scoreNotes(vaultPath, roughWorkspace, formatRoughContent(text));
        const notes = filesRef.current.filter((f) => !f.is_directory && /\.(md|canvas)$/.test(f.path)).map((f) => f.path);
        const { children } = buildNoteHierarchy(notes, (p) => backlinksGraph.getForwardLinks(p).map((t) => t.target));
        return { suggestions: suggestionsFrom(new Map(scores.map((s) => [s.path, s.score])), children) };
      } finally {
        clearInterval(poll);
      }
    },
    [vaultPath, roughWorkspace]
  );

  const logFilingChoice = useCallback(
    (text: string, choice: FilingChoice) => {
      if (!suggestionsOn) return;
      const chosen = choice.action === "append" ? choice.target : choice.action === "link" ? choice.parent : "";
      void NoeticBridge.logFilingChoice(roughWorkspace, formatRoughContent(text), chosen, choice.action).catch(() => {});
    },
    [suggestionsOn, roughWorkspace]
  );

  const roughIO = useMemo<FilingIO>(
    () => ({
      read: (p) => NoeticBridge.readFileContent(`${vaultPath}/${p}`).catch(() => null),
      write: (p, text) => NoeticBridge.writeFileContent(`${vaultPath}/${p}`, text),
      remove: (p) => NoeticBridge.deleteFile(vaultPath, p),
    }),
    [vaultPath]
  );

  const openInbox = () => {
    if (isMobile || isTablet) setInboxTabRequest((r) => ({ seq: (r?.seq ?? 0) + 1 }));
    else setRoughRequest({ view: "inbox" });
  };
  const openInboxRef = useRef(openInbox);
  openInboxRef.current = openInbox;

  // "Share to Noetic" (Android): text shared from another app waits in MainActivity.kt until the
  // page takes it, once the open workspace is known. Each share becomes a pending rough note.
  const statusLoaded = status !== null;
  useEffect(() => {
    const bridge = (window as unknown as { NoeticAndroid?: { takeSharedText?: () => string } }).NoeticAndroid;
    if (!statusLoaded || !bridge?.takeSharedText) return;
    const take = async () => {
      let texts: string[] = [];
      try {
        texts = JSON.parse(bridge.takeSharedText!() || "[]");
      } catch {
        return;
      }
      if (texts.length === 0) return;
      try {
        const start = Date.now();
        for (const [i, text] of texts.entries()) {
          const note = newRoughNote(roughWorkspace, new Date(start + i), text);
          await roughIO.write(note.path, serializeRoughNote(note));
        }
        await refreshRoughNotes();
        openInboxRef.current();
        showToast(texts.length === 1 ? "Shared text added to your inbox." : `${texts.length} shared texts added to your inbox.`, "success");
      } catch (err) {
        showToast(`Couldn't keep the shared text: ${err instanceof Error ? err.message : String(err)}`, "error");
      }
    };
    void take();
    const onVisible = () => !document.hidden && void take();
    window.addEventListener("noetic-shared-text", take);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("noetic-shared-text", take);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusLoaded, roughWorkspace, roughIO, refreshRoughNotes]);

  // Home screen widgets (Android). The gallery widget lists this workspace's pins, and the rough
  // note widget's box writes into this workspace's inbox, so both are told whenever those change.
  const quickAccess = useQuickAccess();
  useEffect(() => {
    if (!statusLoaded || !widgetsAvailable()) return;
    const existing = new Map(notesOnly.map((f) => [f.path, f.is_directory] as const));
    pushWidgetState({
      vault: vaultPath,
      workspace: roughWorkspace,
      inbox: inboxFolder(roughWorkspace),
      items: widgetItems(quickAccess.pins, existing),
    });
  }, [statusLoaded, vaultPath, roughWorkspace, quickAccess.pins, notesOnly]);

  // A rough note typed in the widget's box is written while the app is closed or in the
  // background: the inbox is read again when the app comes back.
  useEffect(() => {
    if (!widgetsAvailable()) return;
    const onVisible = () => !document.hidden && void refreshRoughNotesRef.current();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // A pinned item tapped in the gallery widget: MainActivity.kt keeps it until the page takes it,
  // once the notes are listed.
  const [folderRequest, setFolderRequest] = useState<{ path: string; seq: number } | null>(null);
  const handleSelectFileRef = useRef<(relPath: string) => void>(() => {});
  useEffect(() => {
    if (!statusLoaded || isLoading || !widgetsAvailable()) return;
    const take = () => {
      const item = takeOpenItem();
      if (!item) return;
      const entry = filesRef.current.find((f) => f.path === item.path);
      if (!entry) {
        showToast("That pinned item isn't in this workspace any more.", "info");
        return;
      }
      setRoughRequest(null);
      if (entry.is_directory) {
        handleSelectFileRef.current("");
        setFolderRequest((prev) => ({ path: entry.path, seq: (prev?.seq ?? 0) + 1 }));
      } else {
        handleSelectFileRef.current(entry.path);
      }
    };
    take();
    const onVisible = () => !document.hidden && take();
    window.addEventListener("noetic-open-item", take);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("noetic-open-item", take);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusLoaded, isLoading]);

  // 3. Initialize vault on startup
  useEffect(() => {
    const initVault = async () => {
      setIsLoading(true);
      try {
        const info = await NoeticBridge.initOrOpenVault();
        setVaultPath(info.path);
        await Promise.all([refreshFiles(info.path), refreshStatus(info.path)]);
        if (!info.remote_url) {
          setIsOnboardingOpen(true);
        } else {
          // Signed in before, but setup stopped before a workspace was created or chosen.
          const current = await NoeticBridge.getRepoStatus(info.path).catch(() => null);
          if (current && !current.branch) setIsWorkspaceOpen(true);
          // A sign-in from before automatic renewal can't renew itself; if GitHub has already
          // let it lapse, ask once for a fresh sign-in (which then never expires) instead of
          // letting saves and syncs fail.
          else if ((await GitHubService.checkSignIn()) === "needs-sign-in") {
            reSigningInRef.current = true;
            setIsOnboardingOpen(true);
            showToast("Sign in to GitHub once more to keep syncing. You won't be asked again.", "info");
          }
        }
      } catch (err) {
        console.error("Startup failed:", err);
        showToast(`Noetic couldn't open your notes folder: ${err}`, "error");
      } finally {
        setIsLoading(false);
      }
    };

    initVault();
  }, []);

  // Periodic status check (every 12 seconds) while the app is on screen; it catches up as soon as
  // the app is shown again.
  useEffect(() => {
    const interval = setInterval(() => {
      if (!document.hidden) refreshStatus();
    }, 12000);
    const onVisible = () => {
      if (!document.hidden) refreshStatus();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshStatus]);

  // 4. File selection and reading
  const handleSelectFile = async (relPath: string, options?: OpenFileOptions) => {
    if (!relPath) {
      setActiveFilePath(null);
      setActiveFileContent("");
      return;
    }
    // Prevent opening directories as notes
    const entry = files.find((f) => f.path === relPath);
    if (entry?.is_directory) {
      return;
    }
    try {
      const fullPath = `${vaultPath}/${relPath}`;
      const content = await NoeticBridge.readFileContent(fullPath);
      const previous = activeFilePathRef.current;
      setActiveFileContent(content);
      setActiveFilePath(relPath);
      setOpenTabs((tabs) => {
        if (tabs.includes(relPath)) return tabs;
        const slot = previous ? tabs.indexOf(previous) : -1;
        // New tab requested, or nothing to reuse: add a tab next to the current one.
        if (options?.newTab || slot === -1) {
          const next = [...tabs];
          next.splice(slot === -1 ? tabs.length : slot + 1, 0, relPath);
          return next;
        }
        return tabs.map((t, i) => (i === slot ? relPath : t));
      });
      backlinksGraph.updateFileLinks(relPath, content);
      recordOpened(relPath, false);
    } catch (err) {
      console.error("Failed to read file:", err);
      showToast(`Error reading file: ${err}`, "error");
    }
  };
  handleSelectFileRef.current = (relPath: string) => void handleSelectFile(relPath);

  const handleCloseTab = (relPath: string) => {
    const index = openTabs.indexOf(relPath);
    if (index === -1) return;
    const remaining = openTabs.filter((t) => t !== relPath);
    setOpenTabs(remaining);
    if (activeFilePath === relPath) {
      // Closing the visible tab: show its neighbour, or the dashboard when it was the last one.
      const neighbour = remaining[Math.min(index, remaining.length - 1)];
      handleSelectFile(neighbour ?? "");
    }
  };

  // Tabs whose file is gone (deleted here, or removed by a pull) are dropped.
  useEffect(() => {
    if (files.length === 0) return;
    const existing = new Set(files.filter((f) => !f.is_directory).map((f) => f.path));
    setOpenTabs((tabs) => {
      const next = tabs.filter((t) => existing.has(t));
      return next.length === tabs.length ? tabs : next;
    });
  }, [files]);

  // 5. Debounced Disk Write (Rule 2: 500ms write directly to disk, dirtying worktree)
  const handleDebouncedSave = async (relPath: string, newContent: string) => {
    try {
      // A save can arrive just after its note was closed, switched away from, or deleted (the
      // editor flushes pending edits when it is torn down). Never recreate a deleted file, and
      // never let a background note's text replace what the visible note shows.
      const isActive = activeFilePathRef.current === relPath;
      if (!isActive && !filesRef.current.some((f) => f.path === relPath)) return;
      const fullPath = `${vaultPath}/${relPath}`;
      if (isActive) activeFileContentRef.current = newContent;
      await NoeticBridge.writeFileContent(fullPath, newContent);
      if (activeFilePathRef.current === relPath) setActiveFileContent(newContent);
      backlinksGraph.updateFileLinks(relPath, newContent);
      // A note left open is committed and uploaded after 5 minutes without typing.
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => void autoSyncRef.current("idle"), IDLE_SYNC_MS);
      // The saved note is embedded again for suggestions once typing pauses.
      refreshNoteIndexRef.current(5000);
      // Refresh the status so the unsaved indicator (`•`) shows right away
      await refreshStatus();
    } catch (err) {
      console.error("Failed to write to disk:", err);
      showToast(`Disk write failed: ${err}`, "error");
    }
  };

  /** Shows the open note as it is on disk now. Without this its editor would keep the text from
   * before the sync and write that back over the synced note with the next autosave. */
  const reloadActiveNote = async () => {
    const path = activeFilePathRef.current;
    if (!path) return;
    const content = await NoeticBridge.readFileContent(`${vaultPath}/${path}`).catch(() => null);
    // Deleted by the sync: refreshFiles closes it.
    // Same as what the editor opened or last wrote: leave it, the user may be typing.
    if (content === null || content === activeFileContentRef.current || activeFilePathRef.current !== path) return;
    setActiveFileContent(content);
    setEditorVersion((v) => v + 1);
    backlinksGraph.updateFileLinks(path, content);
  };

  /** Runs something that may change notes on disk: pending typing is written first, and typing is
   * paused while `lock` is set so an autosave can't land in the middle of it. */
  const withNotesOnDisk = async <T,>(lock: boolean, run: () => Promise<T>): Promise<T> => {
    const root = document.getElementById("root");
    if (lock) root?.setAttribute("inert", "");
    try {
      await flushPendingEdits();
      try {
        return await run();
      } finally {
        await reloadActiveNote();
        await Promise.all([refreshStatus(), refreshFiles()]);
      }
    } finally {
      if (lock) root?.removeAttribute("inert");
    }
  };

  const showNotices = (notices: string[]) => {
    if (notices.length > 0) showToast(notices.join(" "), "info");
  };

  // 6. Sync: commits, brings in updates from other devices, combines and uploads. Typing isn't
  // paused: the open note is never changed by a sync (an update to it waits for its banner).
  // Started by the Sync now button, or automatically (see `autoSync`), which stays quiet unless
  // there is something new to say.
  const handleSyncNow = async (reason: SyncReason = "manual") => {
    if (syncingRef.current) {
      if (reason === "manual" || !queuedSyncRef.current) queuedSyncRef.current = reason;
      return;
    }
    const manual = reason === "manual";
    syncingRef.current = true;
    if (manual) setIsLoading(true);
    else setAutoSyncing(true);
    try {
      const result = await withNotesOnDisk(false, () => NoeticBridge.syncNow(vaultPath, activeFilePathRef.current));
      // Reaching the cloud is what counts here: a conflict is not a connection problem.
      setSyncProblem(null);
      warnedOverdueRef.current = false;
      // A conflict doesn't open the resolver: the note is marked and the user opens it from there.
      const newConflicts = result.conflicts.length > knownConflictsRef.current;
      knownConflictsRef.current = result.conflicts.length;
      if (manual) showToast(result.message, result.conflicts.length > 0 ? "info" : "success");
      else if (newConflicts) showToast(result.message, "info");
      showNotices(result.notices);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (statusRef.current?.remote_url && statusRef.current.branch) {
        const previous = syncProblemRef.current;
        const signInRefused = isAuthError(err) || msg === SIGN_IN_AGAIN_MESSAGE;
        const problem = problemFrom(msg, signInRefused, previous);
        setSyncProblem(problem);
        const overdue = failingForADay(problem);
        if (manual) {
          showToast(overdue ? `${msg} Nothing has been uploaded for over a day.` : msg, "error");
        } else if (overdue && !warnedOverdueRef.current) {
          // Offline now and then is normal; only a day of it is worth interrupting for.
          warnedOverdueRef.current = true;
          showToast(`Nothing has been uploaded for over a day. ${msg}`, "error");
        } else if (problem.kind === "sign-in" ? previous?.kind !== "sign-in" : problem.kind === "other" && previous?.message !== msg && !/being edited while syncing/.test(msg)) {
          showToast(msg, "error");
        }
      } else if (manual) {
        showToast(msg, "error");
      }
    } finally {
      // A sync deletes filed rough notes whose changes it uploaded, and may bring in notes to embed.
      void refreshRoughNotesRef.current();
      refreshNoteIndexRef.current(1000);
      syncingRef.current = false;
      lastSyncAtRef.current = Date.now();
      if (manual) setIsLoading(false);
      else setAutoSyncing(false);
      const next = queuedSyncRef.current;
      queuedSyncRef.current = null;
      // An automatic one checks again whether it is still needed (two leave events, say).
      if (next) void (next === "manual" ? handleSyncNow(next) : autoSyncRef.current(next));
    }
  };

  /**
   * Syncs without being asked (SPEC 4.1, 4.2): on launch, on returning to the app or its window,
   * when the connection comes back, and on leaving (a note, the app or its window, or 5 minutes
   * without typing). Leaving only syncs when something is waiting to upload.
   */
  const autoSync = async (reason: SyncReason) => {
    if (!vaultPath || isOnboardingOpenRef.current) return;
    if (!mayAutoSync(reason, statusRef.current, syncProblemRef.current, lastSyncAtRef.current)) return;
    if (LEAVING.has(reason)) {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      await flushPendingEdits();
      if (!hasWaitingUploads(await NoeticBridge.getRepoStatus(vaultPath).catch(() => null))) return;
    }
    await handleSyncNow(reason);
  };
  const autoSyncRef = useRef(autoSync);
  autoSyncRef.current = autoSync;

  // On launch, and whenever another workspace is opened: bring it up to date.
  const syncedWorkspaceRef = useRef("");
  useEffect(() => {
    const key = status?.remote_url && status.branch ? `${vaultPath}:${status.branch}` : "";
    if (!key || key === syncedWorkspaceRef.current) return;
    syncedWorkspaceRef.current = key;
    void autoSyncRef.current("launch");
  }, [vaultPath, status?.remote_url, status?.branch]);

  // Leaving and returning: the app going to the background (or its window losing focus), and the
  // connection coming back.
  useEffect(() => {
    const onVisibility = () => void autoSyncRef.current(document.hidden ? "leave" : "return");
    const onBlur = () => void autoSyncRef.current("leave");
    const onFocus = () => void autoSyncRef.current("return");
    const onOnline = () => void autoSyncRef.current("reconnect");
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  /** Opens the resolver on the notes waiting for a version to be chosen (`path`: just that one). */
  const handleOpenConflicts = async (path?: string) => {
    try {
      await flushPendingEdits();
      const all = await NoeticBridge.getConflicts(vaultPath);
      const shown = path ? all.filter((c) => c.path === path) : all;
      if (shown.length === 0) {
        showToast("Nothing needs a choice any more.", "info");
        await refreshStatus();
        return;
      }
      setConflictedFiles(shown);
      setIsConflictModalOpen(true);
    } catch (err) {
      showToast(`Couldn't open the conflict: ${err}`, "error");
    }
  };

  // 9. Conflict Resolution Apply
  const handleApplyResolutions = async (resolutions: ConflictResolution[]) => {
    setIsLoading(true);
    try {
      // Tied to the versions that were shown, so a newer one is never replaced unseen.
      const shown = new Map(conflictedFiles.map((c) => [c.path, c.remote_id]));
      const tied = resolutions.map((r) => ({ ...r, remote_id: r.remote_id ?? shown.get(r.path) }));
      await withNotesOnDisk(true, () => NoeticBridge.resolveConflicts(vaultPath, tied));
      setIsConflictModalOpen(false);
      setConflictedFiles([]);
      // Upload the chosen versions.
      await handleSyncNow();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(msg, "error");
      setIsConflictModalOpen(false);
    } finally {
      setIsLoading(false);
    }
  };

  /** Brings a waiting update into a note, merged with what was typed meanwhile. */
  const handleApplyUpdate = async (path: string) => {
    try {
      // Locked when it is the open note, so no keystroke lands between reading and rewriting it.
      const result = await withNotesOnDisk(path === activeFilePathRef.current, () => NoeticBridge.applyUpdate(vaultPath, path));
      if (!result.success) showToast(result.message, "info");
      showNotices(result.notices);
    } catch (err) {
      showToast(`Couldn't bring in the update: ${err}`, "error");
    }
  };

  const handleSettleMerge = async (path: string, undo: boolean) => {
    try {
      await withNotesOnDisk(undo, () => NoeticBridge.settleMerge(vaultPath, path, undo));
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  // An update waiting for a note is brought in once the note is closed.
  const statusFilesRef = useRef(status?.files ?? []);
  statusFilesRef.current = status?.files ?? [];
  const previousNoteRef = useRef<string | null>(null);
  useEffect(() => {
    const previous = previousNoteRef.current;
    previousNoteRef.current = activeFilePath;
    if (!previous || previous === activeFilePath) return;
    const updateWaiting = statusFilesRef.current.some((f) => f.path === previous && f.update_waiting);
    void (async () => {
      if (updateWaiting) await handleApplyUpdate(previous);
      await autoSyncRef.current("note-closed");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFilePath]);

  const activeNoteStatus = activeFilePath ? status?.files.find((f) => f.path === activeFilePath) : undefined;
  const noteBanner = (
    <NoteSyncBanner
      status={activeNoteStatus}
      busy={isLoading}
      onApplyUpdate={() => activeFilePath && handleApplyUpdate(activeFilePath)}
      onChooseVersion={() => activeFilePath && handleOpenConflicts(activeFilePath)}
      onUndoMerge={() => activeFilePath && handleSettleMerge(activeFilePath, true)}
      onKeepMerge={() => activeFilePath && handleSettleMerge(activeFilePath, false)}
    />
  );

  // 10. File & Folder Management (Create, Delete, Rename)
  const handleCreateFile = async (name: string, options?: OpenFileOptions) => {
    try {
      await NoeticBridge.createFile(vaultPath, name);
      await Promise.all([refreshFiles(), refreshStatus()]);
      handleSelectFile(name, options);
      showToast(`Created ${name}`, "success");
    } catch (err) {
      showToast(`Failed to create file: ${err}`, "error");
    }
  };

  const handleCreateFolder = async (folderPath: string) => {
    try {
      await NoeticBridge.createFolder(vaultPath, folderPath);
      await Promise.all([refreshFiles(), refreshStatus()]);
      showToast(`Created folder "${folderPath}"`, "success");
    } catch (err) {
      showToast(`Failed to create folder: ${err}`, "error");
    }
  };

  const handleDeleteFile = async (relPath: string) => {
    try {
      await NoeticBridge.deleteFile(vaultPath, relPath);
      vaultIndex.remove(relPath);
      backlinksGraph.removeFileLinks(relPath);
      removeFromQuickAccess(relPath);

      const isGone = (p: string) => p === relPath || p.startsWith(relPath + "/");
      setOpenTabs((tabs) => tabs.filter((t) => !isGone(t)));
      if (activeFilePath && isGone(activeFilePath)) {
        setActiveFilePath(null);
        setActiveFileContent("");
      }
      await Promise.all([refreshFiles(), refreshStatus()]);
      showToast(`Deleted ${relPath}`, "info");
    } catch (err) {
      showToast(`Failed to delete: ${err}`, "error");
    }
  };

  /**
   * Renames a file or folder. Returns false when refused or failed. `fromTitle` means the user
   * edited the note's inline title, so no "Renamed" toast is needed.
   */
  const handleRenameFile = async (
    oldPath: string,
    newPath: string,
    options?: { fromTitle?: boolean }
  ): Promise<boolean> => {
    if (oldPath === newPath) return true;
    // The filesystem rename overwrites silently, so a taken name must be refused here. Compared
    // case-insensitively (macOS, Windows), except for the entry being renamed itself.
    const taken = filesRef.current.some(
      (f) => f.path !== oldPath && f.path.toLowerCase() === newPath.toLowerCase()
    );
    if (taken) {
      showToast(`"${newPath}" already exists. Pick a different name.`, "error");
      return false;
    }
    try {
      const result = await renameFileWithWikilinks(oldPath, newPath, {
        readFile: (filePath) => NoeticBridge.readFileContent(`${vaultPath}/${filePath}`),
        writeFile: (filePath, content) => NoeticBridge.writeFileContent(`${vaultPath}/${filePath}`, content),
        renameFile: (oldP, newP) => NoeticBridge.renameFile(vaultPath, oldP, newP),
      });

      const renamed = (p: string) =>
        p === oldPath ? newPath : p.startsWith(oldPath + "/") ? newPath + p.slice(oldPath.length) : p;
      setOpenTabs((tabs) => tabs.map(renamed));
      renameInQuickAccess(oldPath, newPath);
      if (activeFilePath) activeFilePathRef.current = renamed(activeFilePath);
      if (activeFilePath === oldPath) {
        setActiveFilePath(newPath);
      } else if (activeFilePath && activeFilePath.startsWith(oldPath + "/")) {
        setActiveFilePath(newPath + activeFilePath.slice(oldPath.length));
      }
      await Promise.all([refreshFiles(), refreshStatus()]);

      if (result.totalLinksUpdated > 0) {
        showToast(
          `Renamed to ${newPath} & updated ${result.totalLinksUpdated} wikilink${result.totalLinksUpdated === 1 ? "" : "s"} across ${result.affectedFiles.length} note${result.affectedFiles.length === 1 ? "" : "s"}!`,
          "success"
        );
      } else if (!options?.fromTitle) {
        showToast(`Renamed to ${newPath}`, "success");
      }
      return true;
    } catch (err) {
      showToast(`Failed to rename: ${err}`, "error");
      return false;
    }
  };

  // 11. Workspaces: a switch replaces every note in the folder, so open notes are closed.
  const handleWorkspaceSwitched = async (workspace: string, newStatus: RepoStatusPayload, created: boolean) => {
    setStatus(newStatus);
    setOpenTabs([]);
    setActiveFilePath(null);
    setActiveFileContent("");
    await refreshFiles();
    showToast(created ? `Workspace "${workspace}" created.` : `Switched to "${workspace}".`, "success");
  };

  /** After signing in (or changing account) this device is pointed at that account's storage. */
  const handleAccountChanged = async () => {
    if (GitHubService.getStoredGitHubAuth()) {
      try {
        const list = await GitHubService.setUpStorage(vaultPath);
        if (!list.current) setIsWorkspaceOpen(true);
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), "error");
      }
    }
    await Promise.all([refreshFiles(), refreshStatus()]);
  };

  const handleSignedIn = () => {
    setIsOnboardingOpen(false);
    if (syncProblemRef.current?.kind === "sign-in") setSyncProblem(null);
    if (reSigningInRef.current) {
      // Same account, same storage: just carry on with the renewed sign-in.
      reSigningInRef.current = false;
      showToast("Signed in. Saving and syncing are back on.", "success");
      void refreshStatus();
      return;
    }
    setIsWorkspaceOpen(true);
  };

  // 12. State simulation handler for instant testing
  const handleSimulateState = async (stateType: string) => {
    switch (stateType) {
      case "clean_synced":
        NoeticBridge.resetMockState();
        break;
      case "dirty_synced":
        NoeticBridge.resetMockState();
        if (activeFilePath) {
          await NoeticBridge.writeFileContent(`${vaultPath}/${activeFilePath}`, activeFileContent + "\n\n// Local edit");
        }
        break;
      case "clean_behind":
        NoeticBridge.resetMockState();
        NoeticBridge.simulateRemoteAhead(3);
        break;
      case "dirty_behind":
        NoeticBridge.resetMockState();
        NoeticBridge.simulateRemoteAhead(2);
        if (activeFilePath) {
          await NoeticBridge.writeFileContent(`${vaultPath}/${activeFilePath}`, activeFileContent + "\n\n// Local edit");
        }
        break;
      case "ahead_offline":
        NoeticBridge.simulateOfflineCommit();
        break;
      case "conflict_trigger":
        // Set ConflictTest.md dirty and remote ahead
        NoeticBridge.simulateRemoteAhead(1);
        await NoeticBridge.writeFileContent(
          `${vaultPath}/ConflictTest.md`,
          "# Project Roadmap\n- Milestone 1: Core Engine\n- Milestone 2: LOCAL UPDATE (Added Offline Local-First Worktree)\n- Milestone 3: Platform Release"
        );
        await handleSyncNow();
        break;
    }
    await refreshStatus();
  };

  const conflictsOpened = useOpenedOnce(isConflictModalOpen);
  const onboardingOpened = useOpenedOnce(isOnboardingOpen);
  const accountSettingsOpened = useOpenedOnce(isAccountSettingsOpen);
  const assetsOpened = useOpenedOnce(isAssetsOpen);
  const workspaceOpened = useOpenedOnce(isWorkspaceOpen);
  const previewOpened = useOpenedOnce(!!previewImage);

  const inboxPage = (
    <Suspense fallback={null}>
      <InboxPage
        notes={roughNotes}
        files={notesOnly}
        workspace={roughWorkspace}
        io={roughIO}
        runChange={(change) => withNotesOnDisk(true, change)}
        onInboxChanged={refreshRoughNotes}
        onNew={() => setRoughRequest({ view: "capture" })}
        onEdit={(path) => setRoughRequest({ view: "capture", path })}
        onFile={(path) => setRoughRequest({ view: "file", path })}
        onOpenNote={(path) => void handleSelectFile(path)}
        showToast={showToast}
      />
    </Suspense>
  );
  // Sign-in and choosing versions in dialogs: the desktop's, used by the tablet too.
  const desktopDialogs = (
    <>
      {/* Visual 3-Way Conflict Resolver Modal */}
      {conflictsOpened ? (
        <Suspense fallback={null}>
          <ConflictResolverModal
            conflicts={conflictedFiles}
            isOpen={isConflictModalOpen}
            onClose={() => setIsConflictModalOpen(false)}
            onApplyResolutions={handleApplyResolutions}
          />
        </Suspense>
      ) : null}

      {/* Sign-in (desktop) */}
      {onboardingOpened ? (
        <Suspense fallback={null}>
          <OnboardingModal
            isOpen={isOnboardingOpen}
            onAuthenticated={handleSignedIn}
            onCancel={() => setIsOnboardingOpen(false)}
          />
        </Suspense>
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col h-app w-screen overflow-hidden bg-page text-white select-none">
      <Suspense fallback={null}>
        {isMobile ? (
          // ================= ANDROID MOBILE LAYOUT (STITCH REDESIGN) =================
          <>
            <MobileShell
              vaultPath={vaultPath}
              files={files}
              status={status}
              activeFilePath={activeFilePath}
              activeFileContent={activeFileContent}
              editorVersion={editorVersion}
              isLoading={isLoading || autoSyncing}
              onSelectFile={handleSelectFile}
              onDebouncedSave={handleDebouncedSave}
              onCreateFile={handleCreateFile}
              onCreateFolder={handleCreateFolder}
              onDeleteFile={handleDeleteFile}
              onRenameFile={handleRenameFile}
              syncProblem={syncProblem}
              onSync={() => void handleSyncNow()}
              onOpenConflicts={handleOpenConflicts}
              noteBanner={noteBanner}
              onOpenWorkspaces={() => setIsWorkspaceOpen(true)}
              onOpenOnboarding={() => setIsOnboardingOpen(true)}
              onOpenAccountSettings={() => setIsAccountSettingsOpen(true)}
              onOpenAssets={() => setIsAssetsOpen(true)}
              onNewRoughNote={() => setRoughRequest({ view: "capture" })}
              inboxTabRequest={inboxTabRequest}
              inboxPage={inboxPage}
              inboxCount={roughNotes.filter((n) => n.status === "pending").length}
              folderRequest={folderRequest}
              onSimulateState={handleSimulateState}
              onRefreshFiles={async () => {
                await refreshFiles(vaultPath);
              }}
              onPreviewImage={(src, alt, title) => setPreviewImage({ src, alt, title })}
            />


            {/* Android Conflict Resolution View */}
            {conflictsOpened ? (
              <Suspense fallback={null}>
                <MobileConflictView
                  conflicts={conflictedFiles}
                  isOpen={isConflictModalOpen}
                  onClose={() => setIsConflictModalOpen(false)}
                  onApplyResolutions={handleApplyResolutions}
                />
              </Suspense>
            ) : null}

            {/* Android sign-in */}
            {onboardingOpened ? (
              <Suspense fallback={null}>
                <MobileOnboardingView
                  isOpen={isOnboardingOpen}
                  onAuthenticated={handleSignedIn}
                  onCancel={() => setIsOnboardingOpen(false)}
                />
              </Suspense>
            ) : null}
          </>
        ) : isTablet ? (
          // ================= ANDROID TABLET LAYOUT =================
          <>
            <TabletShell
              vaultPath={vaultPath}
              files={files}
              status={status}
              activeFilePath={activeFilePath}
              activeFileContent={activeFileContent}
              editorVersion={editorVersion}
              isLoading={isLoading || autoSyncing}
              onSelectFile={handleSelectFile}
              onDebouncedSave={handleDebouncedSave}
              onCreateFile={handleCreateFile}
              onCreateFolder={handleCreateFolder}
              onDeleteFile={handleDeleteFile}
              onRenameFile={handleRenameFile}
              syncProblem={syncProblem}
              onSync={() => void handleSyncNow()}
              onOpenConflicts={handleOpenConflicts}
              noteBanner={noteBanner}
              onOpenWorkspaces={() => setIsWorkspaceOpen(true)}
              onOpenOnboarding={() => setIsOnboardingOpen(true)}
              onOpenAccountSettings={() => setIsAccountSettingsOpen(true)}
              onOpenAssets={() => setIsAssetsOpen(true)}
              onNewRoughNote={() => setRoughRequest({ view: "capture" })}
              inboxTabRequest={inboxTabRequest}
              inboxPage={inboxPage}
              inboxCount={roughNotes.filter((n) => n.status === "pending").length}
              folderRequest={folderRequest}
              onRefreshFiles={async () => {
                await refreshFiles(vaultPath);
              }}
              onPreviewImage={(src, alt, title) => setPreviewImage({ src, alt, title })}
            />
            {desktopDialogs}
          </>
        ) : (
          // ================= DESKTOP WORKSPACE LAYOUT =================
          <>
            {/* Top Bar with live sync status and Sync now */}
            <TopBar
              status={status}
              isLoading={isLoading || autoSyncing}
              syncProblem={syncProblem}
              onSync={() => void handleSyncNow()}
              onOpenConflicts={() => handleOpenConflicts()}
              onOpenWorkspaces={() => setIsWorkspaceOpen(true)}
              onOpenOnboarding={() => setIsOnboardingOpen(true)}
              onNewRoughNote={() => setRoughRequest({ view: "capture" })}
              onOpenInbox={() => setRoughRequest({ view: "inbox" })}
              inboxCount={roughNotes.filter((n) => n.status === "pending").length}
              onSimulateState={handleSimulateState}
              onGoToDashboard={() => {
                setActiveFilePath(null);
                setActiveFileContent("");
              }}
            />

            {/* Main Workspace (Sidebar + CodeMirror Editor / Dashboard) */}
            <div className="flex-1 flex overflow-hidden">
              {/* Sidebar file tree with sync status badges */}
              <Sidebar
                vaultPath={vaultPath}
                files={files}
                fileStatuses={status?.files || []}
                activeFilePath={activeFilePath}
                onSelectFile={handleSelectFile}
                onCreateFile={handleCreateFile}
                onCreateFolder={handleCreateFolder}
                onDeleteFile={handleDeleteFile}
                onRenameFile={handleRenameFile}
                onOpenSettings={() => setIsAccountSettingsOpen(true)}
                onOpenConflict={handleOpenConflicts}
                isConnected={!!status?.remote_url}
              />

              {/* CodeMirror 6 Markdown Editor OR Dashboard when no note is opened */}
              <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
                <NoteTabs
                  tabs={openTabs}
                  activePath={activeFilePath}
                  onSelect={(path) => handleSelectFile(path)}
                  onClose={handleCloseTab}
                />
                {activeFilePath ? noteBanner : null}
                {activeFilePath ? (
                  activeFilePath.endsWith(".canvas") ? (
                    <CanvasView
                      key={`${activeFilePath}:${editorVersion}`}
                      filePath={activeFilePath}
                      initialContent={activeFileContent}
                      vaultPath={vaultPath}
                      vaultFiles={files}
                      onDebouncedSave={handleDebouncedSave}
                      onOpenFile={handleSelectFile}
                      onRefreshFiles={async () => {
                        await refreshFiles(vaultPath);
                      }}
                      onPreviewImage={(src, alt, title) => setPreviewImage({ src, alt, title })}
                      onClose={() => {
                        setActiveFilePath(null);
                        setActiveFileContent("");
                      }}
                    />
                  ) : (
                    // The note is read on warm paper, as on the phone (index.css, .m-paper); the tabs,
                    // sidebar and top bar around it keep the graphite chrome.
                    <div className="m-paper relative flex-1 min-h-0 flex flex-col overflow-hidden">
                    <Editor
                      key={editorVersion}
                      filePath={activeFilePath}
                      initialContent={activeFileContent}
                      onDebouncedSave={handleDebouncedSave}
                      onRenameFile={handleRenameFile}
                      onOpenFile={handleSelectFile}
                      onCreateFile={handleCreateFile}
                      vaultPath={vaultPath}
                      vaultFiles={files}
                      onRefreshFiles={async () => {
                        await refreshFiles(vaultPath);
                      }}
                      onPreviewImage={(src, alt, title) => setPreviewImage({ src, alt, title })}
                      onClose={() => {
                        setActiveFilePath(null);
                        setActiveFileContent("");
                      }}
                      debounceMs={500}
                    />
                    </div>
                  )
                ) : (
                  <Dashboard
                    vaultPath={vaultPath}
                    files={notesOnly}
                    fileStatuses={status?.files || []}
                    onSelectFile={handleSelectFile}
                    onCreateFile={handleCreateFile}
                    onCreateFolder={handleCreateFolder}
                    status={status}
                  />
                )}
              </main>
            </div>

            {desktopDialogs}
          </>
        )}

        {/* Shared Modals for both layouts */}
        {accountSettingsOpened ? (
          <Suspense fallback={null}>
            <AccountSettingsModal
              isOpen={isAccountSettingsOpen}
              onClose={() => setIsAccountSettingsOpen(false)}
              vaultPath={vaultPath}
              onAccountChanged={handleAccountChanged}
              assetCount={files.filter((f) => !f.is_directory && isAssetPath(f.path)).length}
              onOpenAssets={() => setIsAssetsOpen(true)}
            />
          </Suspense>
        ) : null}

        {/* Uploaded images (the assets folder), opened from Settings */}
        {assetsOpened ? (
          <Suspense fallback={null}>
            <AssetsModal
              isOpen={isAssetsOpen}
              onClose={() => setIsAssetsOpen(false)}
              vaultPath={vaultPath}
              files={files}
              onPreviewImage={(src, alt, title) => setPreviewImage({ src, alt, title })}
              onDeleteFile={handleDeleteFile}
            />
          </Suspense>
        ) : null}

        {workspaceOpened ? (
          <Suspense fallback={null}>
            <WorkspaceModal
              isOpen={isWorkspaceOpen}
              onClose={() => setIsWorkspaceOpen(false)}
              vaultPath={vaultPath}
              isConnected={!!status?.remote_url}
              onSwitched={handleWorkspaceSwitched}
            />
          </Suspense>
        ) : null}

        {/* Rough notes: capture, inbox and filing */}
        {roughRequest ? (
          <Suspense fallback={null}>
            <RoughNotesScreen
              request={roughRequest}
              workspace={roughWorkspace}
              notes={roughNotes}
              files={notesOnly}
              isMobile={isMobile}
              io={roughIO}
              onClose={() => setRoughRequest(null)}
              runChange={(change) => withNotesOnDisk(true, change)}
              onInboxChanged={refreshRoughNotes}
              onOpenNote={(path) => void handleSelectFile(path)}
              showToast={showToast}
              suggest={suggestionsOn ? suggestNotes : undefined}
              onFiled={logFilingChoice}
            />
          </Suspense>
        ) : null}

        {/* Lightbox Image Preview Modal */}
        {previewOpened ? (
          <Suspense fallback={null}>
            <ImagePreviewModal
              isOpen={!!previewImage}
              src={previewImage?.src || ""}
              alt={previewImage?.alt}
              title={previewImage?.title}
              onClose={() => setPreviewImage(null)}
            />
          </Suspense>
        ) : null}
      </Suspense>

      {/* Toast Notification Pill */}
      {toastMessage && (
        <div
          role="status"
          className={`fixed z-[70] rounded-xl shadow-2xl border font-medium flex items-center gap-2 ${isMobile ? "m-toast-in" : "m-toast-up"} ${
            isMobile
              ? "left-3 right-3 top-[calc(env(safe-area-inset-top,0px)+8px)] px-4 py-3 text-sm pointer-events-none"
              : "bottom-5 left-1/2 -translate-x-1/2 max-w-[min(90vw,32rem)] px-4 py-2.5 text-xs"
          } ${
            toastMessage.type === "success"
              ? "bg-emerald-950 text-emerald-200 border-emerald-500/40"
              : toastMessage.type === "error"
              ? "bg-red-950 text-red-200 border-red-500/40"
              : "bg-sky-950 text-sky-200 border-sky-500/40"
          }`}
        >
          <span>{toastMessage.text}</span>
        </div>
      )}
    </div>
  );
}
