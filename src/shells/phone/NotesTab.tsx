import { useEffect, useRef, useState } from "react";
import type { FC, ReactNode } from "react";
import { ArrowUpDown, BookOpen, ChevronLeft, ChevronRight, FileText, Link2, MoreHorizontal, Search, X } from "lucide-react";
import { keepFocus } from "../../editor/NotePage";
import { plural } from "../../lib/plural";
import { childrenOnBranch } from "../../notes/noteHierarchy";
import type { TreeNode } from "../../notes/noteTree";
import { folderOf, isCanvas, nameOf, titleOf } from "../../notes/paths";
import { PageStack, canScrollToward } from "../../ui/touch/gestures";
import { SORT_LABEL } from "../../notes/customOrder";
import type { Phone } from "./phone";
import { IconButton, Notebook, NoteGlyph, SectionLabel, Spine, StatusDot, SyncChip, folderMeta } from "./pieces";
import { SearchPage } from "./SearchPage";
import { levelKey } from "./usePhoneNavigation";
import type { Level } from "./usePhoneNavigation";
import { useTreeDrag } from "./useTreeDrag";

interface NotesTabProps {
  phone: Phone;
  /** The search box has the keyboard, which needs the room the dock takes. */
  onSearchFocus: (focused: boolean) => void;
  /** Something is being dragged: no swipe may start. */
  onDragging: (dragging: boolean) => void;
}

/**
 * The second tab, the notes shelf: a page for each folder, where rows can be picked up and
 * rearranged, and a page for the notes a note links to.
 */
export const NotesTab: FC<NotesTabProps> = ({ phone, onSearchFocus, onDragging }) => {
  const { shell, nav, arranged, hierarchy, marks, sheets, openSettings, openItemMenu, openSortMenu } = phone;
  const { levels, query, setQuery } = nav;

  const searchRef = useRef<HTMLInputElement>(null);
  /** The search box has the keyboard. */
  const [searching, setSearching] = useState(false);
  const focusSearch = (focused: boolean) => {
    setSearching(focused);
    onSearchFocus(focused);
  };

  /** The scrolling list of the page on top of the shelf (a drag scrolls it near its edges). */
  const notesScrollRef = useRef<HTMLDivElement | null>(null);
  const { drag, bindRow } = useTreeDrag({
    scrollRef: notesScrollRef,
    // Holding a dragged item over another folder (or a crumb) for a moment opens that page.
    isCollapsed: (path) => path !== nav.shelfFolder,
    onOpenFolder: nav.goToFolder,
    onDrop: (item, target) => void arranged.drop(item.path, target.path, target.position),
  });
  const dragging = drag !== null;
  useEffect(() => onDragging(dragging), [dragging, onDragging]);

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

  /**
   * A note on a shelf page: a ruled line with its title. A note that links to others says how many,
   * and that opens a page of them.
   * @param chain notes above this one on a page of links (such a row isn't a place in a folder,
   *   so nothing can be dropped next to it or picked up from it); null in a folder.
   */
  const noteRow = (path: string, chain: string[] | null, context?: string) => {
    const linked = childrenOnBranch(hierarchy, path, new Set(chain ?? []));
    const inFolder = chain === null;
    return (
      <li key={path}>
        <div
          className={`relative flex items-center select-none [-webkit-touch-callout:none] ${drag?.path === path ? "opacity-40" : ""}`}
          data-drop-path={inFolder ? path : undefined}
          {...(inFolder ? bindRow({ path: path, name: titleOf(path), isDir: false }) : {})}
        >
          {inFolder && dropLine(path)}
          <button
            type="button"
            onClick={() => nav.openFile(path)}
            className="flex-1 min-w-0 min-h-[58px] px-1 flex items-center gap-3 text-left active:bg-leaf rounded-lg transition-colors"
          >
            <NoteGlyph path={path} />
            <span className="flex-1 min-w-0">
              <span className="block truncate text-[16px] text-ink">{titleOf(path)}</span>
              {context && <span className="block truncate text-[12px] text-muted">{context}</span>}
            </span>
            <StatusDot mark={marks.get(path)} />
          </button>
          {linked.length > 0 && (
            <button
              type="button"
              onClick={() => nav.pushLevel({ kind: "links", path: path, chain: chain ?? [] })}
              aria-label={`${plural(linked.length, "linked note")} under ${titleOf(path)}`}
              className="h-11 pl-2.5 pr-1.5 rounded-full flex items-center text-[13px] font-medium text-sky-400 active:bg-leaf shrink-0"
            >
              <Link2 className="w-3.5 h-3.5 mr-1" />
              {linked.length}
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
          <IconButton icon={MoreHorizontal} label={`Actions for ${titleOf(path)}`} onClick={() => openItemMenu({ path, isDirectory: false, canReorder: inFolder })} />
        </div>
      </li>
    );
  };

  const notebook = (node: TreeNode) => (
    <li key={node.path} className="min-w-0">
      <Notebook
        name={node.name}
        meta={folderMeta(node)}
        onOpen={() => nav.pushLevel({ kind: "folder", path: node.path })}
        onMenu={() => openItemMenu({ path: node.path, isDirectory: true, canReorder: true })}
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

  const levelTitle = (l: Level) => (l.kind === "folder" ? (l.path ? nameOf(l.path) : "Notes") : titleOf(l.path));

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
              onClick={() => nav.popTo(i)}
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
      const children = arranged.childrenAt(level.path);
      const subfolders = children.filter((c) => c.isDirectory);
      const notes = children.filter((c) => !c.isDirectory && !hierarchy.nested.has(c.path));
      meta =
        [notes.length > 0 || subfolders.length === 0 ? plural(notes.length, "note") : "", subfolders.length > 0 ? plural(subfolders.length, "folder") : ""]
          .filter(Boolean)
          .join(" · ");
      titleAction = (
        <button
          type="button"
          onClick={() => openSortMenu()}
          className="h-11 -mr-2 px-2.5 rounded-lg flex items-center gap-1.5 text-[13px] font-medium text-soft active:bg-leaf shrink-0"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          <span>{SORT_LABEL[arranged.sortMode]}</span>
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
              onClick={() => sheets.create("note", level.path)}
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
                <ul className="grid grid-cols-2 landscape:grid-cols-3 gap-2.5">{subfolders.map((f) => notebook(f))}</ul>
              </section>
            )}
            {notes.length > 0 && (
              <section className={subfolders.length > 0 ? "pt-6" : "pt-1"}>
                <SectionLabel>{notes.some((n) => isCanvas(n.name)) ? "Notes & canvases" : "Notes"}</SectionLabel>
                <ul className="m-ruled border-y border-rule">{notes.map((n) => noteRow(n.path, null))}</ul>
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
      const home = folderOf(level.path);
      meta = `${plural(linked.length, "note")} linked from it`;
      body = (
        <>
          <button
            type="button"
            onClick={() => nav.openFile(level.path)}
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
                const elsewhere = folderOf(p) !== home ? folderOf(p) || "Top level" : undefined;
                return noteRow(p, chain, elsewhere);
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
            {index === 0 && <SyncChip sync={shell.sync} onClick={openSettings} />}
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

  return (
    <>
      <div className="flex-1 min-h-0 relative">
        <PageStack
          pages={levels.map((l, i) => ({ key: levelKey(l), node: shelfPage(l, i) }))}
          className="absolute inset-0"
          onSwipedBack={() => nav.popTo(levels.length - 2)}
          accept={(e, el) => !canScrollToward(e.target, el, 1)}
          blocked={() => !!drag}
        />
        {query.trim() && <SearchPage phone={phone} />}
      </div>

      {/* Search sits at the bottom, where the thumb already is. While typing the dock is away, so it
          keeps its own distance from the keyboard. */}
      <div
        role="search"
        className={`shrink-0 px-3 pt-2 bg-page flex items-center landscape:pb-2 ${
          searching ? "pb-[max(8px,env(safe-area-inset-bottom))] border-t border-rule" : ""
        }`}
      >
        <div className="flex-1 min-w-0 h-12 rounded-full bg-leaf-2 border border-rule-2 focus-within:border-sky-500 flex items-center gap-2.5 pl-4 transition-colors">
          <Search className={`w-5 h-5 shrink-0 ${searching ? "text-sky-400" : "text-soft"}`} />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => focusSearch(true)}
            onBlur={() => focusSearch(false)}
            placeholder="Search notes"
            aria-label="Search notes"
            enterKeyHint="search"
            className="flex-1 min-w-0 h-full bg-transparent text-ink-hi placeholder:text-soft outline-none select-text [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              {...keepFocus}
              onClick={() => setQuery("")}
              className="w-11 h-11 shrink-0 flex items-center justify-center"
            >
              <span className="w-5 h-5 rounded-full bg-muted text-page flex items-center justify-center">
                <X className="w-3.5 h-3.5" strokeWidth={2.5} />
              </span>
            </button>
          )}
        </div>
        {(searching || query) && (
          <button
            type="button"
            // The box keeps the focus until the tap is done: losing it brings the dock back, which
            // would move this button from under the finger.
            {...keepFocus}
            onClick={() => {
              setQuery("");
              searchRef.current?.blur();
            }}
            className="h-12 pl-3.5 pr-1.5 shrink-0 text-[15px] font-medium text-sky-400 active:text-sky-300"
          >
            Cancel
          </button>
        )}
      </div>

      {/* What's being dragged, under the finger. */}
      {drag && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[70] -translate-x-1/2 -translate-y-[130%] max-w-[70vw] h-11 px-3.5 rounded-xl bg-leaf-2 border border-sky-500/50 shadow-2xl shadow-black/60 flex items-center gap-2.5"
          style={{ left: drag.x, top: drag.y }}
        >
          {drag.isDir ? <Spine name={drag.name} className="h-5" /> : <NoteGlyph path={drag.path} />}
          <span className="truncate text-[15px] text-ink-hi">{drag.name}</span>
        </div>
      )}
    </>
  );
};
