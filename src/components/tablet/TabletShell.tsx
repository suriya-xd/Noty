import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FC } from "react";
import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import type { MobileShellProps } from "../mobile/MobileShell";
import { ConfirmSheet, Sheet, SheetAction, TextPromptSheet } from "../mobile/mobileUi";
import { summarizeSync } from "../syncLook";
import { isPinned, recordOpened, togglePin } from "../../utils/quickAccess";
import { isAssetPath } from "../../utils/assets";
import { useBackLayer, useBackNavigation } from "../../utils/backNavigation";
import { listFolder, topFolders, type ListItem, type Section } from "./tabletModel";
import { TabletList } from "./TabletList";
import { TabletNav, TabletRail } from "./TabletNav";
import { TabletPage } from "./TabletPage";
import { baseName, displayName, isCanvasPath, parentPath, useWindowWidth, WIDE_PX } from "./tabletUi";

export type TabletShellProps = Omit<MobileShellProps, "onSimulateState">;

const FOCUS_KEY = "noetic.tablet.focus";
const EDGE_PX = 24;
const OPEN_DRAG_PX = 48;
const RECENT_COUNT = 15;

type Prompt =
  | { kind: "new-note" | "new-folder"; folder: string }
  | { kind: "rename"; item: ListItem };

/**
 * The tablet layout. Wide (landscape): navigation, list and page side by side, with a focus mode
 * that folds the first two into a rail. Narrow (portrait): the page alone, navigation and list in
 * a drawer from the left edge.
 */
export const TabletShell: FC<TabletShellProps> = (props) => {
  const {
    files,
    status,
    activeFilePath,
    isLoading,
    syncProblem,
    inboxCount,
    folderRequest,
    inboxTabRequest,
    onSelectFile,
    onCreateFile,
    onCreateFolder,
    onDeleteFile,
    onRenameFile,
    onSync,
    onOpenConflicts,
    onOpenOnboarding,
  } = props;
  useBackNavigation();

  const width = useWindowWidth();
  const wide = width >= WIDE_PX;
  const [section, setSection] = useState<Section>("home");
  const [folderAsked, setFolderAsked] = useState("");
  const [focus, setFocus] = useState(() => localStorage.getItem(FOCUS_KEY) === "1");
  const [drawerOpen, setDrawerOpen] = useState(() => !activeFilePath);
  const [menuFor, setMenuFor] = useState<ListItem | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [deleting, setDeleting] = useState<ListItem | null>(null);

  useEffect(() => localStorage.setItem(FOCUS_KEY, focus ? "1" : "0"), [focus]);

  const { folder, items } = useMemo(() => listFolder(files, folderAsked), [files, folderAsked]);
  const folders = useMemo(() => topFolders(files), [files]);
  const existing = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const f of files) m.set(f.path.replace(/\\/g, "/"), f.is_directory);
    // Folders implied only by their files.
    for (const f of files) {
      let p = parentPath(f.path.replace(/\\/g, "/"));
      while (p && !m.has(p)) {
        m.set(p, true);
        p = parentPath(p);
      }
    }
    return m;
  }, [files]);
  const modified = useMemo(() => new Map(files.map((f) => [f.path.replace(/\\/g, "/"), f.modified_ms])), [files]);
  const recent = useMemo(
    () =>
      files
        .filter((f) => !f.is_directory && !isAssetPath(f.path))
        .sort((a, b) => b.modified_ms - a.modified_ms)
        .slice(0, RECENT_COUNT)
        .map((f) => {
          const path = f.path.replace(/\\/g, "/");
          return { path, name: baseName(path), isDirectory: false };
        }),
    [files]
  );
  const sync = summarizeSync(status, syncProblem);

  const drawerMode = !wide;
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  useBackLayer(drawerMode && drawerOpen, closeDrawer);

  const openFolder = useCallback((path: string) => {
    setSection("notes");
    setFolderAsked(path);
    if (path) recordOpened(path, true);
    setFocus(false);
  }, []);
  const openFile = useCallback(
    (path: string) => {
      onSelectFile(path);
      setDrawerOpen(false);
    },
    [onSelectFile]
  );
  const chooseSection = (s: Section) => {
    setSection(s);
    if (s === "notes") setFolderAsked("");
    setFocus(false);
  };

  // Whatever opened a note (a row, a link in another note, a widget), the page is what's wanted.
  useEffect(() => {
    if (activeFilePath) setDrawerOpen(false);
  }, [activeFilePath]);

  // A tap on a folder in the home screen widget; a text shared into the inbox.
  useEffect(() => {
    if (!folderRequest) return;
    openFolder(folderRequest.path);
    setDrawerOpen(true);
  }, [folderRequest, openFolder]);
  useEffect(() => {
    if (!inboxTabRequest) return;
    setSection("inbox");
    setFocus(false);
    setDrawerOpen(true);
  }, [inboxTabRequest]);

  const syncAction = () => {
    if (sync.action === "connect") onOpenOnboarding();
    else if (sync.action === "conflicts") onOpenConflicts();
    else onSync();
  };

  // Swiping in from the left edge opens the drawer.
  const edgeStart = useRef<{ x: number; id: number } | null>(null);

  const submitPrompt = (raw: string) => {
    const name = raw.trim().replace(/[\\/]/g, "-");
    if (!prompt || !name) return setPrompt(null);
    if (prompt.kind === "rename") {
      const { item } = prompt;
      const ext = item.isDirectory ? "" : isCanvasPath(item.path) ? ".canvas" : ".md";
      const dir = parentPath(item.path);
      const next = `${dir ? `${dir}/` : ""}${name.endsWith(ext) ? name : name + ext}`;
      if (next !== item.path) void onRenameFile(item.path, next);
    } else {
      const prefix = prompt.folder ? `${prompt.folder}/` : "";
      if (prompt.kind === "new-folder") onCreateFolder(`${prefix}${name}`);
      else onCreateFile(`${prefix}${name.endsWith(".md") ? name : `${name}.md`}`);
    }
    setPrompt(null);
  };

  const activeItem: ListItem | null = activeFilePath
    ? { path: activeFilePath, name: baseName(activeFilePath), isDirectory: false }
    : null;
  const newNoteHere = () => setPrompt({ kind: "new-note", folder: section === "notes" ? folder : "" });

  const nav = (
    <TabletNav
      section={section}
      folder={folder}
      topFolders={folders}
      existing={existing}
      activeFilePath={activeFilePath}
      status={status}
      sync={sync}
      isLoading={isLoading}
      inboxCount={inboxCount}
      onSection={chooseSection}
      onOpenFolder={openFolder}
      onOpenFile={openFile}
      onOpenWorkspaces={props.onOpenWorkspaces}
      onOpenSettings={props.onOpenAccountSettings}
      onSyncAction={syncAction}
      onNewRoughNote={props.onNewRoughNote}
    />
  );
  const list = (
    <TabletList
      section={section}
      folder={folder}
      items={items}
      recent={recent}
      modified={modified}
      activeFilePath={activeFilePath}
      status={status}
      inboxPage={props.inboxPage}
      onOpenFolder={openFolder}
      onOpenFile={openFile}
      onItemMenu={setMenuFor}
      onNewNote={() => setPrompt({ kind: "new-note", folder })}
      onNewFolder={() => setPrompt({ kind: "new-folder", folder })}
    />
  );

  return (
    <div className="relative flex-1 min-h-0 flex overflow-hidden bg-page pt-safe">
      {wide &&
        (focus ? (
          <TabletRail
            section={section}
            inboxCount={inboxCount}
            sync={sync}
            onExpand={() => setFocus(false)}
            onSection={chooseSection}
            onOpenSettings={props.onOpenAccountSettings}
            onSyncAction={syncAction}
            onNewRoughNote={props.onNewRoughNote}
          />
        ) : (
          <>
            <div className="w-[272px] shrink-0 border-r border-rule">{nav}</div>
            <div className="w-[340px] shrink-0 border-r border-rule">{list}</div>
          </>
        ))}

      <div className="flex-1 min-w-0">
        <TabletPage
          vaultPath={props.vaultPath}
          files={files}
          activeFilePath={activeFilePath}
          activeFileContent={props.activeFileContent}
          editorVersion={props.editorVersion}
          noteBanner={props.noteBanner}
          sync={sync}
          isLoading={isLoading}
          drawerMode={drawerMode}
          focus={focus}
          showSync={drawerMode || focus}
          onOpenDrawer={() => setDrawerOpen(true)}
          onToggleFocus={() => setFocus((f) => !f)}
          onOpenFolder={(path) => {
            openFolder(path);
            if (drawerMode) setDrawerOpen(true);
          }}
          onOpenFile={openFile}
          onNoteMenu={() => activeItem && setMenuFor(activeItem)}
          onSyncAction={syncAction}
          onNewNote={newNoteHere}
          onNewRoughNote={props.onNewRoughNote}
          onDebouncedSave={props.onDebouncedSave}
          onRenameFile={onRenameFile}
          onCreateFile={onCreateFile}
          onRefreshFiles={props.onRefreshFiles}
          onPreviewImage={props.onPreviewImage}
        />
      </div>

      {drawerMode && (
        <>
          {/* The left edge: a swipe from here pulls the drawer in. */}
          {!drawerOpen && (
            <div
              aria-hidden
              className="absolute left-0 top-0 bottom-0 z-30"
              style={{ width: EDGE_PX, touchAction: "pan-y" }}
              onPointerDown={(e) => (edgeStart.current = { x: e.clientX, id: e.pointerId })}
              onPointerMove={(e) => {
                const s = edgeStart.current;
                if (s && s.id === e.pointerId && e.clientX - s.x > OPEN_DRAG_PX) {
                  edgeStart.current = null;
                  setDrawerOpen(true);
                }
              }}
              onPointerUp={() => (edgeStart.current = null)}
              onPointerCancel={() => (edgeStart.current = null)}
            />
          )}
          <div
            aria-hidden={!drawerOpen}
            onClick={closeDrawer}
            className={`t-fade absolute inset-0 z-40 bg-black ${drawerOpen ? "opacity-60" : "opacity-0 pointer-events-none"}`}
          />
          <div
            role="dialog"
            aria-modal={drawerOpen}
            aria-label="Notes"
            inert={!drawerOpen}
            className={`t-drawer absolute left-0 top-0 bottom-0 z-50 flex shadow-[16px_0_48px_rgba(0,0,0,0.45)] ${
              drawerOpen ? "translate-x-0" : "-translate-x-full"
            }`}
          >
            <div className="w-[248px] border-r border-rule pt-safe">{nav}</div>
            <div className="w-[324px] border-r border-rule pt-safe">{list}</div>
          </div>
        </>
      )}

      {/* An item's menu: the same actions for a row's ⋯, a long press and the open note's ⋯. */}
      <Sheet
        open={!!menuFor}
        onClose={() => setMenuFor(null)}
        title={menuFor ? (menuFor.isDirectory ? menuFor.name : displayName(menuFor.name)) : ""}
        subtitle={menuFor ? parentPath(menuFor.path) || "All notes" : undefined}
      >
        {menuFor && (
          <div className="px-3 pb-4">
            <SheetAction
              icon={isPinned(menuFor.path) ? PinOff : Pin}
              label={isPinned(menuFor.path) ? "Unpin" : "Pin"}
              hint="Pinned items sit in the sidebar, on Home and in the widget"
              onClick={() => {
                togglePin(menuFor.path, menuFor.isDirectory);
                setMenuFor(null);
              }}
            />
            <SheetAction
              icon={Pencil}
              label="Rename"
              onClick={() => {
                setPrompt({ kind: "rename", item: menuFor });
                setMenuFor(null);
              }}
            />
            <SheetAction
              icon={Trash2}
              label="Delete"
              tone="danger"
              onClick={() => {
                setDeleting(menuFor);
                setMenuFor(null);
              }}
            />
          </div>
        )}
      </Sheet>

      <TextPromptSheet
        open={!!prompt}
        title={prompt?.kind === "rename" ? "Rename" : prompt?.kind === "new-folder" ? "New folder" : "New note"}
        subtitle={prompt && prompt.kind !== "rename" ? (prompt.folder ? `In ${prompt.folder}` : "In All notes") : undefined}
        initialValue={
          prompt?.kind === "rename" ? (prompt.item.isDirectory ? prompt.item.name : displayName(prompt.item.name)) : ""
        }
        placeholder={prompt?.kind === "new-folder" ? "Folder name" : "Note title"}
        suffix={prompt?.kind === "new-note" ? ".md" : undefined}
        confirmLabel={prompt?.kind === "rename" ? "Rename" : "Create"}
        onSubmit={submitPrompt}
        onClose={() => setPrompt(null)}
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
