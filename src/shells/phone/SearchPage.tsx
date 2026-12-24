import type { FC } from "react";
import { ChevronRight } from "lucide-react";
import { plural } from "../../lib/plural";
import { folderOf, nameOf, titleOf } from "../../notes/paths";
import { matchesIn } from "../../notes/search/textSearch";
import { openOptions, useSearch } from "../../notes/search/useSearch";
import { MatchedText } from "../../ui/MatchedText";
import type { Phone } from "./phone";
import { NoteGlyph, SectionLabel, Spine, StatusDot } from "./pieces";

/** Notes by name and text, and folders by name, over the shelf while something is typed in the search box. */
export const SearchPage: FC<{ phone: Phone }> = ({ phone: { shell, nav, marks } }) => {
  const { listed, openPath } = shell.notes;
  const { query } = nav;
  const { folders, notes } = useSearch(query, listed, !!openPath);
  const matchCount = folders.length + notes.length;

  return (
    <div className="absolute inset-0 z-[40] bg-page flex flex-col">
      <header className="pt-safe shrink-0">
        <div className="h-12 landscape:h-3" />
        <div className="px-4 pb-3 landscape:pb-2">
          <h1 className="font-headline text-[28px] landscape:text-[22px] leading-tight font-semibold text-ink-hi">Search</h1>
          <p className="text-[13px] text-soft mt-0.5">
            {matchCount === 0 ? "Names and text" : plural(matchCount, "match", "matches")}
          </p>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        {matchCount === 0 ? (
          <div className="pt-12 text-center">
            <p className="text-[16px] text-ink-hi font-medium">Nothing found for “{query.trim()}”</p>
            <p className="text-[14px] text-soft mt-1.5">Search looks at names and at the text of your notes.</p>
          </div>
        ) : (
          <>
            {folders.length > 0 && (
              <section className="pb-6">
                <SectionLabel>Folders</SectionLabel>
                <ul className="m-ruled border-y border-rule">
                  {folders.map((f) => (
                    <li key={f}>
                      <button
                        type="button"
                        onClick={() => {
                          nav.openFolder(f);
                        }}
                        className="w-full min-h-[56px] px-1 flex items-center gap-3 text-left active:bg-leaf rounded-lg"
                      >
                        <Spine name={nameOf(f)} className="mx-[5px]" />
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-[16px] text-ink">{nameOf(f)}</span>
                          {folderOf(f) && <span className="block truncate text-[12px] text-muted">{folderOf(f)}</span>}
                        </span>
                        <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {notes.length > 0 && (
              <section>
                <SectionLabel>Notes</SectionLabel>
                <ul className="m-ruled border-y border-rule">
                  {notes.map((hit) => {
                    const parent = folderOf(hit.path);
                    const title = titleOf(hit.path);
                    return (
                      <li key={hit.path}>
                        <button
                          type="button"
                          onClick={() => nav.openFile(hit.path, openOptions(hit, query))}
                          className="w-full min-h-[56px] px-1 py-2 flex items-center gap-3 text-left active:bg-leaf rounded-lg"
                        >
                          <NoteGlyph path={hit.path} />
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-[16px] text-ink">
                              <MatchedText text={title} matches={matchesIn(title, query)} />
                            </span>
                            {parent && <span className="block truncate text-[12px] text-muted">{parent}</span>}
                            {hit.passage && (
                              <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-soft">
                                <MatchedText {...hit.passage} />
                              </span>
                            )}
                          </span>
                          <StatusDot mark={marks.get(hit.path)} />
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
};
