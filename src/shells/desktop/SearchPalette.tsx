import { useEffect, useRef, useState } from "react";
import type { FC } from "react";
import { FileText, Folder, LayoutGrid, Search } from "lucide-react";
import { folderOf, isCanvas, nameOf, titleOf } from "../../notes/paths";
import { matchesIn } from "../../notes/search/textSearch";
import { openOptions, useSearch } from "../../notes/search/useSearch";
import type { Notes } from "../../notes/useNotes";
import { MatchedText } from "../../ui/MatchedText";
import { useEscapeKey } from "../../ui/useEscapeKey";
import { revealInSidebar } from "./revealInSidebar";

/** The notes search, over whatever is open. A result opens at the match. */
export const SearchPalette: FC<{ notes: Notes; onClose: () => void }> = ({ notes, onClose }) => {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const { folders, notes: hits } = useSearch(query, notes.listed);
  useEscapeKey(true, onClose);
  const rowsRef = useRef<HTMLDivElement>(null);

  const rows = [
    ...folders.map((path) => ({ path, hit: null })),
    ...hits.map((hit) => ({ path: hit.path, hit })),
  ];
  const at = Math.min(active, rows.length - 1);
  useEffect(() => {
    rowsRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const open = (row: (typeof rows)[number] | undefined, newTab: boolean) => {
    if (!row) return;
    onClose();
    if (row.hit) void notes.openNote(row.path, { ...openOptions(row.hit, query), newTab });
    else revealInSidebar(row.path);
  };

  return (
    <div
      className="app-modal fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-xs p-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal
        aria-label="Search notes"
        className="app-modal-panel w-full max-w-xl bg-leaf border border-rule-2 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[70vh]"
      >
        <div className="flex items-center gap-2.5 px-4 border-b border-rule">
          <Search className="w-4 h-4 text-muted shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") open(rows[at], e.shiftKey);
              else if (e.key === "ArrowDown") setActive(Math.min(at + 1, rows.length - 1));
              else if (e.key === "ArrowUp") setActive(Math.max(at - 1, 0));
              else return;
              e.preventDefault();
              e.stopPropagation();
            }}
            placeholder="Search names and text"
            aria-label="Search notes"
            spellCheck={false}
            className="flex-1 min-w-0 h-12 bg-transparent text-sm text-ink-hi placeholder:text-muted outline-none"
          />
        </div>

        {query.trim() && (
          <div ref={rowsRef} role="listbox" aria-label="Results" className="flex-1 overflow-y-auto p-2">
            {rows.length === 0 && (
              <p className="px-3 py-8 text-center text-[13px] text-soft">Nothing found for “{query.trim()}”</p>
            )}
            {rows.map((row, i) => {
              const title = row.hit ? titleOf(row.path) : nameOf(row.path);
              const parent = folderOf(row.path);
              const Icon = !row.hit ? Folder : isCanvas(row.path) ? LayoutGrid : FileText;
              const tint = !row.hit ? "text-amber-400" : isCanvas(row.path) ? "text-purple-400" : "text-sky-400";
              return (
                <button
                  key={row.path}
                  type="button"
                  role="option"
                  aria-selected={i === at}
                  tabIndex={-1}
                  onMouseMove={() => setActive(i)}
                  onClick={(e) => open(row, e.shiftKey)}
                  className={`w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left cursor-pointer ${i === at ? "bg-rule" : ""}`}
                >
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${tint}`} />
                  <span className="flex-1 min-w-0">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-[13px] font-medium text-ink-hi">
                        <MatchedText text={title} matches={matchesIn(title, query)} />
                      </span>
                      {parent && <span className="ml-auto max-w-[45%] shrink-0 truncate text-[11px] text-muted">{parent}</span>}
                    </span>
                    {row.hit?.passage && (
                      <span className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-soft">
                        <MatchedText {...row.hit.passage} />
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
