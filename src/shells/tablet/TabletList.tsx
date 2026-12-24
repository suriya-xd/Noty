import type { FC, ReactNode } from "react";
import { ChevronLeft, ChevronRight, FilePlus, FolderPlus, MoreHorizontal, Search, X } from "lucide-react";
import { plural } from "../../lib/plural";
import { timeAgo } from "../../lib/timeAgo";
import type { TreeNode } from "../../notes/noteTree";
import type { OpenFileOptions } from "../../notes/useNotes";
import { folderOf, isCanvas, nameOf, titleOf } from "../../notes/paths";
import type { VaultEntry } from "../../platform/types";
import type { FileMark } from "../../sync/fileMark";
import { clothStyle } from "../../ui/spines";
import { TabletSearch } from "./TabletSearch";
import { countInside } from "./tabletModel";
import type { Section } from "./tabletModel";
import { itemLook } from "./tabletUi";

interface TabletListProps {
  section: Section;
  folder: string;
  items: TreeNode[];
  /** Home: the notes edited most recently, newest first (pins live on the shelf). */
  recent: TreeNode[];
  activeFilePath: string | null;
  marks: ReadonlyMap<string, FileMark>;
  inboxPage: ReactNode;
  /** Everything there is, for searching. */
  listed: VaultEntry[];
  /** What is typed in the search box; its results replace the rows. */
  query: string;
  onQuery: (query: string) => void;
  onOpenFolder: (path: string) => void;
  onOpenFile: (path: string, options?: OpenFileOptions) => void;
  onItemMenu: (item: TreeNode) => void;
  onNewNote: () => void;
  onNewFolder: () => void;
}

/** The row's own menu button: always visible, never only on hover. */
const MenuButton: FC<{ name: string; onClick: () => void }> = ({ name, onClick }) => (
  <button
    type="button"
    aria-label={`More for ${name}`}
    onClick={onClick}
    className="t-press absolute right-1.5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-lg flex items-center justify-center text-faint hover:text-ink active:bg-rule-2"
  >
    <MoreHorizontal className="w-5 h-5" />
  </button>
);

/** A long press on a touch screen arrives as a context menu: it opens the row's menu. */
const longPress = (onMenu: () => void) => ({
  onContextMenu: (e: { preventDefault: () => void }) => {
    e.preventDefault();
    onMenu();
  },
});

const NotebookRow: FC<{ item: TreeNode; onOpen: () => void; onMenu: () => void }> = ({
  item,
  onOpen,
  onMenu,
}) => (
  <li className="relative">
    <button
      type="button"
      onClick={onOpen}
      {...longPress(onMenu)}
      className="t-press w-full h-14 pl-4 pr-14 flex items-center gap-3.5 text-left hover:bg-leaf-2/50 active:bg-leaf-2"
    >
      <span aria-hidden className="w-3 h-8 rounded-[3px] shrink-0 shadow-[0_1px_0_rgba(0,0,0,0.4)]" style={clothStyle(item.name)} />
      <span className="flex-1 min-w-0 truncate text-[15px] font-medium text-ink">{item.name}</span>
      <span className="text-xs text-muted tabular-nums">{plural(countInside(item.children).notes, "note")}</span>
      <ChevronRight className="w-4 h-4 text-faint shrink-0" />
    </button>
    <MenuButton name={item.name} onClick={onMenu} />
  </li>
);

const NoteRow: FC<{
  item: TreeNode;
  selected: boolean;
  when: string;
  where?: string;
  mark?: FileMark;
  onOpen: () => void;
  onMenu: () => void;
}> = ({ item, selected, when, where, mark, onOpen, onMenu }) => {
  const canvas = isCanvas(item.path);
  const look = itemLook(item.path);
  const waiting = mark === "modified" || mark === "new" || mark === "waiting";
  return (
    <li className="relative">
      <button
        type="button"
        onClick={onOpen}
        {...longPress(onMenu)}
        aria-current={selected ? "page" : undefined}
        className={`t-press relative w-full min-h-[64px] pl-4 pr-14 py-2.5 flex flex-col justify-center text-left ${
          selected ? "bg-leaf-2" : "hover:bg-leaf-2/50 active:bg-leaf-2"
        }`}
      >
        {selected && <span aria-hidden className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-sky-400" />}
        <span className="flex items-center gap-2 min-w-0">
          {canvas && <look.icon className={`w-4 h-4 shrink-0 ${look.tint}`} />}
          <span className={`font-serif-page truncate text-[16.5px] leading-snug ${selected ? "text-ink-hi font-semibold" : "text-ink"}`}>
            {titleOf(item.path)}
          </span>
        </span>
        <span className="flex items-center gap-1.5 mt-1 text-xs text-muted min-w-0">
          {(mark === "conflict" || waiting) && (
            <span
              title={mark === "conflict" ? "Two versions to choose from" : "Not uploaded yet"}
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${mark === "conflict" ? "bg-orange-500" : "bg-amber-400"}`}
            />
          )}
          <span className="tabular-nums shrink-0">{when}</span>
          {where && (
            <>
              <span aria-hidden className="text-faint">·</span>
              <span className="truncate">{where}</span>
            </>
          )}
        </span>
      </button>
      <MenuButton name={titleOf(item.path)} onClick={onMenu} />
    </li>
  );
};

/** The second pane, the index: what's in the chosen place, ruled like a notebook's contents page. */
export const TabletList: FC<TabletListProps> = ({
  section,
  folder,
  items,
  recent,
  activeFilePath,
  marks,
  inboxPage,
  listed,
  query,
  onQuery,
  onOpenFolder,
  onOpenFile,
  onItemMenu,
  onNewNote,
  onNewFolder,
}) => {
  if (section === "inbox") {
    return <div className="h-full flex flex-col bg-leaf overflow-hidden">{inboxPage}</div>;
  }

  const home = section === "home";
  const rows = home ? recent : items;
  const folders = rows.filter((i) => i.isDirectory);
  const notes = rows.filter((i) => !i.isDirectory);
  const title = home ? "Home" : folder ? nameOf(folder) : "All notes";
  const subtitle = home
    ? "Recently edited"
    : [plural(notes.length, "note"), folders.length ? plural(folders.length, "folder") : ""].filter(Boolean).join(" · ");

  return (
    <div className="h-full flex flex-col bg-leaf">
      <div className="shrink-0 mx-3 mt-3 h-11 pl-3.5 rounded-xl bg-page border border-rule focus-within:border-sky-500/70 flex items-center gap-2.5">
        <Search className="w-[18px] h-[18px] text-muted shrink-0" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Search notes"
          aria-label="Search notes"
          enterKeyHint="search"
          className="flex-1 min-w-0 h-full bg-transparent text-[15px] text-ink-hi placeholder:text-muted outline-none select-text [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => onQuery("")}
            className="w-11 h-11 shrink-0 flex items-center justify-center text-soft"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {query.trim() ? (
        <TabletSearch query={query} listed={listed} activeFilePath={activeFilePath} onOpenFolder={onOpenFolder} onOpenFile={onOpenFile} />
      ) : (
        <>
          <header className="shrink-0 px-5 pt-5 pb-4">
            {!home && folder ? (
              <button
                type="button"
                onClick={() => onOpenFolder(folderOf(folder))}
                className="t-press -ml-2 mb-1 h-8 pl-1 pr-2.5 rounded-lg inline-flex items-center gap-1 text-[13px] text-soft hover:text-ink active:bg-rule"
              >
                <ChevronLeft className="w-4 h-4" />
                {folderOf(folder) ? nameOf(folderOf(folder)) : "All notes"}
              </button>
            ) : null}
            <div className="flex items-center gap-3">
              {!home && folder && <span aria-hidden className="w-3 h-9 rounded-[3px] shrink-0" style={clothStyle(nameOf(folder))} />}
              <h2 className="font-headline text-[28px] leading-tight font-semibold text-ink-hi truncate">{title}</h2>
            </div>
            <p className="text-[13px] text-muted mt-1">{subtitle}</p>
          </header>

          <div className="flex-1 min-h-0 overflow-y-auto border-t border-rule">
            {rows.length ? (
              <ul className="m-ruled">
                {folders.map((i) => (
                  <NotebookRow key={i.path} item={i} onOpen={() => onOpenFolder(i.path)} onMenu={() => onItemMenu(i)} />
                ))}
                {notes.map((i) => (
                  <NoteRow
                    key={i.path}
                    item={i}
                    selected={activeFilePath === i.path}
                    when={timeAgo(i.modified)}
                    where={home ? folderOf(i.path) || undefined : undefined}
                    mark={marks.get(i.path)}
                    onOpen={() => onOpenFile(i.path)}
                    onMenu={() => onItemMenu(i)}
                  />
                ))}
              </ul>
            ) : (
              <div className="px-6 pt-12 text-center">
                <p className="font-serif-page text-[18px] text-ink-2">{home ? "Nothing written yet" : "An empty notebook"}</p>
                <p className="text-[13px] text-muted mt-1.5">
                  {home ? "Notes you write show up here, newest first." : "Add a note or a folder below."}
                </p>
              </div>
            )}
          </div>

          {section === "notes" && (
            <div className="shrink-0 px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] border-t border-rule flex gap-2">
              <button
                type="button"
                onClick={onNewNote}
                className="t-press flex-1 h-11 rounded-xl bg-rule text-ink text-[14px] font-medium flex items-center justify-center gap-2 hover:bg-rule-2 active:bg-rule-2"
              >
                <FilePlus className="w-[18px] h-[18px] text-emerald-400" />
                New note
              </button>
              <button
                type="button"
                onClick={onNewFolder}
                aria-label="New folder"
                title="New folder"
                className="t-press w-11 h-11 rounded-xl bg-rule text-ink flex items-center justify-center hover:bg-rule-2 active:bg-rule-2"
              >
                <FolderPlus className="w-[18px] h-[18px] text-amber-400" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
