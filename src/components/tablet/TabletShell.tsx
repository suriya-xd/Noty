import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FC } from "react";
import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import type { MobileShellProps } from "../mobile/MobileShell";
import { ConfirmSheet, Sheet, SheetAction, TextPromptSheet } from "../mobile/mobileUi";
import { summarizeSync } from "../syncLook";
import { isPinned, recordOpened, togglePin } from "../../utils/quickAccess";
import { isAssetPath } from "../../utils/assets";
import { useBackLayer, useBackNavigation } from "../../utils/backNavigation";
import { countInside, listFolder, topFolders, type ListItem, type Section } from "./tabletModel";
import { TabletDesk } from "./TabletDesk";
import { TabletList } from "./TabletList";
import { TabletNav, TabletRail } from "./TabletNav";
import { TabletPage } from "./TabletPage";
import { baseName, displayName, parentPath, useWindowWidth, WIDE_PX } from "./tabletUi";

export type TabletShellProps = Omit<MobileShellProps, "onSimulateState">;

const FOCUS_KEY = "noetic.tablet.focus";
const RECENT_COUNT = 15;

type Prompt =
  | { kind: "new-note" | "new-folder"; folder: string }
  | { kind: "rename"; item: ListItem };

const norm = (p: string) => p.replace(/\\/g, "/");

/**
 * The tablet layout, a writing desk. Wide (landscape): the shelf (workspace, pins, notebooks), the
 * index of the chosen place and the page side by side; focus mode folds the first two into a rail.
 * Narrow (portrait): the page alone, shelf and index in a drawer from the menu button.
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
  const drawerMode = !wide;
  const [section, setSection] = useState<Section>("home");
  const [folderAsked, setFolderAsked] = useState("");
  const [focus, setFocus] = useState(() => localStorage.getItem(FOCUS_KEY) === "1");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<ListItem | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [deleting, setDeleting] = useState<ListItem | null>(null);

  useEffect(() => localStorage.setItem(FOCUS_KEY, focus ? "1" : "0"), [focus]);

  const { folder, items } = useMemo(() => listFolder(files, folderAsked), [files, folderAsked]);
  const totals = useMemo(() => countInside(files, ""), [files]);
  const notesIn = useCallback((path: string) => countInside(files, path).notes, [files]);
  const notebooks = useMemo(
    () => topFolders(files).map((f) => ({ ...f, notes: countInside(files, f.path).notes })),
    [files]
  );
  const existing = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const f of files) m.set(norm(f.path), f.is_directory);
    // Folders implied only by their files.
    for (const f of files) {
      let p = parentPath(norm(f.path));
      while (p && !m.has(p)) {
        m.set(p, true);
        p = parentPath(p);
      }
    }
    return m;
  }, [files]);
  const modified = useMemo(() => new Map(files.map((f) => [norm(f.path), f.modified_ms])), [files]);
  const recentFiles = useMemo(
    () =>
      files
        .filter((f) => !f.is_directory && !isAssetPath(f.path))
        .sort((a, b) => b.modified_ms - a.modified_ms)
        .slice(0, RECENT_COUNT),
    [files]
  );
  const recent = useMemo(
    () => recentFiles.map((f) => ({ path: norm(f.path), name: baseName(norm(f.path)), isDirectory: false })),
    [recentFiles]
  );
  const latest = recent[0] ? { ...recent[0], modified: recentFiles[0].modified_ms } : null;
  const sync = summarizeSync(status, syncProblem);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  useBackLayer(drawerMode && drawerOpen, closeDrawer);

  // Focus mode belongs to the wide layout: browsing from the portrait drawer leaves it as it was.
  const leaveFocus = useCallback(() => {
    if (wide) setFocus(false);
  }, [wide]);
  const openFolder = useCallback(
    (path: string) => {
      setSection("notes");
      setFolderAsked(path);
      if (path) recordOpened(path, true);
      leaveFocus();
    },
    [leaveFocus]
  );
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
    leaveFocus();
  };
  /** From the page or the desk: show a place, in the drawer when the index lives there. */
  const showInIndex = (show: () => void) => {
    show();
    if (drawerMode) setDrawerOpen(true);
  };

  // Whatever opened a note (a row, a link in another note, a widget), the page is what's wanted.
  useEffect(() => {
    if (activeFilePath) setDrawerOpen(false);
  }, [activeFilePath]);

  // A tap on a folder in the home screen widget; a text shared into the inbox. Each request is
  // handled once (by its seq). One already waiting when the shell mounts is acted on: a widget tap
  // that starts the app arrives before this lazily loaded shell does (as on the phone).
  const handled = useRef({ folder: -1, inbox: -1 });
  useEffect(() => {
    if (!folderRequest || folderRequest.seq === handled.current.folder) return;
    handled.current.folder = folderRequest.seq;
    openFolder(folderRequest.path);
    if (drawerMode) setDrawerOpen(true);
  }, [folderRequest, openFolder, drawerMode]);
  useEffect(() => {
    if (!inboxTabRequest || inboxTabRequest.seq === handled.current.inbox) return;
    handled.current.inbox = inboxTabRequest.seq;
    setSection("inbox");
    leaveFocus();
    if (drawerMode) setDrawerOpen(true);
  }, [inboxTabRequest, leaveFocus, drawerMode]);

  const syncAction = () => {
    if (sync.action === "connect") onOpenOnboarding();
    else if (sync.action === "conflicts") onOpenConflicts();
    else onSync();
  };

  const submitPrompt = (raw: string) => {
    const name = raw.trim().replace(/[\\/]/g, "-");
    if (!prompt || !name) return setPrompt(null);
    if (prompt.kind === "rename") {
      const { item } = prompt;
      // Keep the file's own extension (.md, .canvas or anything else); folders have none.
      const ext = item.isDirectory ? "" : (item.name.match(/\.[^./]+$/)?.[0] ?? ".md");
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
  const shelfHidden = drawerMode || focus;

  const nav = (
    <TabletNav
      section={section}
      folder={folder}
      notebooks={notebooks}
      totals={totals}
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
      notesIn={notesIn}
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
  const desk = (
    <TabletDesk
      workspace={status?.branch ?? ""}
      totalNotes={totals.notes}
      inboxCount={inboxCount}
      latest={latest}
      notebooks={shelfHidden ? notebooks : null}
      recent={shelfHidden ? recent.slice(1, 7).map((r) => ({ ...r, modified: modified.get(r.path) ?? 0 })) : null}
      shelfHidden={shelfHidden}
      onOpenFile={openFile}
      onOpenFolder={(path) => showInIndex(() => openFolder(path))}
      onOpenInbox={() => showInIndex(() => chooseSection("inbox"))}
      onNewNote={() => setPrompt({ kind: "new-note", folder: section === "notes" ? folder : "" })}
      onNewRoughNote={props.onNewRoughNote}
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
            <div className="w-[348px] shrink-0 border-r border-rule">{list}</div>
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
          showSync={shelfHidden}
          desk={desk}
          onOpenDrawer={() => setDrawerOpen(true)}
          onToggleFocus={() => setFocus((f) => !f)}
          onOpenFolder={(path) => showInIndex(() => openFolder(path))}
          onOpenFile={openFile}
          onNoteMenu={() => activeItem && setMenuFor(activeItem)}
          onSyncAction={syncAction}
          onDebouncedSave={props.onDebouncedSave}
          onRenameFile={onRenameFile}
          onCreateFile={onCreateFile}
          onRefreshFiles={props.onRefreshFiles}
          onPreviewImage={props.onPreviewImage}
        />
      </div>

      {drawerMode && (
        <>
          <div
            aria-hidden={!drawerOpen}
            onClick={closeDrawer}
            className={`t-fade absolute inset-0 z-40 bg-black ${drawerOpen ? "opacity-60" : "opacity-0 pointer-events-none"}`}
          />
          <div
            role="dialog"
            aria-modal={drawerOpen}
            aria-label="Shelf and index"
            inert={!drawerOpen}
            className={`t-drawer absolute left-0 top-0 bottom-0 z-50 flex ${
              drawerOpen ? "translate-x-0 shadow-[16px_0_48px_rgba(0,0,0,0.45)]" : "-translate-x-full"
            }`}
          >
            <div className="w-[256px] border-r border-rule pt-safe">{nav}</div>
            <div className="w-[332px] border-r border-rule pt-safe">{list}</div>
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
              hint="Pinned items sit on the shelf and in the widget"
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
