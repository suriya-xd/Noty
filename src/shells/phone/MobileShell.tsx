import { useEffect, useMemo, useRef, useState } from "react";
import type { FC } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, FilePlus, FolderInput, FolderPlus, LayoutGrid, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { useLatest } from "../../lib/useLatest";
import { SORT_LABEL, SORT_MODES } from "../../notes/customOrder";
import { folderOf, titleOf } from "../../notes/paths";
import { isPinned, togglePin } from "../../notes/quickAccess";
import { useArrangedTree } from "../../notes/useArrangedTree";
import { useNoteHierarchy } from "../../notes/useNoteHierarchy";
import { goBack, useBackLayer } from "../../platform/backNavigation";
import { fileMarks } from "../../sync/fileMark";
import { PushedScreen } from "../../ui/touch/gestures";
import { Sheet, SheetAction } from "../../ui/touch/touchUi";
import type { ShellProps } from "../shellProps";
import { useItemSheets } from "../useItemSheets";
import { Dock, TABS } from "./Dock";
import { HomeTab } from "./HomeTab";
import { NoteScreen } from "./NoteScreen";
import { NotesTab } from "./NotesTab";
import type { MenuItem, Phone } from "./phone";
import { useLandscape } from "./screen";
import { SettingsScreen } from "./SettingsScreen";
import { usePhoneNavigation } from "./usePhoneNavigation";
import type { Tab } from "./usePhoneNavigation";
import { useTabPager } from "./useTabPager";

/**
 * The phone layout: Home, Notes and Inbox side by side over a dock, with the open note and the
 * settings sliding over them.
 */
export const MobileShell: FC<ShellProps> = (shell) => {
  const { notes, folderRequest, inboxRequest } = shell;
  const nav = usePhoneNavigation(notes);
  const arranged = useArrangedTree(notes);
  const hierarchy = useNoteHierarchy(notes.listed);
  const marks = useMemo(() => fileMarks(notes.status), [notes.status]);
  const sheets = useItemSheets(notes);
  const { landscape } = useLandscape();

  const [settingsOpen, setSettingsOpen] = useState(false);
  useBackLayer(settingsOpen, () => setSettingsOpen(false));
  const closeSettings = () => {
    if (!goBack()) setSettingsOpen(false);
  };
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [sortSheetOpen, setSortSheetOpen] = useState(false);
  const [menuItem, setMenuItem] = useState<MenuItem | null>(null);
  const closeItemSheet = () => setMenuItem(null);
  const siblings = menuItem?.canReorder ? arranged.childrenAt(folderOf(menuItem.path)) : [];
  const sheetIndex = siblings.findIndex((s) => s.path === menuItem?.path);

  const phone: Phone = {
    shell,
    nav,
    arranged,
    hierarchy,
    marks,
    sheets,
    openSettings: () => setSettingsOpen(true),
    openItemMenu: setMenuItem,
    openSortMenu: () => setSortSheetOpen(true),
  };

  const showFolder = useLatest(nav.openFolder);
  useEffect(() => {
    if (folderRequest) showFolder.current(folderRequest.path);
  }, [folderRequest, showFolder]);
  const showTab = useLatest(nav.setTab);
  useEffect(() => {
    if (inboxRequest) showTab.current("inbox");
  }, [inboxRequest, showTab]);

  /** The page underneath: moves aside when a note or the settings slide over it. */
  const pageRef = useRef<HTMLDivElement>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const tabIndex = TABS.findIndex((t) => t.id === nav.tab);
  const pager = useTabPager({
    count: TABS.length,
    index: tabIndex,
    onChange: (index) => nav.setTab(TABS[index].id),
    enabled: !dragging && !searchFocused && !nav.query.trim(),
    // On a folder page of Notes a rightwards swipe goes back a page (PageStack), not to Home.
    allowBack: nav.tab !== "notes" || nav.levels.length === 1,
    layoutKey: `${landscape}:${searchFocused}`,
  });
  const chooseTab = (tab: Tab) => {
    // Notes again from Notes goes back to the top of the shelf.
    if (tab === "notes" && nav.tab === "notes") nav.popTo(0);
    else nav.setTab(tab);
  };
  // While typing a search the keyboard needs the room.
  const dock = !searchFocused && (
    <Dock
      tab={nav.tab}
      onChoose={chooseTab}
      pager={pager}
      landscape={landscape}
      inboxCount={shell.inboxCount}
      onNew={() => setCreateMenuOpen(true)}
      onRough={shell.newRoughNote}
    />
  );

  /** New things go into the folder the shelf is showing, while it's showing. */
  const createParent = nav.tab === "notes" ? nav.shelfFolder : "";
  const startCreate = (kind: "note" | "folder" | "canvas") => {
    setCreateMenuOpen(false);
    sheets.create(kind, createParent);
  };

  return (
    <div className="m-shell relative flex flex-col h-app w-screen overflow-hidden bg-page text-ink select-none">
      <div ref={pageRef} className={`flex-1 min-h-0 flex ${landscape ? "flex-row" : "flex-col"}`}>
        {landscape && dock}
        <main ref={pager.mainRef} className="flex-1 min-h-0 min-w-0 relative overflow-hidden">
          {[
            <HomeTab phone={phone} />,
            <NotesTab phone={phone} onSearchFocus={setSearchFocused} onDragging={setDragging} />,
            shell.inboxPage,
          ].map((content, i) => (
            <div
              key={TABS[i].id}
              ref={(node) => {
                pager.paneRefs.current[i] = node;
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
        {!landscape && dock}
      </div>

      <PushedScreen open={settingsOpen} onSwipedBack={closeSettings} underRef={pageRef} label="Sync and settings">
        <SettingsScreen phone={phone} onClose={closeSettings} />
      </PushedScreen>
      <NoteScreen phone={phone} underRef={pageRef} />

      <Sheet open={createMenuOpen} onClose={() => setCreateMenuOpen(false)} title="New" subtitle={createParent ? `In ${createParent}` : undefined}>
        <SheetAction icon={FilePlus} label="Note" hint="A Markdown document" onClick={() => startCreate("note")} />
        <SheetAction icon={FolderPlus} label="Folder" hint="Group related notes" onClick={() => startCreate("folder")} />
        <SheetAction icon={LayoutGrid} label="Canvas" hint="A freeform board of cards and notes" onClick={() => startCreate("canvas")} />
      </Sheet>

      <Sheet open={sortSheetOpen} onClose={() => setSortSheetOpen(false)} title="Note order">
        {SORT_MODES.map((mode) => (
          <SheetAction
            key={mode}
            icon={arranged.sortMode === mode ? Check : ArrowUpDown}
            label={SORT_LABEL[mode]}
            hint={mode === "custom" ? "Arrange by holding an item and dragging it" : undefined}
            selected={arranged.sortMode === mode}
            onClick={() => {
              arranged.setSortMode(mode);
              setSortSheetOpen(false);
            }}
          />
        ))}
      </Sheet>

      <Sheet
        open={!!menuItem}
        onClose={closeItemSheet}
        title={menuItem ? titleOf(menuItem.path) : undefined}
        subtitle={menuItem ? folderOf(menuItem.path) || undefined : undefined}
      >
        {menuItem && (
          <>
            <SheetAction
              icon={isPinned(menuItem.path) ? PinOff : Pin}
              label={isPinned(menuItem.path) ? "Unpin from dashboard" : "Pin to dashboard"}
              onClick={() => {
                togglePin(menuItem.path, menuItem.isDirectory);
                closeItemSheet();
              }}
            />
            {menuItem.isDirectory && (
              <>
                <SheetAction
                  icon={FilePlus}
                  label="New note here"
                  onClick={() => {
                    closeItemSheet();
                    sheets.create("note", menuItem.path);
                  }}
                />
                <SheetAction
                  icon={FolderPlus}
                  label="New folder here"
                  onClick={() => {
                    closeItemSheet();
                    sheets.create("folder", menuItem.path);
                  }}
                />
              </>
            )}
            <SheetAction
              icon={Pencil}
              label="Rename"
              onClick={() => {
                closeItemSheet();
                sheets.rename(menuItem);
              }}
            />
            <SheetAction
              icon={FolderInput}
              label="Move to folder"
              onClick={() => {
                closeItemSheet();
                sheets.move(menuItem.path);
              }}
            />
            {siblings.length > 1 && (
              <>
                <SheetAction
                  icon={ArrowUp}
                  label="Move up"
                  disabled={sheetIndex <= 0}
                  onClick={() => {
                    arranged.moveStep(menuItem.path, "up");
                    closeItemSheet();
                  }}
                />
                <SheetAction
                  icon={ArrowDown}
                  label="Move down"
                  disabled={sheetIndex === -1 || sheetIndex >= siblings.length - 1}
                  onClick={() => {
                    arranged.moveStep(menuItem.path, "down");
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
                sheets.remove(menuItem);
              }}
            />
          </>
        )}
      </Sheet>

      {sheets.sheets}
    </div>
  );
};
