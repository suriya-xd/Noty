import { useCallback, useEffect, useMemo, useState } from "react";
import type { FC } from "react";
import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { useLatest } from "../../lib/useLatest";
import { allNodes, buildFileTree } from "../../notes/noteTree";
import { folderOf, titleOf } from "../../notes/paths";
import { isPinned, recordOpened, togglePin } from "../../notes/quickAccess";
import type { OpenFileOptions } from "../../notes/useNotes";
import { useBackLayer, useBackNavigation } from "../../platform/backNavigation";
import { fileMarks } from "../../sync/fileMark";
import { Sheet, SheetAction } from "../../ui/touch/touchUi";
import type { ShellProps } from "../shellProps";
import { useItemSheets } from "../useItemSheets";
import { TabletDesk } from "./TabletDesk";
import { TabletList } from "./TabletList";
import { countInside, listFolder } from "./tabletModel";
import type { Section } from "./tabletModel";
import { TabletNav, TabletRail } from "./TabletNav";
import { TabletPage } from "./TabletPage";
import { useWindowWidth, WIDE_PX } from "./tabletUi";

const FOCUS_KEY = "noetic.tablet.focus";
const RECENT_COUNT = 15;

/**
 * The tablet layout, a writing desk. Wide (landscape): the shelf (workspace, pins, notebooks), the
 * index of the chosen place and the page side by side; focus mode folds the first two into a rail.
 * Narrow (portrait): the page alone, shelf and index in a drawer from the menu button.
 */
export const TabletShell: FC<ShellProps> = (shell) => {
  const { notes, inboxCount, folderRequest, inboxRequest, newRoughNote } = shell;
  const { listed, openNote, openPath } = notes;
  useBackNavigation();

  const wide = useWindowWidth() >= WIDE_PX;
  const drawerMode = !wide;
  const [section, setSection] = useState<Section>("home");
  const [folderAsked, setFolderAsked] = useState("");
  const [focus, setFocus] = useState(() => localStorage.getItem(FOCUS_KEY) === "1");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menuFor, setMenuFor] = useState<{ path: string; isDirectory: boolean } | null>(null);
  const sheets = useItemSheets(notes);

  useEffect(() => localStorage.setItem(FOCUS_KEY, focus ? "1" : "0"), [focus]);

  const tree = useMemo(() => buildFileTree(listed), [listed]);
  const { folder, items } = useMemo(() => listFolder(tree, folderAsked), [tree, folderAsked]);
  const totals = useMemo(() => countInside(tree), [tree]);
  const notebooks = useMemo(
    () =>
      listFolder(tree, "")
        .items.filter((n) => n.isDirectory)
        .map((n) => ({ ...n, notes: countInside(n.children).notes })),
    [tree]
  );
  const recent = useMemo(
    () =>
      allNodes(tree)
        .filter((n) => !n.isDirectory)
        .sort((a, b) => b.modified - a.modified)
        .slice(0, RECENT_COUNT),
    [tree]
  );
  const marks = useMemo(() => fileMarks(notes.status), [notes.status]);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  useBackLayer(drawerMode && drawerOpen, closeDrawer);
  const listShown = drawerMode ? drawerOpen : !focus;
  useBackLayer(listShown && !!query.trim(), () => setQuery(""));

  // Focus mode belongs to the wide layout: browsing from the portrait drawer leaves it as it was.
  const leaveFocus = useCallback(() => {
    if (wide) setFocus(false);
  }, [wide]);
  const openFolder = useCallback(
    (path: string) => {
      setSection("notes");
      setFolderAsked(path);
      setQuery("");
      if (path) recordOpened(path, true);
      leaveFocus();
    },
    [leaveFocus]
  );
  const openFile = useCallback(
    (path: string, options?: OpenFileOptions) => {
      void openNote(path, options);
      setDrawerOpen(false);
    },
    [openNote]
  );
  const chooseSection = (s: Section) => {
    setSection(s);
    setQuery("");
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
    if (openPath) setDrawerOpen(false);
  }, [openPath]);

  // A tap on a folder in the home screen widget; a text shared into the inbox.
  const showFolder = useLatest((path: string) => showInIndex(() => openFolder(path)));
  useEffect(() => {
    if (folderRequest) showFolder.current(folderRequest.path);
  }, [folderRequest, showFolder]);
  const showInbox = useLatest(() => showInIndex(() => chooseSection("inbox")));
  useEffect(() => {
    if (inboxRequest) showInbox.current();
  }, [inboxRequest, showInbox]);

  const shelfHidden = drawerMode || focus;

  const nav = (
    <TabletNav
      shell={shell}
      section={section}
      folder={folder}
      notebooks={notebooks}
      totals={totals}
      onSection={chooseSection}
      onOpenFolder={openFolder}
      onOpenFile={openFile}
    />
  );
  const list = (
    <TabletList
      section={section}
      folder={folder}
      items={items}
      recent={recent}
      activeFilePath={openPath}
      marks={marks}
      inboxPage={shell.inboxPage}
      listed={listed}
      query={query}
      onQuery={setQuery}
      onOpenFolder={openFolder}
      onOpenFile={openFile}
      onItemMenu={setMenuFor}
      onNewNote={() => sheets.create("note", folder)}
      onNewFolder={() => sheets.create("folder", folder)}
    />
  );
  const desk = (
    <TabletDesk
      workspace={notes.workspace}
      totalNotes={totals.notes}
      inboxCount={inboxCount}
      latest={recent[0]}
      notebooks={shelfHidden ? notebooks : null}
      recent={shelfHidden ? recent.slice(1, 7) : null}
      shelfHidden={shelfHidden}
      onOpenFile={openFile}
      onOpenFolder={(path) => showInIndex(() => openFolder(path))}
      onOpenInbox={() => showInIndex(() => chooseSection("inbox"))}
      onNewNote={() => sheets.create("note", section === "notes" ? folder : "")}
      onNewRoughNote={newRoughNote}
    />
  );

  return (
    <div className="relative flex-1 min-h-0 flex overflow-hidden bg-page pt-safe">
      {wide &&
        (focus ? (
          <TabletRail shell={shell} section={section} onExpand={() => setFocus(false)} onSection={chooseSection} />
        ) : (
          <>
            <div className="w-[272px] shrink-0 border-r border-rule">{nav}</div>
            <div className="w-[348px] shrink-0 border-r border-rule">{list}</div>
          </>
        ))}

      <div className="flex-1 min-w-0">
        <TabletPage
          shell={shell}
          drawerMode={drawerMode}
          focus={focus}
          showSync={shelfHidden}
          desk={desk}
          onOpenDrawer={() => setDrawerOpen(true)}
          onToggleFocus={() => setFocus((f) => !f)}
          onOpenFolder={(path) => showInIndex(() => openFolder(path))}
          onOpenFile={openFile}
          onNoteMenu={() => openPath && setMenuFor({ path: openPath, isDirectory: false })}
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
        title={menuFor ? titleOf(menuFor.path) : ""}
        subtitle={menuFor ? folderOf(menuFor.path) || "All notes" : undefined}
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
                sheets.rename(menuFor);
                setMenuFor(null);
              }}
            />
            <SheetAction
              icon={Trash2}
              label="Delete"
              tone="danger"
              onClick={() => {
                sheets.remove(menuFor);
                setMenuFor(null);
              }}
            />
          </div>
        )}
      </Sheet>

      {sheets.sheets}
    </div>
  );
};
