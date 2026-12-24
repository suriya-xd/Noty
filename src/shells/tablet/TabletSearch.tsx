import type { FC } from "react";
import { ChevronRight } from "lucide-react";
import { folderOf, nameOf, titleOf } from "../../notes/paths";
import { matchesIn } from "../../notes/search/textSearch";
import { openOptions, useSearch } from "../../notes/search/useSearch";
import type { OpenFileOptions } from "../../notes/useNotes";
import type { VaultEntry } from "../../platform/types";
import { MatchedText } from "../../ui/MatchedText";
import { clothStyle } from "../../ui/spines";
import { itemLook } from "./tabletUi";

interface TabletSearchProps {
  query: string;
  listed: VaultEntry[];
  activeFilePath: string | null;
  onOpenFolder: (path: string) => void;
  onOpenFile: (path: string, options?: OpenFileOptions) => void;
}

const ROW = "t-press w-full px-4 flex gap-3.5 text-left hover:bg-leaf-2/50 active:bg-leaf-2";

/** What the search finds, in place of the index's rows. A note opens at the match. */
export const TabletSearch: FC<TabletSearchProps> = ({ query, listed, activeFilePath, onOpenFolder, onOpenFile }) => {
  const { folders, notes } = useSearch(query, listed);
  if (!folders.length && !notes.length) {
    return (
      <div className="px-6 pt-12 text-center">
        <p className="font-serif-page text-[18px] text-ink-2">Nothing found for “{query.trim()}”</p>
        <p className="text-[13px] text-muted mt-1.5">Search looks at names and at the text of your notes.</p>
      </div>
    );
  }
  return (
    <ul aria-label="Results" className="m-ruled flex-1 min-h-0 overflow-y-auto mt-3 border-t border-rule">
      {folders.map((path) => (
        <li key={path}>
          <button type="button" onClick={() => onOpenFolder(path)} className={`${ROW} h-14 items-center`}>
            <span aria-hidden className="w-3 h-8 rounded-[3px] shrink-0" style={clothStyle(nameOf(path))} />
            <span className="flex-1 min-w-0 truncate text-[15px] font-medium text-ink">{nameOf(path)}</span>
            <ChevronRight className="w-4 h-4 text-faint shrink-0" />
          </button>
        </li>
      ))}
      {notes.map((hit) => {
        const look = itemLook(hit.path);
        const title = titleOf(hit.path);
        const parent = folderOf(hit.path);
        return (
          <li key={hit.path}>
            <button
              type="button"
              onClick={() => onOpenFile(hit.path, openOptions(hit, query))}
              aria-current={activeFilePath === hit.path ? "page" : undefined}
              className={`${ROW} min-h-[64px] py-2.5 items-start ${activeFilePath === hit.path ? "bg-leaf-2" : ""}`}
            >
              <look.icon className={`w-4 h-4 mt-1 shrink-0 ${look.tint}`} />
              <span className="flex-1 min-w-0">
                <span className="block truncate font-serif-page text-[16.5px] leading-snug text-ink">
                  <MatchedText text={title} matches={matchesIn(title, query)} />
                </span>
                {parent && <span className="block truncate text-xs text-muted mt-0.5">{parent}</span>}
                {hit.passage && (
                  <span className="mt-1 line-clamp-2 text-[13px] leading-snug text-soft">
                    <MatchedText {...hit.passage} />
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};
