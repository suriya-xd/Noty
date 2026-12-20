import { useMemo } from "react";
import type { FC } from "react";
import { ChevronRight } from "lucide-react";
import { plural } from "../../lib/plural";
import { folderOf, nameOf, titleOf } from "../../notes/paths";
import type { Phone } from "./phone";
import { NoteGlyph, SectionLabel, Spine, StatusDot } from "./pieces";

/** Notes and folders by name, over the shelf while something is typed in the search box. */
export const SearchPage: FC<{ phone: Phone }> = ({ phone: { shell, nav, marks } }) => {
  const { listed } = shell.notes;
  const { query } = nav;
  const { folders, notes } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const inName = (path: string) => nameOf(path).toLowerCase().includes(q);
    return {
      folders: listed
        .filter((f) => f.is_directory && inName(f.path))
        .map((f) => f.path)
        .sort((a, b) => a.localeCompare(b))
        .slice(0, 6),
      notes: listed
        .filter((f) => !f.is_directory && f.path.toLowerCase().includes(q))
        .sort((a, b) => Number(inName(b.path)) - Number(inName(a.path)) || a.path.localeCompare(b.path)),
    };
  }, [listed, query]);
  const matchCount = folders.length + notes.length;

  return (
    <div className="absolute inset-0 z-[40] bg-page flex flex-col">
      <header className="pt-safe shrink-0">
        <div className="h-12 landscape:h-3" />
        <div className="px-4 pb-3 landscape:pb-2">
          <h1 className="font-headline text-[28px] landscape:text-[22px] leading-tight font-semibold text-ink-hi">Search</h1>
          <p className="text-[13px] text-soft mt-0.5">
            {matchCount === 0 ? "Names and folder paths" : plural(matchCount, "match", "matches")}
          </p>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        {matchCount === 0 ? (
          <div className="pt-12 text-center">
            <p className="text-[16px] text-ink-hi font-medium">Nothing called “{query.trim()}”</p>
            <p className="text-[14px] text-soft mt-1.5">Search looks at note names and folder paths.</p>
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
                  {notes.map((f) => {
                    const parent = folderOf(f.path);
                    return (
                      <li key={f.path}>
                        <button
                          type="button"
                          onClick={() => nav.openFile(f.path)}
                          className="w-full min-h-[56px] px-1 flex items-center gap-3 text-left active:bg-leaf rounded-lg"
                        >
                          <NoteGlyph path={f.path} />
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-[16px] text-ink">{titleOf(f.path)}</span>
                            {parent && <span className="block truncate text-[12px] text-muted">{parent}</span>}
                          </span>
                          <StatusDot mark={marks.get(f.path)} />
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
