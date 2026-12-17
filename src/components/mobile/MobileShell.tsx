import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FC, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  FilePlus,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  Layers,
  Home,
  Inbox as InboxIcon,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  MoreHorizontal,
  MoreVertical,
  PenLine,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  Undo2,
  UploadCloud,
  User,
  X,
  Pin,
  PinOff,
  Clock,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { RepoStatusPayload, VaultEntry } from "../../types/noetic";
import { assetFiles, withoutAssets } from "../../utils/assets";
import { Editor, FORMAT_BUTTONS } from "../Editor";
import type { EditorHandle, RenameHandler } from "../Editor";
import { CanvasView } from "../canvas/LazyCanvasView";
import { describeSync } from "../../utils/syncStatus";
import type { SyncKind, SyncProblem } from "../../utils/syncStatus";
import { GitHubService } from "../../services/githubService";
import { backlinksGraph } from "../../utils/wikilinks/backlinksGraph";
import {
  CustomOrderMap,
  SortMode,
  getStoredCustomOrder,
  saveCustomOrder,
  getStoredSortMode,
  saveSortMode,
  getParentPath,
  moveItemStep,
  planDrop,
  renameInCustomOrder,
  sortTreeNodes,
} from "../../utils/customOrder";
import { useTreeDrag } from "./useTreeDrag";
import { childrenOnBranch } from "../../utils/noteHierarchy";
import { useNoteHierarchy } from "../../utils/useNoteHierarchy";
import { dashboardItems, recordOpened, togglePin, useQuickAccess } from "../../utils/quickAccess";
import type { DragItem, DropTarget } from "./useTreeDrag";
import { ConfirmSheet, Sheet, SheetAction, TextPromptSheet } from "./mobileUi";
import { PageStack, PushedScreen, inSidewaysScroller, reducedMotion, shouldCommit, usePagerSwipe } from "./gestures";
import type { StackPage } from "./gestures";
import { goBack, pushBackEntry, useBackLayer, useBackNavigation } from "../../utils/backNavigation";
import type { HistoryStatus } from "../editorHistory";

/**
 * How much of the page the on-screen keyboard covers, for browsers that draw the keyboard over
 * the page instead of making the page shorter. (The Android app makes the page shorter itself,
 * see MainActivity.kt, so there this stays 0.) Pinch-zooming also shrinks the visible area, so
 * it's ignored while zoomed.
 */
function useKeyboardOverlap(): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const covered = window.innerHeight - vv.height - vv.offsetTop;
      setOverlap(Math.abs(vv.scale - 1) < 0.01 && covered > 60 ? Math.round(covered) : 0);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return overlap;
}

/**
 * Whether the phone is on its side, and whether it's short on height too (sideways with the
 * keyboard up), when the note screen keeps only the page and the formatting bar.
 */
function useLandscape(): { landscape: boolean; cramped: boolean } {
  const read = () => {
    if (typeof window === "undefined") return { landscape: false, cramped: false };
    const landscape = !!window.matchMedia?.("(orientation: landscape)").matches;
    const height = window.visualViewport?.height ?? window.innerHeight;
    return { landscape, cramped: landscape && height < 300 };
  };
  const [state, setState] = useState(read);
  useEffect(() => {
    const update = () =>
      setState((prev) => {
        const next = read();
        return next.landscape === prev.landscape && next.cramped === prev.cramped ? prev : next;
      });
    const mq = window.matchMedia?.("(orientation: landscape)");
    mq?.addEventListener?.("change", update);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    return () => {
      mq?.removeEventListener?.("change", update);
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, []);
  return state;
}

/** Releases (takes off the history) every Back entry in a trail. */
function releaseAll(trail: { current: (() => void)[] }) {
  const releases = trail.current;
  trail.current = [];
  releases.forEach((release) => release());
}

interface MobileShellProps {
  vaultPath: string;
  files: VaultEntry[];
  status: RepoStatusPayload | null;
  activeFilePath: string | null;
  activeFileContent: string;
  editorVersion: number;
  isLoading: boolean;
  onSelectFile: (path: string) => void;
  onDebouncedSave: (path: string, content: string) => void | Promise<void>;
  onCreateFile: (name: string) => void;
  onCreateFolder: (path: string) => void;
  onDeleteFile: (path: string) => void;
  onRenameFile: RenameHandler;
  syncProblem: SyncProblem | null;
  onSync: () => void;
  /** Opens the resolver on the notes waiting for a version to be chosen (`path`: just that one). */
  onOpenConflicts: (path?: string) => void;
  /** Shown above the open note: updates from other devices, conflicts and merges. */
  noteBanner?: ReactNode;
  onOpenWorkspaces: () => void;
  onOpenOnboarding: () => void;
  onOpenAccountSettings: () => void;
  /** Opens the uploaded files (the assets folder), which is kept out of the notes list. */
  onOpenAssets?: () => void;
  /** Opens a blank rough note. */
  onNewRoughNote: () => void;
  /** The rough notes inbox, shown as the third tab (App renders it: it owns the rough notes). */
  inboxPage: ReactNode;
  /** Asks for the inbox tab (a shared text just landed there); `seq` changes on each ask. */
  inboxTabRequest?: { seq: number } | null;
  /** Rough notes waiting to be filed. */
  inboxCount: number;
  /** A folder to show, from a tap in the home screen gallery widget; `seq` changes on each tap. */
  folderRequest?: { path: string; seq: number } | null;
  onSimulateState?: (state: string) => void;
  onRefreshFiles?: () => Promise<void>;
  onPreviewImage?: (src: string, alt?: string, title?: string) => void;
}

interface TreeNode {
  path: string;
  name: string;
  isDirectory: boolean;
  children: TreeNode[];
}

type Tab = "dashboard" | "notes" | "inbox";
/** The tabs, left to right, as they sit in the dock and side by side under a swipe. */
const TABS: Tab[] = ["dashboard", "notes", "inbox"];

/**
 * A page of the notes shelf: a folder's contents, or the notes a note links to (`chain`: the notes
 * above it on the way there, so a loop of links doesn't go round forever).
 */
type Level = { kind: "folder"; path: string } | { kind: "links"; path: string; chain: string[] };

const levelKey = (l: Level) => (l.kind === "folder" ? `f:${l.path}` : `l:${[...l.chain, l.path].join(">")}`);

/** The pages from the top of the shelf down to a folder. */
function chainTo(folder: string): Level[] {
  const levels: Level[] = [{ kind: "folder", path: "" }];
  let path = "";
  for (const part of folder ? folder.split("/") : []) {
    path = path ? `${path}/${part}` : part;
    levels.push({ kind: "folder", path });
  }
  return levels;
}

function buildFileTree(entries: VaultEntry[]): TreeNode[] {
  const rootNodes: TreeNode[] = [];
  const nodeMap = new Map<string, TreeNode>();

  for (const entry of entries) {
    const parts = entry.path.replace(/\\/g, "/").split("/");
    let currentPath = "";

    for (let i = 0; i < parts.length; i++) {
      const isLast = i === parts.length - 1;
      const prevPath = currentPath;
      currentPath = currentPath ? `${currentPath}/${parts[i]}` : parts[i];

      const existing = nodeMap.get(currentPath);
      if (!existing) {
        const node: TreeNode = {
          path: currentPath,
          name: parts[i],
          isDirectory: isLast ? entry.is_directory : true,
          children: [],
        };
        nodeMap.set(currentPath, node);
        if (prevPath) nodeMap.get(prevPath)?.children.push(node);
        else rootNodes.push(node);
      } else if (isLast && entry.is_directory) {
        existing.isDirectory = true;
      }
    }
  }
  return rootNodes;
}

function countNotes(node: TreeNode): number {
  if (!node.isDirectory) return 1;
  return node.children.reduce((acc, c) => acc + countNotes(c), 0);
}

const isCanvasPath = (p: string) => p.endsWith(".canvas");
const fileExt = (name: string) => (name.endsWith(".canvas") ? ".canvas" : name.endsWith(".md") ? ".md" : "");
const displayName = (name: string) => name.replace(/\.(md|canvas)$/, "");
const baseName = (path: string) => path.split("/").pop() || path;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Bookcloth colours for folder spines, picked from the folder's name so a folder keeps its colour.
 * Deep and dusty, so they read on the dark page without glowing.
 */
const SPINES = ["#dc2626", "#059669", "#2563eb", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#65a30d"];
function spineColour(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return SPINES[h % SPINES.length];
}

// ---------------------------------------------------------------------------
// Sync state → what to tell the user and which single action to offer
// ---------------------------------------------------------------------------
type SyncTone = "ok" | "warn" | "info" | "ahead" | "off";
type SyncAction = "sync" | "connect" | "conflicts";

interface SyncSummary {
  tone: SyncTone;
  chip: string;
  headline: string;
  detail: string;
  action: SyncAction;
  actionLabel: string;
  icon: LucideIcon;
}

const SYNC_LOOK: Record<SyncKind, { tone: SyncTone; icon: LucideIcon }> = {
  synced: { tone: "ok", icon: CheckCircle2 },
  waiting: { tone: "warn", icon: UploadCloud },
  updates: { tone: "info", icon: ArrowDownToLine },
  conflict: { tone: "warn", icon: AlertTriangle },
  offline: { tone: "ahead", icon: CloudOff },
  "sign-in": { tone: "warn", icon: AlertTriangle },
  "signed-out": { tone: "off", icon: CloudOff },
};

function summarizeSync(status: RepoStatusPayload | null, problem: SyncProblem | null): SyncSummary {
  const { kind, label, headline, detail } = describeSync(status, problem);
  const needsSignIn = kind === "signed-out" || kind === "sign-in";
  return {
    ...SYNC_LOOK[kind],
    chip: label,
    headline,
    detail,
    action: needsSignIn ? "connect" : kind === "conflict" ? "conflicts" : "sync",
    actionLabel: needsSignIn ? "Sign in" : kind === "conflict" ? "Choose versions" : "Sync now",
  };
}

const TONE: Record<SyncTone, { text: string; dot: string; chip: string; iconWrap: string }> = {
  ok: {
    text: "text-emerald-400",
    dot: "bg-emerald-400",
    chip: "bg-emerald-500/10 border-emerald-500/25 text-emerald-300",
    iconWrap: "bg-emerald-500/10 text-emerald-400",
  },
  warn: {
    text: "text-amber-400",
    dot: "bg-amber-400",
    chip: "bg-amber-500/10 border-amber-500/25 text-amber-300",
    iconWrap: "bg-amber-500/10 text-amber-400",
  },
  info: {
    text: "text-sky-400",
    dot: "bg-sky-400",
    chip: "bg-sky-500/10 border-sky-500/25 text-sky-300",
    iconWrap: "bg-sky-500/10 text-sky-400",
  },
  ahead: {
    text: "text-purple-300",
    dot: "bg-purple-400",
    chip: "bg-purple-500/10 border-purple-500/25 text-purple-300",
    iconWrap: "bg-purple-500/10 text-purple-300",
  },
  off: {
    text: "text-soft",
    dot: "bg-muted",
    chip: "bg-rule border-rule-2 text-ink-2",
    iconWrap: "bg-rule text-soft",
  },
};

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------
const IconButton: FC<{
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  className?: string;
}> = ({ icon: Icon, label, onClick, className = "" }) => (
  <button
    type="button"
    aria-label={label}
    onClick={onClick}
    className={`w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-soft active:bg-rule active:text-ink-hi transition-colors ${className}`}
  >
    <Icon className="w-5 h-5" />
  </button>
);

const SectionLabel: FC<{ children: ReactNode }> = ({ children }) => (
  <h3 className="px-1 pb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{children}</h3>
);

const SettingsRow: FC<{
  icon: LucideIcon;
  label: string;
  value?: string;
  mono?: boolean;
  onClick?: () => void;
}> = ({ icon: Icon, label, value, mono, onClick }) => {
  const body = (
    <>
      <Icon className="w-5 h-5 text-soft shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] text-ink-hi">{label}</span>
        {value && <span className={`block text-[13px] text-soft truncate ${mono ? "font-mono" : ""}`}>{value}</span>}
      </span>
      {onClick && <ChevronRight className="w-4 h-4 text-muted shrink-0" />}
    </>
  );
  const cls = "w-full min-h-[60px] px-4 py-2.5 flex items-center gap-3.5 text-left";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} active:bg-leaf-2 transition-colors`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
};

/** A small cloth swatch standing for a folder in lists. */
const Spine: FC<{ name: string; className?: string }> = ({ name, className = "" }) => (
  <span aria-hidden className={`w-2.5 h-6 rounded-[3px] shrink-0 ${className}`} style={{ backgroundColor: spineColour(name) }} />
);

/** A folder, drawn as a notebook standing on a shelf: a coloured cloth spine and a paper label. */
const Notebook: FC<{
  name: string;
  meta: string;
  onOpen: () => void;
  onMenu?: () => void;
  /** Props that make it a place to drop things into (and something to pick up). */
  dropProps?: Record<string, unknown>;
  highlight?: boolean;
  dimmed?: boolean;
}> = ({ name, meta, onOpen, onMenu, dropProps, highlight, dimmed }) => (
  <div className={`relative min-w-0 select-none [-webkit-touch-callout:none] ${dimmed ? "opacity-40" : ""}`} {...dropProps}>
    <button
      type="button"
      onClick={onOpen}
      className={`m-press w-full h-[108px] rounded-[14px] overflow-hidden bg-leaf border text-left flex ${
        highlight ? "border-sky-400 ring-2 ring-sky-400/40" : "border-rule"
      }`}
    >
      <span
        aria-hidden
        className="w-3 shrink-0 h-full"
        style={{
          backgroundColor: spineColour(name),
          backgroundImage:
            "linear-gradient(90deg, rgba(255,255,255,0.10), rgba(0,0,0,0) 40%, rgba(0,0,0,0.28)), repeating-linear-gradient(0deg, rgba(0,0,0,0.08) 0 2px, rgba(0,0,0,0) 2px 4px)",
        }}
      />
      <span className="flex-1 min-w-0 pl-3 pr-9 py-3 flex flex-col justify-between">
        <span className="font-headline text-[16px] leading-snug font-semibold text-ink-hi line-clamp-2 break-words">{name}</span>
        <span className="text-[12px] text-soft truncate">{meta}</span>
      </span>
    </button>
    {onMenu && (
      <IconButton icon={MoreHorizontal} label={`Actions for folder ${name}`} onClick={onMenu} className="absolute top-0.5 right-0.5" />
    )}
  </div>
);

export const MobileShell: FC<MobileShellProps> = ({
  vaultPath,
  files,
  status,
  activeFilePath,
  activeFileContent,
  editorVersion,
  isLoading,
  onSelectFile,
  onDebouncedSave,
  onCreateFile,
  onCreateFolder,
  onDeleteFile,
  onRenameFile,
  syncProblem,
  onSync,
  onOpenConflicts,
  noteBanner,
  onOpenWorkspaces,
  onOpenOnboarding,
  onOpenAccountSettings,
  onOpenAssets,
  onNewRoughNote,
  inboxPage,
  inboxTabRequest,
  inboxCount,
  folderRequest,
  onSimulateState,
  onRefreshFiles,
  onPreviewImage,
}) => {
  const [tab, setTabState] = useState<Tab>("dashboard");
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // ---- Back navigation -----------------------------------------------------
  // Android's Back returns to the previously visited page instead of closing the app (see
  // utils/backNavigation). Tabs, shelf pages and notes keep a trail of where the user came from.
  useBackNavigation();
  const tabTrail = useRef<(() => void)[]>([]);
  const noteTrail = useRef<(() => void)[]>([]);
  const levelTrail = useRef<(() => void)[]>([]);

  /** Shows a tab. Back returns to the tab before; the dashboard is home, so going there clears that trail. */
  const setTab = (next: Tab) => {
    if (next === tab) return;
    if (next === "dashboard") {
      releaseAll(tabTrail);
    } else {
      const previous = tab;
      const release: () => void = pushBackEntry(() => {
        tabTrail.current = tabTrail.current.filter((r) => r !== release);
        setTabState(previous);
      });
      tabTrail.current.push(release);
    }
    setTabState(next);
  };

  useBackLayer(settingsOpen, () => setSettingsOpen(false));
  const closeSettings = () => {
    if (!goBack()) setSettingsOpen(false);
  };

  // Back from a note: to the note it was opened from (by a link), else to the page underneath.
  const activePathRef = useRef(activeFilePath);
  activePathRef.current = activeFilePath;
  const openFile = useCallback(
    (path: string) => {
      const previous = activePathRef.current;
      if (previous && path && path !== previous) {
        const release: () => void = pushBackEntry(() => {
          noteTrail.current = noteTrail.current.filter((r) => r !== release);
          onSelectFile(previous);
        });
        noteTrail.current.push(release);
      }
      onSelectFile(path);
    },
    [onSelectFile]
  );
  useBackLayer(!!activeFilePath, () => onSelectFile(""));
  useEffect(() => {
    if (!activeFilePath) releaseAll(noteTrail);
  }, [activeFilePath]);
  /** The editor's back arrow does what the device's Back does. */
  const leaveNote = () => {
    if (!goBack()) onSelectFile("");
  };

  const keyboardOverlap = useKeyboardOverlap();
  // Sideways the dock becomes a rail down the left edge, headers get shorter and pages wider.
  const { landscape, cramped } = useLandscape();

  // ---- The notes shelf: one page per folder (or per note's links) --------------------------
  const [levels, setLevels] = useState<Level[]>(() => chainTo(""));
  const top = levels[levels.length - 1];
  /** The folder the shelf is showing (for a page of links: the folder of the note). */
  const shelfFolder = top.kind === "folder" ? top.path : getParentPath(top.path);
  const goToFolder = (path: string) => setLevels(chainTo(path));
  const pushLevel = (level: Level) => setLevels((prev) => [...prev, level]);
  const popTo = (index: number) => setLevels((prev) => prev.slice(0, Math.max(1, index + 1)));

  // Back steps down the shelf one page at a time while the Notes tab is showing.
  useEffect(() => {
    if (tab !== "notes") {
      releaseAll(levelTrail);
      return;
    }
    const wanted = levels.length - 1;
    while (levelTrail.current.length > wanted) levelTrail.current.pop()?.();
    while (levelTrail.current.length < wanted) {
      const release: () => void = pushBackEntry(() => {
        levelTrail.current = levelTrail.current.filter((r) => r !== release);
        setLevels((prev) => prev.slice(0, -1));
      });
      levelTrail.current.push(release);
    }
  }, [tab, levels.length]);

  const [customOrder, setCustomOrder] = useState<CustomOrderMap>(() => getStoredCustomOrder(vaultPath));
  const [sortMode, setSortModeState] = useState<SortMode>(() => getStoredSortMode(vaultPath));

  // Sheets
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [sortSheetOpen, setSortSheetOpen] = useState(false);
  const [editorMenuOpen, setEditorMenuOpen] = useState(false);
  const [itemSheet, setItemSheet] = useState<{ node: TreeNode; siblings: TreeNode[] } | null>(null);
  const [creating, setCreating] = useState<{ type: "note" | "folder" | "canvas"; parent: string } | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; name: string; isDirectory: boolean } | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ path: string; name: string; isDirectory: boolean } | null>(null);

  // Editor screen
  const editorApi = useRef<EditorHandle | null>(null);
  const [saveState, setSaveState] = useState<"synced" | "saving">("synced");
  const handleSaveStatus = useCallback((s: "synced" | "saving") => setSaveState(s), []);
  const [undoState, setUndoState] = useState<HistoryStatus>({ canUndo: false, canRedo: false });

  // Link counts on the dashboard come from the backlinks index, which fills in asynchronously.
  const [, setLinksVersion] = useState(0);
  useEffect(() => backlinksGraph.subscribe(() => setLinksVersion((v) => v + 1)), []);

  const sync = summarizeSync(status, syncProblem);
  const tone = TONE[sync.tone];
  const isSignedOut = !!status && !status.remote_url;
  const workspaceName = status?.branch || (isSignedOut ? "My notes" : "Choose workspace");
  const account = useMemo(() => GitHubService.getStoredGitHubAuth(), [status?.remote_url, settingsOpen]);

  const fileStatus = useMemo(() => {
    const map = new Map<string, "conflict" | "update" | "modified" | "new" | "waiting" | "incoming">();
    for (const f of status?.files ?? []) {
      if (f.conflict) map.set(f.path, "conflict");
      else if (f.update_waiting) map.set(f.path, "update");
      else if (f.has_remote_update) map.set(f.path, "incoming");
      else if (f.is_untracked) map.set(f.path, "new");
      else if (f.is_modified) map.set(f.path, "modified");
      else if (f.not_uploaded) map.set(f.path, "waiting");
    }
    return map;
  }, [status]);

  // The assets folder (uploaded images) is browsed from Settings, not the notes list.
  const noteEntries = useMemo(() => withoutAssets(files), [files]);
  const assetCount = useMemo(() => assetFiles(files).length, [files]);
  const tree = useMemo(() => buildFileTree(noteEntries), [noteEntries]);
  // Notes that link to other notes show them on a page of their own (see utils/noteHierarchy).
  const hierarchy = useNoteHierarchy(noteEntries);
  // Pinned items, or the recently opened ones when nothing is pinned, head the dashboard.
  const quickAccess = useQuickAccess();
  const pinnedPaths = useMemo(() => new Set(quickAccess.pins.map((p) => p.path)), [quickAccess.pins]);
  const quick = useMemo(
    () => dashboardItems(quickAccess, new Map(noteEntries.map((f) => [f.path, f.is_directory] as const)), 6),
    [quickAccess, noteEntries]
  );
  const listed = (nodes: TreeNode[]) => nodes.filter((n) => n.isDirectory || !hierarchy.nested.has(n.path));
  const sorted = useCallback(
    (nodes: TreeNode[], parent: string) => sortTreeNodes(nodes, parent, sortMode, customOrder),
    [sortMode, customOrder]
  );

  const folders = useMemo(
    () => noteEntries.filter((f) => f.is_directory).map((f) => f.path).sort((a, b) => a.localeCompare(b)),
    [noteEntries]
  );

  // If a page's folder or note goes away (deleted, renamed), the shelf steps back to one that exists.
  useEffect(() => {
    if (noteEntries.length === 0) return; // still loading, or an empty workspace
    const exists = (p: string) => noteEntries.some((f) => f.path === p || f.path.startsWith(`${p}/`));
    const firstGone = levels.findIndex((l) => l.path !== "" && !exists(l.path));
    if (firstGone > 0) setLevels((prev) => prev.slice(0, firstGone));
  }, [noteEntries, levels]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { folders: [] as string[], notes: [] as VaultEntry[] };
    const byName = (p: string) => (baseName(p).toLowerCase().includes(q) ? 0 : 1);
    return {
      folders: folders.filter((f) => baseName(f).toLowerCase().includes(q)).slice(0, 6),
      notes: noteEntries
        .filter((f) => !f.is_directory && f.path.toLowerCase().includes(q))
        .sort((a, b) => byName(a.path) - byName(b.path) || a.path.localeCompare(b.path)),
    };
  }, [noteEntries, folders, query]);

  // ---- actions -----------------------------------------------------------
  const setSortMode = (mode: SortMode) => {
    setSortModeState(mode);
    saveSortMode(vaultPath, mode);
  };

  const applyOrder = (next: CustomOrderMap) => {
    setCustomOrder(next);
    saveCustomOrder(vaultPath, next);
  };

  const runSyncAction = (action: SyncAction) => {
    if (action === "sync") onSync();
    else if (action === "conflicts") onOpenConflicts();
    else onOpenOnboarding();
  };

  const submitCreate = (raw: string) => {
    if (!creating) return;
    const prefix = creating.parent ? `${creating.parent}/` : "";
    if (creating.type === "folder") {
      onCreateFolder(`${prefix}${raw}`);
    } else {
      const ext = creating.type === "canvas" ? ".canvas" : ".md";
      onCreateFile(`${prefix}${raw.endsWith(ext) ? raw : raw + ext}`);
    }
    setCreating(null);
  };

  const submitRename = (raw: string) => {
    if (!renaming) return;
    const ext = renaming.isDirectory ? "" : fileExt(renaming.name) || ".md";
    const finalName = renaming.isDirectory || raw.endsWith(ext) ? raw : raw + ext;
    const parent = getParentPath(renaming.path);
    const newPath = parent ? `${parent}/${finalName}` : finalName;
    if (newPath !== renaming.path) {
      onRenameFile(renaming.path, newPath);
      applyOrder(renameInCustomOrder(customOrder, renaming.path, newPath));
    }
    setRenaming(null);
  };

  const moveTo = (source: string, targetFolder: string) => {
    const base = baseName(source);
    const newPath = targetFolder ? `${targetFolder}/${base}` : base;
    if (newPath !== source) {
      onRenameFile(source, newPath);
      applyOrder(renameInCustomOrder(customOrder, source, newPath));
    }
    setMoving(null);
  };

  const moveStep = (node: TreeNode, siblings: TreeNode[], direction: "up" | "down") => {
    // Reordering starts from what is on screen, so an A→Z list keeps its order apart from the moved item.
    const names = siblings.map((s) => s.name);
    const parent = getParentPath(node.path);
    const base = sortMode === "custom" ? customOrder : { ...customOrder, [parent]: names };
    if (sortMode !== "custom") setSortMode("custom");
    applyOrder(moveItemStep(base, parent, names, node.name, direction));
  };

  // ---- drag to rearrange ---------------------------------------------------
  /** The scrolling list of the page on top of the shelf (the drag scrolls it near its edges). */
  const notesScrollRef = useRef<HTMLDivElement | null>(null);

  /** The contents of a folder ("" = top level) in the order shown on screen. */
  const childrenAt = (folder: string): TreeNode[] => {
    if (!folder) return sorted(tree, "");
    let nodes = tree;
    let node: TreeNode | undefined;
    let path = "";
    for (const part of folder.split("/")) {
      path = path ? `${path}/${part}` : part;
      node = nodes.find((n) => n.isDirectory && n.path === path);
      if (!node) return [];
      nodes = node.children;
    }
    return node ? sorted(node.children, folder) : [];
  };

  const handleTreeDrop = async (item: DragItem, target: DropTarget) => {
    const plan = planDrop(customOrder, {
      source: item.path,
      target: target.path,
      position: target.position,
      siblingNames: childrenAt(getParentPath(target.path)).map((n) => n.name),
      childNames: target.position === "inside" ? childrenAt(target.path).map((n) => n.name) : [],
      fromScreen: sortMode !== "custom",
    });
    if (plan.newPath !== item.path) {
      // Moving a folder moves everything in it; a refused move (name taken) changes nothing.
      const ok = await onRenameFile(item.path, plan.newPath);
      if (ok === false) return;
    }
    if (sortMode !== "custom") setSortMode("custom");
    applyOrder(plan.order);
  };

  const { drag, bindRow } = useTreeDrag({
    scrollRef: notesScrollRef,
    // Holding a dragged item over another folder (or a crumb) for a moment opens that page.
    isCollapsed: (path) => path !== shelfFolder,
    onOpenFolder: (path) => setLevels(chainTo(path)),
    onDrop: (item, target) => void handleTreeDrop(item, target),
  });

  /** The line showing where a dragged item will land, above or below a row. */
  const dropLine = (path: string) => {
    const t = drag?.target;
    if (!t || t.path !== path || t.position === "inside") return null;
    return (
      <span
        aria-hidden
        className={`pointer-events-none absolute left-2 right-2 h-[3px] rounded-full bg-sky-400 ${
          t.position === "before" ? "-top-[2px]" : "-bottom-[2px]"
        }`}
      />
    );
  };
  const isDropInside = (path: string) => drag?.target?.path === path && drag.target.position === "inside";

  // ---- rows --------------------------------------------------------------
  const StatusDot: FC<{ path: string }> = ({ path }) => {
    const s = fileStatus.get(path);
    if (!s) return null;
    const cfg = {
      conflict: { cls: "bg-orange-500 ring-2 ring-orange-500/30", label: "Changed here and on another device: open it to choose a version" },
      update: { cls: "bg-sky-400", label: "Updated on another device" },
      modified: { cls: "bg-amber-400", label: "Edited, not uploaded yet" },
      waiting: { cls: "bg-amber-400", label: "Not uploaded yet" },
      new: { cls: "bg-emerald-400", label: "New, not uploaded yet" },
      incoming: { cls: "bg-sky-400", label: "Update available" },
    }[s];
    return <span role="img" aria-label={cfg.label} className={`w-2 h-2 rounded-full shrink-0 ${cfg.cls}`} />;
  };

  const noteGlyph = (name: string, accent = false) =>
    isCanvasPath(name) ? (
      <LayoutGrid className="w-5 h-5 text-purple-400 shrink-0" />
    ) : (
      <FileText className={`w-5 h-5 shrink-0 ${accent ? "text-sky-400" : "text-soft"}`} />
    );

  /**
   * A note on a shelf page: a ruled line with its title. A note that links to others says how many,
   * and that opens a page of them.
   * @param chain notes above this one on a page of links (such a row isn't a place in a folder,
   *   so nothing can be dropped next to it or picked up from it); null in a folder.
   */
  const noteRow = (node: TreeNode, siblings: TreeNode[], chain: string[] | null, context?: string) => {
    const linked = childrenOnBranch(hierarchy, node.path, new Set(chain ?? []));
    const inFolder = chain === null;
    return (
      <li key={node.path}>
        <div
          className={`relative flex items-center select-none [-webkit-touch-callout:none] ${drag?.path === node.path ? "opacity-40" : ""}`}
          data-drop-path={inFolder ? node.path : undefined}
          {...(inFolder ? bindRow({ path: node.path, name: node.name, isDir: false }) : {})}
        >
          {inFolder && dropLine(node.path)}
          <button
            type="button"
            onClick={() => openFile(node.path)}
            className="flex-1 min-w-0 min-h-[58px] px-1 flex items-center gap-3 text-left active:bg-leaf rounded-lg transition-colors"
          >
            {noteGlyph(node.name)}
            <span className="flex-1 min-w-0">
              <span className="block truncate text-[16px] text-ink">{displayName(node.name)}</span>
              {context && <span className="block truncate text-[12px] text-muted">{context}</span>}
            </span>
            <StatusDot path={node.path} />
          </button>
          {linked.length > 0 && (
            <button
              type="button"
              onClick={() => pushLevel({ kind: "links", path: node.path, chain: chain ?? [] })}
              aria-label={`${plural(linked.length, "linked note")} under ${displayName(node.name)}`}
              className="h-11 pl-2.5 pr-1.5 rounded-full flex items-center text-[13px] font-medium text-sky-400 active:bg-leaf shrink-0"
            >
              <Link2 className="w-3.5 h-3.5 mr-1" />
              {linked.length}
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
          <IconButton icon={MoreHorizontal} label={`Actions for ${displayName(node.name)}`} onClick={() => setItemSheet({ node, siblings })} />
        </div>
      </li>
    );
  };

  const folderMeta = (node: TreeNode) => {
    const count = countNotes(node);
    const subfolders = node.children.filter((c) => c.isDirectory).length;
    if (count === 0 && subfolders === 0) return "Empty";
    return [count > 0 ? plural(count, "note") : "", subfolders > 0 ? plural(subfolders, "folder") : ""].filter(Boolean).join(" · ");
  };

  const notebook = (node: TreeNode, siblings: TreeNode[]) => (
    <li key={node.path} className="min-w-0">
      <Notebook
        name={node.name}
        meta={folderMeta(node)}
        onOpen={() => {
          recordOpened(node.path, true);
          pushLevel({ kind: "folder", path: node.path });
        }}
        onMenu={() => setItemSheet({ node, siblings })}
        highlight={isDropInside(node.path)}
        dimmed={drag?.path === node.path}
        dropProps={{
          "data-drop-path": node.path,
          "data-drop-dir": "",
          "data-drop-into": "",
          ...bindRow({ path: node.path, name: node.name, isDir: true }),
        }}
      />
    </li>
  );

  const rootNodes = sorted(tree, "");
  const sortLabel = sortMode === "custom" ? "Custom order" : sortMode === "alpha-asc" ? "Name A–Z" : "Name Z–A";

  const syncChip = (
    <button
      type="button"
      onClick={() => setSettingsOpen(true)}
      aria-label={`Sync status: ${sync.headline}. Open sync and settings`}
      className={`h-9 px-3 rounded-full border flex items-center gap-2 text-[13px] font-medium shrink-0 ${tone.chip}`}
    >
      {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span className={`w-2 h-2 rounded-full ${tone.dot}`} />}
      <span>{sync.chip}</span>
    </button>
  );

  // ---- dashboard tab -----------------------------------------------------
  const topFolders = rootNodes.filter((n) => n.isDirectory);
  const topFiles = listed(rootNodes).filter((n) => !n.isDirectory);
  const markdownCount = noteEntries.filter((f) => !f.is_directory && f.path.endsWith(".md")).length;
  const canvasCount = noteEntries.filter((f) => !f.is_directory && isCanvasPath(f.path)).length;
  const hasTopCanvas = topFiles.some((n) => isCanvasPath(n.name));

  const openFolder = (path: string) => {
    recordOpened(path, true);
    goToFolder(path);
    setQuery("");
    setTab("notes");
  };

  const openFolderRef = useRef(openFolder);
  openFolderRef.current = openFolder;
  useEffect(() => {
    if (folderRequest) openFolderRef.current(folderRequest.path);
  }, [folderRequest]);

  const summaryLine = [
    plural(markdownCount, "note"),
    plural(folders.length, "folder"),
    canvasCount > 0 ? `${canvasCount} ${canvasCount === 1 ? "canvas" : "canvases"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const dashboardTab = (
    <>
      <header className="pt-safe shrink-0">
        <div className="h-14 pl-4 pr-2 flex items-center gap-2">
          <button
            type="button"
            onClick={account ? onOpenWorkspaces : onOpenOnboarding}
            className="min-w-0 h-11 -ml-2 px-2 rounded-xl flex items-center gap-1.5 active:bg-leaf"
            aria-label={`Workspace ${workspaceName}. Switch workspace`}
          >
            <span className="font-headline text-[23px] font-semibold text-ink-hi truncate">{workspaceName}</span>
            <ChevronDown className="w-4 h-4 text-soft shrink-0 mt-1" />
          </button>
          <span className="flex-1" />
          {syncChip}
          <IconButton icon={Settings2} label="Sync and settings" onClick={() => setSettingsOpen(true)} />
        </div>
        <p className="px-4 -mt-1 pb-3 landscape:pb-2 text-[13px] text-soft">{summaryLine}</p>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 landscape:px-5 pb-8 space-y-7">
        {rootNodes.length === 0 ? (
          <div className="pt-16 flex flex-col items-center text-center">
            <BookOpen className="w-8 h-8 text-soft" />
            <p className="font-headline text-[20px] font-semibold text-ink-hi mt-4">A blank notebook</p>
            <p className="text-[15px] text-soft mt-1.5 max-w-[270px]">
              Notes are plain Markdown files stored on this device. Start one here, or jot a rough note with the pen below.
            </p>
            <button
              type="button"
              onClick={() => setCreating({ type: "note", parent: "" })}
              className="m-press mt-6 h-12 px-6 rounded-xl bg-sky-500 text-on-accent text-[15px] font-semibold"
            >
              Write your first note
            </button>
          </div>
        ) : (
          <>
            {quick.items.length > 0 && (
              <section aria-label={quick.kind === "pinned" ? "Pinned" : "Recently opened"}>
                <SectionLabel>{quick.kind === "pinned" ? "Pinned" : "Recently opened"}</SectionLabel>
                <ul className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
                  {quick.items.map((item) => {
                    const name = baseName(item.path);
                    const parent = getParentPath(item.path);
                    const canvas = !item.isFolder && isCanvasPath(name);
                    return (
                      <li key={item.path}>
                        <button
                          type="button"
                          onClick={() => (item.isFolder ? openFolder(item.path) : openFile(item.path))}
                          className="w-full min-h-[60px] px-4 py-2 flex items-center gap-3 text-left active:bg-leaf-2"
                        >
                          {item.isFolder ? <Spine name={name} className="mx-[5px]" /> : noteGlyph(name, true)}
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-[16px] text-ink-hi">{displayName(name)}</span>
                            <span className="block truncate text-[13px] text-soft">
                              {item.isFolder ? "Folder" : canvas ? "Canvas" : "Note"}
                              {parent ? ` · ${parent}` : ""}
                            </span>
                          </span>
                          {quick.kind === "pinned" ? (
                            <Pin aria-label="Pinned" className="w-4 h-4 text-sky-400 fill-current shrink-0" />
                          ) : (
                            <Clock aria-hidden className="w-4 h-4 text-muted shrink-0" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {quick.kind === "recent" && (
                  <p className="mt-2 px-1 text-[13px] text-muted">Pin a note or folder from its ⋯ menu to keep it here.</p>
                )}
              </section>
            )}

            {topFolders.length > 0 && (
              <section>
                <SectionLabel>Folders</SectionLabel>
                <ul className="grid grid-cols-2 landscape:grid-cols-3 gap-2.5">
                  {topFolders.map((folder) => (
                    <li key={folder.path} className="min-w-0">
                      <Notebook name={folder.name} meta={folderMeta(folder)} onOpen={() => openFolder(folder.path)} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {topFiles.length > 0 && (
              <section>
                <SectionLabel>{hasTopCanvas ? "Loose notes & canvases" : "Loose notes"}</SectionLabel>
                <ul className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
                  {topFiles.map((note) => {
                    const canvas = isCanvasPath(note.name);
                    const incoming = backlinksGraph.getBacklinks(note.path).length;
                    const outgoing = backlinksGraph.getForwardLinks(note.path).length;
                    return (
                      <li key={note.path}>
                        <button
                          type="button"
                          onClick={() => openFile(note.path)}
                          className="w-full min-h-[64px] px-4 py-2.5 flex items-center gap-3 text-left active:bg-leaf-2"
                        >
                          {noteGlyph(note.name, true)}
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-[16px] text-ink-hi">{displayName(note.name)}</span>
                            <span className="block text-[13px] text-soft">
                              {canvas ? "Canvas" : `${incoming} linking here · ${plural(outgoing, "link")} out`}
                            </span>
                          </span>
                          <StatusDot path={note.path} />
                          <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <button
              type="button"
              onClick={() => {
                goToFolder("");
                setTab("notes");
              }}
              className="w-full h-12 rounded-xl text-[15px] font-medium text-sky-400 active:bg-leaf"
            >
              Browse all notes
            </button>
          </>
        )}
      </div>
    </>
  );

  // ---- notes tab: the shelf ------------------------------------------------
  const levelTitle = (l: Level) => (l.kind === "folder" ? (l.path ? baseName(l.path) : "Notes") : displayName(baseName(l.path)));

  /** The way back up: every page under this one, as tappable crumbs (and places to drop things). */
  const crumbs = (index: number) => (
    <nav aria-label="Path" className="flex items-center min-w-0 -ml-2 overflow-x-auto no-scrollbar">
      {levels.slice(0, index).map((l, i) => {
        const isFolder = l.kind === "folder";
        const dropAttrs = isFolder
          ? l.path
            ? { "data-drop-path": l.path, "data-drop-dir": "", "data-drop-into": "" }
            : { "data-drop-path": "", "data-drop-root": "" }
          : {};
        const hot =
          isFolder && !!drag && (l.path ? isDropInside(l.path) : drag.target?.path === "" && drag.target.position === "inside");
        return (
          <span key={levelKey(l)} className="flex items-center shrink-0">
            {i > 0 && <ChevronRight aria-hidden className="w-3.5 h-3.5 text-faint shrink-0" />}
            <button
              type="button"
              onClick={() => popTo(i)}
              {...dropAttrs}
              className={`h-11 px-2 rounded-lg flex items-center gap-1 text-[14px] max-w-[42vw] active:bg-leaf ${
                hot ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/60" : i === index - 1 ? "text-ink-2" : "text-soft"
              }`}
            >
              {i === 0 && <ChevronLeft aria-hidden className="w-4 h-4 -ml-1 shrink-0" />}
              <span className="truncate">{levelTitle(l)}</span>
            </button>
          </span>
        );
      })}
    </nav>
  );

  const shelfPage = (level: Level, index: number): ReactNode => {
    const isTop = index === levels.length - 1;
    const scrollRef = isTop
      ? (node: HTMLDivElement | null) => {
          if (node) notesScrollRef.current = node;
        }
      : undefined;

    let body: ReactNode;
    let meta: string;
    let titleAction: ReactNode = null;

    if (level.kind === "folder") {
      const children = childrenAt(level.path);
      const subfolders = children.filter((c) => c.isDirectory);
      const notes = listed(children).filter((c) => !c.isDirectory);
      meta =
        [notes.length > 0 || subfolders.length === 0 ? plural(notes.length, "note") : "", subfolders.length > 0 ? plural(subfolders.length, "folder") : ""]
          .filter(Boolean)
          .join(" · ");
      titleAction = (
        <button
          type="button"
          onClick={() => setSortSheetOpen(true)}
          className="h-11 -mr-2 px-2.5 rounded-lg flex items-center gap-1.5 text-[13px] font-medium text-soft active:bg-leaf shrink-0"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          <span>{sortLabel}</span>
        </button>
      );
      body =
        children.length === 0 ? (
          <div className="pt-14 px-4 flex flex-col items-center text-center">
            <BookOpen className="w-7 h-7 text-soft" />
            <p className="font-headline text-[18px] font-semibold text-ink-hi mt-4">
              {level.path ? "Nothing in this folder yet" : "No notes yet"}
            </p>
            <p className="text-[15px] text-soft mt-1.5 max-w-[260px]">
              {level.path ? "Notes made with New while you're here land in this folder." : "Notes are plain Markdown files stored on this device."}
            </p>
            <button
              type="button"
              onClick={() => setCreating({ type: "note", parent: level.path })}
              className="m-press mt-6 h-12 px-6 rounded-xl bg-sky-500 text-on-accent text-[15px] font-semibold"
            >
              {level.path ? "Add a note here" : "Write your first note"}
            </button>
          </div>
        ) : (
          <>
            {subfolders.length > 0 && (
              <section className="pt-1">
                <SectionLabel>Folders</SectionLabel>
                <ul className="grid grid-cols-2 landscape:grid-cols-3 gap-2.5">{subfolders.map((f) => notebook(f, children))}</ul>
              </section>
            )}
            {notes.length > 0 && (
              <section className={subfolders.length > 0 ? "pt-6" : "pt-1"}>
                <SectionLabel>{notes.some((n) => isCanvasPath(n.name)) ? "Notes & canvases" : "Notes"}</SectionLabel>
                <ul className="m-ruled border-y border-rule">{notes.map((n) => noteRow(n, children, null))}</ul>
              </section>
            )}
            {isTop && !drag && (children.length > 1 || index > 0) && (
              <p className="px-1 pt-4 text-[13px] text-muted">
                Hold an item to move it.{index > 0 ? " Swipe right to go back." : ""}
              </p>
            )}
          </>
        );
    } else {
      const linked = childrenOnBranch(hierarchy, level.path, new Set(level.chain));
      const chain = [...level.chain, level.path];
      const folderOf = getParentPath(level.path);
      meta = `${plural(linked.length, "note")} linked from it`;
      body = (
        <>
          <button
            type="button"
            onClick={() => openFile(level.path)}
            className="m-press w-full h-12 rounded-xl bg-leaf border border-rule text-ink-hi text-[15px] font-medium flex items-center justify-center gap-2"
          >
            <FileText className="w-[18px] h-[18px] text-sky-400" />
            Open this note
          </button>
          <section className="pt-6">
            <SectionLabel>Linked notes</SectionLabel>
            <ul className="m-ruled border-y border-rule">
              {linked.map((p) => {
                // A linked note from another folder says where it lives.
                const elsewhere = getParentPath(p) !== folderOf ? getParentPath(p) || "Top level" : undefined;
                return noteRow({ path: p, name: baseName(p), isDirectory: false, children: [] }, [], chain, elsewhere);
              })}
            </ul>
          </section>
        </>
      );
    }

    return (
      <>
        <header className="pt-safe shrink-0">
          <div className="h-12 landscape:h-10 pl-4 pr-3 flex items-center justify-between gap-2">
            {index === 0 ? <span /> : crumbs(index)}
            {index === 0 && syncChip}
          </div>
          <div className="px-4 pb-3 landscape:pb-2 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-headline text-[28px] landscape:text-[22px] leading-tight font-semibold text-ink-hi break-words line-clamp-2 landscape:line-clamp-1">
                {levelTitle(level)}
              </h1>
              <p className="text-[13px] text-soft mt-0.5">{meta}</p>
            </div>
            {titleAction}
          </div>
        </header>
        <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain px-4 pb-8">
          {body}
        </div>
      </>
    );
  };

  const shelfPages: StackPage[] = levels.map((l, i) => ({ key: levelKey(l), node: shelfPage(l, i) }));
  const searching = query.trim().length > 0;
  const matchCount = searchResults.notes.length + searchResults.folders.length;

  const searchPage = (
    <div className="absolute inset-0 z-[40] bg-page flex flex-col">
      <header className="pt-safe shrink-0">
        <div className="h-12 landscape:h-3" />
        <div className="px-4 pb-3 landscape:pb-2">
          <h1 className="font-headline text-[28px] landscape:text-[22px] leading-tight font-semibold text-ink-hi">Search</h1>
          <p className="text-[13px] text-soft mt-0.5">
            {matchCount === 0 ? "Names and folder paths" : `${matchCount} ${matchCount === 1 ? "match" : "matches"}`}
          </p>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        {matchCount === 0 ? (
          <div className="pt-12 text-center">
            <p className="text-[16px] text-ink-hi font-medium">Nothing called “{query.trim()}”</p>
            <p className="text-[14px] text-soft mt-1.5">Search looks at note names and folder paths.</p>
          </div>
        ) : (
          <>
            {searchResults.folders.length > 0 && (
              <section className="pb-6">
                <SectionLabel>Folders</SectionLabel>
                <ul className="m-ruled border-y border-rule">
                  {searchResults.folders.map((f) => (
                    <li key={f}>
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          recordOpened(f, true);
                          goToFolder(f);
                        }}
                        className="w-full min-h-[56px] px-1 flex items-center gap-3 text-left active:bg-leaf rounded-lg"
                      >
                        <Spine name={baseName(f)} className="mx-[5px]" />
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-[16px] text-ink">{baseName(f)}</span>
                          {f.includes("/") && <span className="block truncate text-[12px] text-muted">{getParentPath(f)}</span>}
                        </span>
                        <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {searchResults.notes.length > 0 && (
              <section>
                <SectionLabel>Notes</SectionLabel>
                <ul className="m-ruled border-y border-rule">
                  {searchResults.notes.map((f) => {
                    const parent = getParentPath(f.path);
                    return (
                      <li key={f.path}>
                        <button
                          type="button"
                          onClick={() => openFile(f.path)}
                          className="w-full min-h-[56px] px-1 flex items-center gap-3 text-left active:bg-leaf rounded-lg"
                        >
                          {noteGlyph(f.name)}
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-[16px] text-ink">{displayName(f.name)}</span>
                            {parent && <span className="block truncate text-[12px] text-muted">{parent}</span>}
                          </span>
                          <StatusDot path={f.path} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );

  const notesTab = (
    <>
      <div className="flex-1 min-h-0 relative">
        <PageStack
          pages={shelfPages}
          className="absolute inset-0"
          onSwipedBack={() => popTo(levels.length - 2)}
          accept={(e, el) => !inSidewaysScroller(e.target, el)}
          blocked={() => !!drag}
        />
        {searching && searchPage}
      </div>

      {/* Search sits at the bottom, where the thumb already is. */}
      <div className="shrink-0 px-3 pt-2 bg-page">
        <div className="h-12 rounded-2xl bg-leaf border border-rule focus-within:border-sky-500/70 flex items-center gap-2.5 pl-3.5">
          <Search className="w-[18px] h-[18px] text-muted shrink-0" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Find a note or folder"
            aria-label="Find a note or folder"
            enterKeyHint="search"
            className="flex-1 min-w-0 bg-transparent text-ink-hi placeholder:text-muted outline-none select-text [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => setQuery("")}
              className="w-11 h-11 flex items-center justify-center text-soft"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* What's being dragged, under the finger. */}
      {drag && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[70] -translate-x-1/2 -translate-y-[130%] max-w-[70vw] h-11 px-3.5 rounded-xl bg-leaf-2 border border-sky-500/50 shadow-2xl shadow-black/60 flex items-center gap-2.5"
          style={{ left: drag.x, top: drag.y }}
        >
          {drag.isDir ? <Spine name={drag.name} className="h-5" /> : noteGlyph(drag.name)}
          <span className="truncate text-[15px] text-ink-hi">{drag.isDir ? drag.name : displayName(drag.name)}</span>
        </div>
      )}
    </>
  );

  // ---- sync & settings screen --------------------------------------------
  const changedFiles = (status?.files ?? []).filter((f) => f.not_uploaded || f.has_remote_update);
  const settingsScreen = (
    <div className="h-full flex flex-col bg-page">
      <header className="pt-safe px-safe shrink-0 border-b border-rule">
        <div className="h-14 landscape:h-12 px-1.5 flex items-center gap-1">
          <IconButton icon={ArrowLeft} label="Back" onClick={closeSettings} />
          <h1 className="font-headline text-[20px] font-semibold text-ink-hi">Sync & settings</h1>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-5 pb-10 space-y-7 landscape:w-full landscape:max-w-2xl landscape:mx-auto">
        <section className="rounded-2xl bg-leaf border border-rule p-5">
          <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${tone.iconWrap}`}>
            <sync.icon className="w-6 h-6" />
          </div>
          <h2 className="font-headline text-[20px] font-semibold text-ink-hi mt-4">{sync.headline}</h2>
          <p className="text-[15px] leading-relaxed text-soft mt-1.5">{sync.detail}</p>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => runSyncAction(sync.action)}
            className={`m-press mt-5 w-full h-12 rounded-xl text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${
              sync.tone === "ok" ? "bg-rule text-ink-hi" : "bg-sky-500 text-on-accent"
            }`}
          >
            {isLoading && <RefreshCw className="w-4 h-4 animate-spin" />}
            <span>{isLoading ? "Working…" : sync.actionLabel}</span>
          </button>
          {sync.action === "conflicts" && (
            // Everything else keeps syncing while a note waits for its choice.
            <button
              type="button"
              disabled={isLoading}
              onClick={onSync}
              className="m-press mt-2 w-full h-12 rounded-xl text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 bg-rule text-ink-hi"
            >
              Sync now
            </button>
          )}
        </section>

        {changedFiles.length > 0 && (
          <section>
            <SectionLabel>Changed files</SectionLabel>
            <ul className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
              {changedFiles.map((f) => (
                <li key={f.path}>
                  <button
                    type="button"
                    onClick={() => openFile(f.path)}
                    className="w-full min-h-[56px] px-4 flex items-center gap-3 text-left active:bg-leaf-2"
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-[15px] text-ink">{displayName(baseName(f.path))}</span>
                      <span className="block text-[13px] text-soft">
                        {f.has_remote_update ? "Update waiting" : f.is_untracked ? "New" : f.is_modified ? "Edited" : "Not uploaded yet"}
                      </span>
                    </span>
                    <StatusDot path={f.path} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <SectionLabel>Workspace</SectionLabel>
          <div className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
            <SettingsRow icon={Layers} label="Workspace" value={workspaceName} onClick={account ? onOpenWorkspaces : onOpenOnboarding} />
            <SettingsRow icon={Link2} label="Backup" value={isSignedOut ? "Off (not signed in)" : "On"} />
            {status?.last_synced_at && <SettingsRow icon={RefreshCw} label="Last checked" value={status.last_synced_at} />}
          </div>
        </section>

        <section>
          <SectionLabel>Account</SectionLabel>
          <button
            type="button"
            onClick={account ? onOpenAccountSettings : onOpenOnboarding}
            className="w-full rounded-2xl bg-leaf border border-rule p-4 flex items-center gap-3.5 text-left active:bg-leaf-2"
          >
            {account?.user.avatar_url ? (
              <img src={account.user.avatar_url} alt="" className="w-12 h-12 rounded-full bg-rule shrink-0" />
            ) : (
              <span className="w-12 h-12 rounded-full bg-rule flex items-center justify-center shrink-0">
                <User className="w-5 h-5 text-soft" />
              </span>
            )}
            <span className="flex-1 min-w-0">
              <span className="block text-[16px] font-medium text-ink-hi truncate">
                {account ? account.user.name || account.user.login : "Not signed in"}
              </span>
              <span className="block text-[14px] text-soft truncate">
                {account ? `@${account.user.login} on GitHub` : "Sign in to back up and sync"}
              </span>
            </span>
            <ChevronRight className="w-4 h-4 text-muted shrink-0" />
          </button>
        </section>

        <section>
          <SectionLabel>Notes</SectionLabel>
          <div className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
            <SettingsRow icon={Folder} label="Location on this device" value={vaultPath} mono />
            <SettingsRow icon={ArrowUpDown} label="Note order" value={sortLabel} onClick={() => setSortSheetOpen(true)} />
            {onOpenAssets && (
              <SettingsRow
                icon={ImageIcon}
                label="Uploaded files"
                value={assetCount === 0 ? "None yet" : `${assetCount} ${assetCount === 1 ? "file" : "files"}`}
                onClick={onOpenAssets}
              />
            )}
          </div>
        </section>

        <section>
          <SectionLabel>How saving works</SectionLabel>
          <p className="rounded-2xl bg-leaf border border-rule p-4 text-[14px] leading-relaxed text-soft">
            Notes save to this device as you type. They are backed up, and reach your other devices, when you tap{" "}
            <span className="text-ink">Sync now</span> at the top of this page.
          </p>
        </section>

        {import.meta.env.DEV && onSimulateState && (
          <section>
            <SectionLabel>Developer · simulate a sync state</SectionLabel>
            <select
              onChange={(e) => {
                if (e.target.value) onSimulateState(e.target.value);
                e.target.value = "";
              }}
              defaultValue=""
              aria-label="Simulate a sync state"
              className="w-full h-12 rounded-xl bg-leaf border border-dashed border-rule-2 text-ink-2 px-3 outline-none"
            >
              <option value="" disabled>
                Choose a state…
              </option>
              <option value="clean_synced">Clean, synced</option>
              <option value="dirty_synced">Unsaved changes</option>
              <option value="clean_behind">Updates waiting</option>
              <option value="dirty_behind">Updates waiting + unsaved changes</option>
              <option value="ahead_offline">Offline saves</option>
              <option value="conflict_trigger">Trigger a conflict</option>
            </select>
          </section>
        )}

        <p className="text-center text-[13px] text-muted">Noetic 0.1.0</p>
      </div>
    </div>
  );

  // ---- editor screen -----------------------------------------------------
  const activeName = activeFilePath ? baseName(activeFilePath) : "";
  const activeParent = activeFilePath ? getParentPath(activeFilePath) : "";
  const activeIsCanvas = !!activeFilePath && isCanvasPath(activeFilePath);

  const formatButtons = FORMAT_BUTTONS.filter((b) => b !== "divider");

  /** Where a swipe may start to take the note away: not in selected text, a handle, or anything that scrolls sideways. */
  const editorSwipeAccept = (e: TouchEvent, el: HTMLElement) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest(".cm-block-handle, .cm-md-image-resize, .canvas-handle, input, textarea, select")) return false;
    // On a canvas the finger pans the board, so only the title bar takes the swipe.
    if (activeIsCanvas && !target?.closest("header")) return false;
    return !inSidewaysScroller(target, el);
  };
  /** Text being selected keeps the finger. */
  const editorSwipeBlocked = () => {
    const selection = window.getSelection();
    return !!selection && !selection.isCollapsed;
  };

  const editorScreen = activeFilePath ? (
    <div className="h-full flex flex-col bg-page">
      {/* Sideways with the keyboard up there's room only for the page and the formatting bar;
          Undo and Redo move into the bar meanwhile. */}
      <header className={`pt-safe px-safe bg-page border-b border-rule shrink-0 ${cramped ? "hidden" : ""}`}>
        <div className="h-14 landscape:h-12 px-1.5 flex items-center gap-0.5">
          <IconButton icon={ArrowLeft} label="Back" onClick={leaveNote} />
          <button
            type="button"
            onClick={() => setRenaming({ path: activeFilePath, name: activeName, isDirectory: false })}
            aria-label={`${displayName(activeName)}. Rename`}
            className="flex-1 min-w-0 h-11 px-2 rounded-xl text-left active:bg-leaf"
          >
            <span className="block truncate font-headline text-[17px] font-semibold text-ink-hi leading-tight">{displayName(activeName)}</span>
            <span className="block truncate text-[12px] text-soft leading-tight mt-0.5" aria-live="polite">
              {activeIsCanvas
                ? activeParent || "Canvas"
                : saveState === "saving"
                ? "Saving…"
                : `Saved on device${activeParent ? ` · ${activeParent}` : ""}`}
            </span>
          </button>
          {!activeIsCanvas &&
            (
              [
                { label: "Undo", icon: Undo2, enabled: undoState.canUndo, run: () => editorApi.current?.undo() },
                { label: "Redo", icon: Redo2, enabled: undoState.canRedo, run: () => editorApi.current?.redo() },
              ] as const
            ).map((b) => (
              <button
                key={b.label}
                type="button"
                aria-label={b.label}
                disabled={!b.enabled}
                // Keep the editor focused (and the keyboard open) while tapping.
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={b.run}
                className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-ink-2 active:bg-rule active:text-ink-hi disabled:text-faint disabled:active:bg-transparent transition-colors"
              >
                <b.icon className="w-5 h-5" />
              </button>
            ))}
          <IconButton icon={MoreVertical} label="Note options" onClick={() => setEditorMenuOpen(true)} />
        </div>
      </header>

      {noteBanner}
      {/* A note is read on warm paper (index.css, .m-paper); the chrome around it keeps true colours. */}
      <div className={`flex-1 min-h-0 relative overflow-hidden ${activeIsCanvas ? "" : "m-paper"}`}>
        {activeIsCanvas ? (
          <CanvasView
            key={`${activeFilePath}:${editorVersion}`}
            filePath={activeFilePath}
            initialContent={activeFileContent}
            vaultPath={vaultPath}
            vaultFiles={files}
            onDebouncedSave={onDebouncedSave}
            onOpenFile={openFile}
            onRefreshFiles={onRefreshFiles}
            onPreviewImage={onPreviewImage}
            touchMode
          />
        ) : (
          <Editor
            key={editorVersion}
            chrome="minimal"
            apiRef={editorApi}
            onSaveStatusChange={handleSaveStatus}
            onHistoryChange={setUndoState}
            filePath={activeFilePath}
            initialContent={activeFileContent}
            onDebouncedSave={onDebouncedSave}
            onRenameFile={onRenameFile}
            onOpenFile={openFile}
            onCreateFile={onCreateFile}
            vaultPath={vaultPath}
            vaultFiles={files}
            onRefreshFiles={onRefreshFiles}
            onPreviewImage={onPreviewImage}
            debounceMs={500}
          />
        )}
      </div>

      {!activeIsCanvas && (
        <div className="shrink-0 bg-leaf border-t border-rule pb-safe px-safe">
          <div
            role="toolbar"
            aria-label="Formatting"
            className={`h-12 px-1 flex items-center overflow-x-auto no-scrollbar ${landscape ? "max-w-[760px] mx-auto" : ""}`}
          >
            {cramped &&
              (
                [
                  { label: "Undo", icon: Undo2, enabled: undoState.canUndo, run: () => editorApi.current?.undo() },
                  { label: "Redo", icon: Redo2, enabled: undoState.canRedo, run: () => editorApi.current?.redo() },
                ] as const
              ).map((b) => (
                <button
                  key={b.label}
                  type="button"
                  aria-label={b.label}
                  disabled={!b.enabled}
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={b.run}
                  className="w-11 h-11 shrink-0 rounded-lg flex items-center justify-center text-ink-2 active:bg-rule-2 active:text-ink-hi disabled:text-faint"
                >
                  <b.icon className="w-5 h-5" />
                </button>
              ))}
            {cramped && <span aria-hidden className="w-px h-6 mx-1 bg-rule-2 shrink-0" />}
            {formatButtons.map((b) => (
              <button
                key={b.kind}
                type="button"
                aria-label={b.label}
                // Keep the editor focused (and the keyboard open) while tapping toolbar buttons.
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editorApi.current?.format(b.kind)}
                className="min-w-11 h-11 px-1 shrink-0 rounded-lg flex items-center justify-center text-ink-2 active:bg-rule-2 active:text-ink-hi"
              >
                {b.icon ? <b.icon className="w-5 h-5" /> : <span className="font-mono text-[13px] font-semibold">{b.text}</span>}
              </button>
            ))}
            <button
              type="button"
              aria-label="Insert image"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editorApi.current?.openInsertImage()}
              className="w-11 h-11 shrink-0 rounded-lg flex items-center justify-center text-ink-2 active:bg-rule-2 active:text-ink-hi"
            >
              <ImageIcon className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  ) : null;

  // ---- the tabs and the dock ------------------------------------------------
  // Home, Notes and Inbox sit side by side. A sideways swipe on the page drags them along with the
  // finger, and the dock's highlight follows the same position as a drop of liquid: its leading
  // edge runs ahead and its trailing edge lags, so it stretches (and thins) between two tabs and
  // gathers itself again when it lands, with a small wobble. Everything is driven from one number,
  // `pos` (0 = Home, 1 = Notes, 2 = Inbox, fractions in between), written straight to the
  // elements' styles each frame, so it keeps up with the finger.
  const pageRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const dockItems: { id: Tab; label: string; icon: LucideIcon }[] = [
    { id: "dashboard", label: "Home", icon: Home },
    { id: "notes", label: "Notes", icon: BookOpen },
    { id: "inbox", label: "Inbox", icon: InboxIcon },
  ];
  const last = TABS.length - 1;
  const tabIndex = TABS.indexOf(tab);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabDrag = useRef<{ id: number; x0: number; moved: boolean } | null>(null);
  const pos = useRef(tabIndex);
  const motion = useRef<{ raf: number; target: number } | null>(null);
  /** A swipe in progress: where it started. */
  const swipeFrom = useRef<number | null>(null);

  /** Draws the pages and the dock's highlight for a position. */
  const draw = useCallback((p: number) => {
    const resting = motion.current === null && swipeFrom.current === null && tabDrag.current?.moved !== true;
    paneRefs.current.forEach((pane, i) => {
      if (!pane) return;
      // At rest the showing page has no transform, so `fixed` things inside it sit on the screen.
      pane.style.transform = resting && i === Math.round(p) ? "none" : `translate3d(${(i - p) * 100}%, 0, 0)`;
      // Pages more than a page away can't be seen.
      pane.style.visibility = Math.abs(i - p) < 1 ? "visible" : "hidden";
    });

    const blob = indicatorRef.current;
    const group = tabsRef.current;
    if (!blob || !group) return;
    // Along the dock, or down the rail when the phone is on its side.
    const vertical = group.dataset.axis === "y";
    const w = ((vertical ? group.clientHeight : group.clientWidth) - 8) / TABS.length;
    let left: number;
    let right: number;
    if (p <= 0 || p >= last) {
      // Pulled past the first or last tab: the drop presses against the end and flattens.
      const over = p <= 0 ? -p : p - last;
      const squeeze = Math.min(0.3, over * 0.6);
      const anchor = p <= 0 ? 0 : last;
      left = anchor + (p <= 0 ? 0 : squeeze);
      right = anchor + 1 - (p <= 0 ? squeeze : 0);
    } else {
      // Between two tabs: the edge ahead leads, the edge behind lags, most of all half-way.
      const i0 = Math.floor(p);
      const f = p - i0;
      const pull = 0.9 * f * (1 - f);
      left = i0 + f - pull;
      right = i0 + f + 1 + pull;
    }
    const stretch = right - left - 1;
    const thin = 1 - Math.abs(stretch) * 0.28;
    if (vertical) {
      blob.style.width = "";
      blob.style.height = `${(right - left) * w}px`;
      blob.style.transform = `translate3d(0, ${left * w}px, 0) scaleX(${thin})`;
    } else {
      blob.style.height = "";
      blob.style.width = `${(right - left) * w}px`;
      blob.style.transform = `translate3d(${left * w}px, 0, 0) scaleY(${thin})`;
    }
  }, [last]);

  /** A little wobble as the drop settles on a tab. */
  const wobble = () => {
    const blob = indicatorRef.current;
    if (!blob || reducedMotion() || typeof blob.animate !== "function") return;
    const vertical = tabsRef.current?.dataset.axis === "y";
    const k = (a: number, b: number) => ({ scale: vertical ? `${b} ${a}` : `${a} ${b}` });
    blob.animate(
      [k(1, 1), k(1.08, 0.9), k(0.97, 1.04), k(1.01, 0.99), k(1, 1)],
      { duration: 460, easing: "ease-out" }
    );
  };

  /** Moves to a tab from wherever things are now; `ms` shorter after a fast throw. */
  const glideTo = useCallback(
    (target: number, ms?: number) => {
      if (motion.current?.target === target) return;
      if (motion.current) cancelAnimationFrame(motion.current.raf);
      const from = pos.current;
      if (reducedMotion() || Math.abs(from - target) < 0.001) {
        motion.current = null;
        pos.current = target;
        draw(target);
        return;
      }
      const duration = ms ?? Math.min(520, 340 + 90 * Math.abs(target - from));
      const t0 = performance.now();
      // Matches SETTLE_EASE: quick to answer, soft to land.
      const ease = (t: number) => 1 - Math.pow(1 - t, 4);
      const step = (now: number) => {
        const t = Math.min(1, (now - t0) / duration);
        pos.current = from + (target - from) * ease(t);
        if (t < 1) {
          motion.current = { raf: requestAnimationFrame(step), target };
          draw(pos.current);
        } else {
          motion.current = null;
          pos.current = target;
          draw(target);
          wobble();
        }
      };
      motion.current = { raf: requestAnimationFrame(step), target };
    },
    [draw]
  );

  useLayoutEffect(() => {
    if (swipeFrom.current !== null || tabDrag.current?.moved) return;
    glideTo(tabIndex);
  }, [tabIndex, glideTo]);

  // First frame in place, and again whenever the dock changes size or turns into the rail
  // (rotation, split screen, the dock coming back after a search).
  const dockShown = !searchFocused;
  useLayoutEffect(() => {
    draw(pos.current);
    const group = tabsRef.current;
    if (!group || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => draw(pos.current));
    ro.observe(group);
    return () => ro.disconnect();
  }, [draw, landscape, dockShown]);
  useEffect(() => () => {
    if (motion.current) cancelAnimationFrame(motion.current.raf);
  }, []);

  useEffect(() => {
    if (inboxTabRequest) setTab("inbox");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inboxTabRequest]);

  const chooseTab = (id: Tab) => {
    // Notes again from Notes goes back to the top of the shelf.
    if (id === "notes" && tab === "notes") popTo(0);
    else setTab(id);
  };

  /** A finger pulling past the first or last tab meets resistance. */
  const resist = (p: number) => (p < 0 ? p * 0.3 : p > last ? last + (p - last) * 0.3 : p);

  usePagerSwipe(mainRef, {
    enabled: !drag && !searchFocused && !query.trim(),
    // On a folder page of Notes a rightwards swipe goes back a page (PageStack), not to Home.
    allow: (dx) => !(dx > 0 && tab === "notes" && levels.length > 1),
    blocked: () => !!drag,
    onStart: () => {
      if (motion.current) cancelAnimationFrame(motion.current.raf);
      motion.current = null;
      swipeFrom.current = pos.current;
    },
    onMove: (dx) => {
      const from = swipeFrom.current ?? tabIndex;
      const width = mainRef.current?.offsetWidth || window.innerWidth;
      pos.current = resist(from - dx / width);
      draw(pos.current);
    },
    onEnd: (dx, v) => {
      const from = Math.round(swipeFrom.current ?? tabIndex);
      swipeFrom.current = null;
      const width = mainRef.current?.offsetWidth || window.innerWidth;
      const dir = dx < 0 ? 1 : -1;
      const next = Math.max(0, Math.min(last, from + dir));
      const commit = next !== from && shouldCommit(Math.abs(dx), width, v * -dir);
      const target = commit ? next : from;
      const remaining = Math.abs(target - pos.current) * width;
      const speed = Math.abs(v);
      glideTo(target, speed > 0.2 ? Math.max(220, Math.min(420, remaining / speed + 120)) : undefined);
      if (target !== tabIndex) setTab(TABS[target]);
    },
  });

  /** The highlight slides along with a finger dragged across the tabs, and the pages with it. */
  const tabPointer = {
    onPointerDown: (e: ReactPointerEvent) => {
      tabDrag.current = { id: e.pointerId, x0: tabsRef.current?.dataset.axis === "y" ? e.clientY : e.clientX, moved: false };
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const d = tabDrag.current;
      const group = tabsRef.current;
      if (!d || d.id !== e.pointerId || !group) return;
      const vertical = group.dataset.axis === "y";
      if (!d.moved && Math.abs((vertical ? e.clientY : e.clientX) - d.x0) < 8) return;
      if (!d.moved) {
        d.moved = true;
        group.setPointerCapture(e.pointerId);
        if (motion.current) cancelAnimationFrame(motion.current.raf);
        motion.current = null;
      }
      const rect = group.getBoundingClientRect();
      const w = ((vertical ? rect.height : rect.width) - 8) / TABS.length;
      const along = vertical ? e.clientY - rect.top : e.clientX - rect.left;
      pos.current = Math.max(0, Math.min(last, (along - 4 - w / 2) / w));
      draw(pos.current);
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const d = tabDrag.current;
      tabDrag.current = null;
      if (!d || !d.moved) return;
      const target = Math.round(pos.current);
      glideTo(target);
      // The pointer was captured, so no click follows: act here.
      if (TABS[target] !== tab) chooseTab(TABS[target]);
      e.preventDefault();
    },
    onPointerCancel: () => {
      tabDrag.current = null;
      glideTo(tabIndex);
    },
  };

  const dockTabs = (
    <div
      ref={tabsRef}
      data-axis={landscape ? "y" : "x"}
      className={`relative bg-leaf border border-rule p-1 flex touch-none ${
        landscape ? "w-[72px] flex-col rounded-[22px]" : "flex-1 min-w-0 h-14 rounded-[20px]"
      }`}
      {...tabPointer}
    >
      <span
        ref={indicatorRef}
        aria-hidden
        className={`absolute rounded-[16px] bg-rule-2 will-change-transform ${landscape ? "left-1 right-1 top-1" : "top-1 bottom-1 left-1"}`}
        style={{ transformOrigin: "50% 50%" }}
      />
      {dockItems.map((t, i) => {
        const active = i === tabIndex;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => chooseTab(t.id)}
            aria-current={active ? "page" : undefined}
            aria-label={t.id === "inbox" ? `Inbox, ${inboxCount} to file` : undefined}
            className={`relative z-[1] flex flex-col items-center justify-center gap-0.5 rounded-[16px] transition-colors ${
              landscape ? "h-[52px] w-full" : "flex-1 min-w-0"
            } ${active ? "text-ink-hi" : "text-soft active:text-ink-hi"}`}
          >
            <span className="relative">
              <t.icon className="w-5 h-5" />
              {t.id === "inbox" && inboxCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-sky-500 text-[10px] leading-4 font-semibold text-on-accent text-center">
                  {inboxCount > 99 ? "99+" : inboxCount}
                </span>
              )}
            </span>
            <span className={`text-[11px] ${active ? "font-semibold" : "font-medium"}`}>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
  const newButton = (
    <button
      type="button"
      onClick={() => setCreateMenuOpen(true)}
      aria-label="New note, folder or canvas"
      className={`m-press shrink-0 rounded-[20px] bg-leaf border border-rule text-ink-hi flex flex-col items-center justify-center gap-0.5 ${
        landscape ? "w-[72px] h-[52px]" : "w-14 h-14"
      }`}
    >
      <Plus className="w-5 h-5" strokeWidth={2.25} />
      <span className="text-[11px] font-medium text-soft">New</span>
    </button>
  );
  const roughButton = (
    <button
      type="button"
      onClick={onNewRoughNote}
      aria-label="New rough note"
      className={`m-press shrink-0 rounded-[20px] bg-sky-500 text-on-accent flex flex-col items-center justify-center gap-0.5 shadow-[0_6px_20px_rgba(0,0,0,0.35)] ${
        landscape ? "w-[72px] h-14" : "w-16 h-14"
      }`}
    >
      <PenLine className="w-5 h-5" strokeWidth={2.25} />
      <span className="text-[11px] font-semibold">Rough</span>
    </button>
  );
  const dock = landscape ? (
    // On its side: a rail down the left edge, clear of a camera cutout there. The tabs at the top,
    // where the thumb holding that edge reaches; writing at the bottom.
    <nav aria-label="Primary" className="shrink-0 h-full bg-page border-r border-rule pl-safe pt-safe pb-safe">
      <div className="h-full w-[88px] py-2 flex flex-col items-center gap-2 overflow-hidden">
        {dockTabs}
        <span className="flex-1 min-h-0" />
        {newButton}
        {roughButton}
      </div>
    </nav>
  ) : (
    <nav aria-label="Primary" className="shrink-0 bg-page pb-safe">
      <div className="h-[72px] px-3 flex items-center gap-2">
        {dockTabs}
        {newButton}
        {roughButton}
      </div>
    </nav>
  );

  // ---- shell -------------------------------------------------------------
  const sheetNode = itemSheet?.node;
  const sheetIndex = itemSheet ? itemSheet.siblings.findIndex((s) => s.path === itemSheet.node.path) : -1;
  const closeItemSheet = () => setItemSheet(null);
  const moveTargets = moving
    ? ["", ...folders].filter((f) => f !== getParentPath(moving) && f !== moving && !f.startsWith(`${moving}/`))
    : [];
  /** New things go into the folder the shelf is showing, while it's showing. */
  const createParent = tab === "notes" ? shelfFolder : "";
  const startCreate = (type: "note" | "folder" | "canvas") => {
    setCreateMenuOpen(false);
    setCreating({ type, parent: createParent });
  };

  return (
    <div className="m-shell relative flex flex-col h-app w-screen overflow-hidden bg-page text-ink select-none">
      {/* The page underneath: moves aside when a note or the settings slide over it. */}
      <div ref={pageRef} className={`flex-1 min-h-0 flex ${landscape ? "flex-row" : "flex-col"}`}>
        {landscape && !searchFocused && dock}
        <main ref={mainRef} className="flex-1 min-h-0 min-w-0 relative overflow-hidden">
          {[dashboardTab, notesTab, inboxPage].map((content, i) => (
            <div
              key={TABS[i]}
              ref={(node) => {
                paneRefs.current[i] = node;
              }}
              // Sideways, the right edge keeps clear of a camera cutout there (the rail has the left).
              className={`absolute inset-0 flex flex-col bg-page ${landscape ? "pr-safe" : ""}`}
              aria-hidden={i !== tabIndex || undefined}
              inert={i !== tabIndex || undefined}
            >
              {content}
            </div>
          ))}
        </main>
        {/* While typing a search the keyboard needs the room. */}
        {!landscape && !searchFocused && dock}
      </div>

      <PushedScreen open={settingsOpen} onSwipedBack={closeSettings} underRef={pageRef} label="Sync and settings">
        {settingsScreen}
      </PushedScreen>

      <PushedScreen
        open={!!activeFilePath}
        onSwipedBack={leaveNote}
        underRef={pageRef}
        accept={editorSwipeAccept}
        blocked={editorSwipeBlocked}
        // Ends where the keyboard begins, so the formatting bar sits right above it (see useKeyboardOverlap).
        style={{ bottom: keyboardOverlap }}
        label="Note"
      >
        {editorScreen}
      </PushedScreen>

      {/* Create menu */}
      <Sheet open={createMenuOpen} onClose={() => setCreateMenuOpen(false)} title="New" subtitle={createParent ? `In ${createParent}` : undefined}>
        <SheetAction icon={FilePlus} label="Note" hint="A Markdown document" onClick={() => startCreate("note")} />
        <SheetAction icon={FolderPlus} label="Folder" hint="Group related notes" onClick={() => startCreate("folder")} />
        <SheetAction icon={LayoutGrid} label="Canvas" hint="A freeform board of cards and notes" onClick={() => startCreate("canvas")} />
      </Sheet>

      {/* Sort order */}
      <Sheet open={sortSheetOpen} onClose={() => setSortSheetOpen(false)} title="Note order">
        {(
          [
            ["custom", "Custom order", "Arrange by holding an item and dragging it"],
            ["alpha-asc", "Name A–Z", undefined],
            ["alpha-desc", "Name Z–A", undefined],
          ] as const
        ).map(([mode, label, hint]) => (
          <SheetAction
            key={mode}
            icon={sortMode === mode ? Check : ArrowUpDown}
            label={label}
            hint={hint}
            selected={sortMode === mode}
            onClick={() => {
              setSortMode(mode);
              setSortSheetOpen(false);
            }}
          />
        ))}
      </Sheet>

      {/* Row actions */}
      <Sheet
        open={!!sheetNode}
        onClose={closeItemSheet}
        title={sheetNode ? (sheetNode.isDirectory ? sheetNode.name : displayName(sheetNode.name)) : undefined}
        subtitle={sheetNode ? getParentPath(sheetNode.path) || undefined : undefined}
      >
        {sheetNode && itemSheet && (
          <>
            <SheetAction
              icon={pinnedPaths.has(sheetNode.path) ? PinOff : Pin}
              label={pinnedPaths.has(sheetNode.path) ? "Unpin from dashboard" : "Pin to dashboard"}
              onClick={() => {
                togglePin(sheetNode.path, sheetNode.isDirectory);
                closeItemSheet();
              }}
            />
            {sheetNode.isDirectory && (
              <>
                <SheetAction
                  icon={FilePlus}
                  label="New note here"
                  onClick={() => {
                    closeItemSheet();
                    setCreating({ type: "note", parent: sheetNode.path });
                  }}
                />
                <SheetAction
                  icon={FolderPlus}
                  label="New folder here"
                  onClick={() => {
                    closeItemSheet();
                    setCreating({ type: "folder", parent: sheetNode.path });
                  }}
                />
              </>
            )}
            <SheetAction
              icon={Pencil}
              label="Rename"
              onClick={() => {
                closeItemSheet();
                setRenaming({ path: sheetNode.path, name: sheetNode.name, isDirectory: sheetNode.isDirectory });
              }}
            />
            <SheetAction
              icon={FolderInput}
              label="Move to folder"
              onClick={() => {
                closeItemSheet();
                setMoving(sheetNode.path);
              }}
            />
            {itemSheet.siblings.length > 1 && (
              <>
                <SheetAction
                  icon={ArrowUp}
                  label="Move up"
                  disabled={sheetIndex <= 0}
                  onClick={() => {
                    moveStep(sheetNode, itemSheet.siblings, "up");
                    closeItemSheet();
                  }}
                />
                <SheetAction
                  icon={ArrowDown}
                  label="Move down"
                  disabled={sheetIndex === -1 || sheetIndex >= itemSheet.siblings.length - 1}
                  onClick={() => {
                    moveStep(sheetNode, itemSheet.siblings, "down");
                    closeItemSheet();
                  }}
                />
              </>
            )}
            <SheetAction
              icon={Trash2}
              label="Delete"
              tone="danger"
              onClick={() => {
                closeItemSheet();
                setDeleting({ path: sheetNode.path, name: sheetNode.name, isDirectory: sheetNode.isDirectory });
              }}
            />
          </>
        )}
      </Sheet>

      {/* Editor overflow menu */}
      <Sheet open={editorMenuOpen} onClose={() => setEditorMenuOpen(false)} title={displayName(activeName)}>
        {!activeIsCanvas && (
          <>
            <SheetAction
              icon={ArrowLeftRight}
              label="Links & backlinks"
              hint="Notes this one links to, and notes linking here"
              onClick={() => {
                setEditorMenuOpen(false);
                editorApi.current?.toggleLinks();
              }}
            />
            <SheetAction
              icon={ImageIcon}
              label="Insert image"
              onClick={() => {
                setEditorMenuOpen(false);
                editorApi.current?.openInsertImage();
              }}
            />
          </>
        )}
        <SheetAction
          icon={activeFilePath && pinnedPaths.has(activeFilePath) ? PinOff : Pin}
          label={activeFilePath && pinnedPaths.has(activeFilePath) ? "Unpin from dashboard" : "Pin to dashboard"}
          onClick={() => {
            setEditorMenuOpen(false);
            if (activeFilePath) togglePin(activeFilePath, false);
          }}
        />
        <SheetAction
          icon={Pencil}
          label="Rename"
          onClick={() => {
            setEditorMenuOpen(false);
            if (activeFilePath) setRenaming({ path: activeFilePath, name: activeName, isDirectory: false });
          }}
        />
        <SheetAction
          icon={FolderInput}
          label="Move to folder"
          onClick={() => {
            setEditorMenuOpen(false);
            if (activeFilePath) setMoving(activeFilePath);
          }}
        />
        <SheetAction
          icon={Trash2}
          label="Delete"
          tone="danger"
          onClick={() => {
            setEditorMenuOpen(false);
            if (activeFilePath) setDeleting({ path: activeFilePath, name: activeName, isDirectory: false });
          }}
        />
      </Sheet>

      {/* Move destination picker */}
      <Sheet open={!!moving} onClose={() => setMoving(null)} title="Move to" subtitle={moving ? displayName(baseName(moving)) : undefined}>
        {moveTargets.length === 0 ? (
          <p className="px-3 py-4 text-[15px] text-soft">There's nowhere else to move this yet. Create a folder first.</p>
        ) : (
          moveTargets.map((f) => (
            <SheetAction
              key={f || "/"}
              icon={f ? Folder : Home}
              label={f ? baseName(f) : "Top level"}
              hint={f.includes("/") ? getParentPath(f) : undefined}
              onClick={() => moving && moveTo(moving, f)}
            />
          ))
        )}
      </Sheet>

      <TextPromptSheet
        open={!!creating}
        title={creating?.type === "folder" ? "New folder" : creating?.type === "canvas" ? "New canvas" : "New note"}
        subtitle={creating?.parent ? `In ${creating.parent}` : undefined}
        placeholder={creating?.type === "folder" ? "Folder name" : creating?.type === "canvas" ? "Canvas name" : "Note title"}
        suffix={creating?.type === "folder" ? undefined : creating?.type === "canvas" ? ".canvas" : ".md"}
        confirmLabel="Create"
        onSubmit={submitCreate}
        onClose={() => setCreating(null)}
      />

      <TextPromptSheet
        open={!!renaming}
        title={renaming?.isDirectory ? "Rename folder" : "Rename"}
        initialValue={renaming ? (renaming.isDirectory ? renaming.name : displayName(renaming.name)) : ""}
        suffix={renaming && !renaming.isDirectory ? fileExt(renaming.name) || ".md" : undefined}
        confirmLabel="Rename"
        onSubmit={submitRename}
        onClose={() => setRenaming(null)}
      />

      <ConfirmSheet
        open={!!deleting}
        title={deleting?.isDirectory ? `Delete folder “${deleting.name}”?` : `Delete “${displayName(deleting?.name ?? "")}”?`}
        message={
          deleting?.isDirectory
            ? "The folder and everything inside it will be removed from this device. The deletion reaches your other devices the next time you save."
            : "This removes the file from this device. The deletion reaches your other devices the next time you save."
        }
        confirmLabel="Delete"
        onConfirm={() => {
          if (deleting) onDeleteFile(deleting.path);
          setDeleting(null);
        }}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
};
