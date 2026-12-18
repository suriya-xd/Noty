import type { FC, ReactNode } from "react";
import { ChevronLeft, FilePlus, FolderPlus, MoreHorizontal } from "lucide-react";
import type { RepoStatusPayload } from "../../types/noetic";
import type { ListItem, Section } from "./tabletModel";
import { ago, baseName, displayName, fileMark, itemLook, parentPath } from "./tabletUi";

export interface TabletListProps {
  section: Section;
  folder: string;
  items: ListItem[];
  /** Home: the notes edited most recently, newest first (pins live in the navigation). */
  recent: ListItem[];
  modified: ReadonlyMap<string, number>;
  activeFilePath: string | null;
  status: RepoStatusPayload | null;
  inboxPage: ReactNode;
  onOpenFolder: (path: string) => void;
  onOpenFile: (path: string) => void;
  onItemMenu: (item: ListItem) => void;
  onNewNote: () => void;
  onNewFolder: () => void;
}

const Row: FC<{
  item: ListItem;
  selected: boolean;
  when: string;
  mark: "conflict" | "waiting" | null;
  sub?: string;
  onOpen: () => void;
  onMenu: () => void;
}> = ({ item, selected, when, mark, sub, onOpen, onMenu }) => {
  const look = itemLook(item.path, item.isDirectory);
  return (
    <li className="relative group">
      <button
        type="button"
        onClick={onOpen}
        onContextMenu={(e) => {
          // A long press on a touch screen arrives as a context menu.
          e.preventDefault();
          onMenu();
        }}
        aria-current={selected ? "page" : undefined}
        className={`t-press w-full min-h-14 pl-3 pr-14 py-2 rounded-xl flex items-center gap-3 text-left ${
          selected ? "bg-leaf-2" : "hover:bg-leaf-2/60 active:bg-rule"
        }`}
      >
        <look.icon className={`w-5 h-5 shrink-0 ${look.tint}`} />
        <span className="flex-1 min-w-0">
          <span className={`block truncate text-[15px] ${selected ? "text-ink-hi font-semibold" : "text-ink"}`}>
            {item.isDirectory ? item.name : displayName(item.name)}
          </span>
          {sub && <span className="block truncate text-xs text-muted mt-0.5">{sub}</span>}
        </span>
        {mark && (
          <span
            title={mark === "conflict" ? "Two versions to choose from" : "Not uploaded yet"}
            className={`w-2 h-2 rounded-full shrink-0 ${mark === "conflict" ? "bg-orange-500" : "bg-amber-400"}`}
          />
        )}
        <span className="text-xs text-muted tabular-nums shrink-0">{when}</span>
      </button>
      <button
        type="button"
        aria-label={`More for ${item.name}`}
        onClick={onMenu}
        className="t-press absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl flex items-center justify-center text-muted hover:text-ink active:bg-rule-2"
      >
        <MoreHorizontal className="w-5 h-5" />
      </button>
    </li>
  );
};

/** The second pane: what's in the chosen place, newest edits marked, every row with its own menu. */
export const TabletList: FC<TabletListProps> = ({
  section,
  folder,
  items,
  recent,
  modified,
  activeFilePath,
  status,
  inboxPage,
  onOpenFolder,
  onOpenFile,
  onItemMenu,
  onNewNote,
  onNewFolder,
}) => {
  if (section === "inbox") {
    return <div className="h-full flex flex-col bg-leaf overflow-hidden">{inboxPage}</div>;
  }

  const rows = section === "home" ? recent : items;
  const title = section === "home" ? "Home" : folder ? baseName(folder) : "All notes";
  const open = (i: ListItem) => (i.isDirectory ? onOpenFolder(i.path) : onOpenFile(i.path));

  return (
    <div className="h-full flex flex-col bg-leaf">
      <header className="shrink-0 px-4 pt-5 pb-3">
        {section === "notes" && folder ? (
          <button
            type="button"
            onClick={() => onOpenFolder(parentPath(folder))}
            className="t-press -ml-2 h-9 pl-1 pr-3 rounded-lg flex items-center gap-1 text-[13px] text-soft hover:text-ink active:bg-rule"
          >
            <ChevronLeft className="w-4 h-4" />
            {parentPath(folder) ? baseName(parentPath(folder)) : "All notes"}
          </button>
        ) : null}
        <h2 className="font-headline text-[26px] leading-tight font-semibold text-ink-hi truncate">{title}</h2>
        <p className="text-[13px] text-muted mt-1">
          {section === "home"
            ? "Recently edited"
            : `${items.filter((i) => !i.isDirectory).length} notes · ${items.filter((i) => i.isDirectory).length} folders`}
        </p>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3">
        {rows.length ? (
          <ul className="space-y-0.5">
            {rows.map((i) => (
              <Row
                key={i.path}
                item={i}
                selected={!i.isDirectory && activeFilePath === i.path}
                when={i.isDirectory ? "" : ago(modified.get(i.path) ?? 0)}
                mark={i.isDirectory ? null : fileMark(status, i.path)}
                sub={section === "home" && parentPath(i.path) ? parentPath(i.path) : undefined}
                onOpen={() => open(i)}
                onMenu={() => onItemMenu(i)}
              />
            ))}
          </ul>
        ) : (
          <div className="px-4 pt-10 text-center">
            <p className="text-[15px] text-ink-2">{section === "home" ? "Nothing here yet" : "This folder is empty"}</p>
            <p className="text-[13px] text-muted mt-1">
              {section === "home" ? "Notes you write show up here, newest first." : "Add a note or a folder below."}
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
    </div>
  );
};
