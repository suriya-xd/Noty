import { useMemo } from "react";
import type { FC } from "react";
import { BookOpen, ChevronDown, ChevronRight, Clock, Pin, Settings2 } from "lucide-react";
import { plural } from "../../lib/plural";
import { useLinkIndex } from "../../notes/links/useLinkIndex";
import { folderOf, isCanvas, nameOf, titleOf } from "../../notes/paths";
import { dashboardItems, useQuickAccess } from "../../notes/quickAccess";
import { workspaceLabel } from "../shellProps";
import type { Phone } from "./phone";
import { IconButton, Notebook, NoteGlyph, SectionLabel, Spine, StatusDot, SyncChip, folderMeta } from "./pieces";

/** The first tab: pinned or recent items, and the top of the notes folder. */
export const HomeTab: FC<{ phone: Phone }> = ({ phone }) => {
  const { shell, nav, arranged, hierarchy, marks, sheets, openSettings } = phone;
  const { listed, kinds, status } = shell.notes;

  const links = useLinkIndex();
  const quickAccess = useQuickAccess();
  const quick = useMemo(() => dashboardItems(quickAccess, kinds, 6), [quickAccess, kinds]);
  const workspaceName = workspaceLabel(status);
  const topFolders = arranged.tree.filter((n) => n.isDirectory);
  const topFiles = arranged.tree.filter((n) => !n.isDirectory && !hierarchy.nested.has(n.path));
  const hasTopCanvas = topFiles.some((n) => isCanvas(n.path));
  const folders = listed.filter((f) => f.is_directory).length;
  const canvases = listed.filter((f) => !f.is_directory && isCanvas(f.path)).length;
  const notes = listed.length - folders - canvases;
  const summaryLine = [plural(notes, "note"), plural(folders, "folder"), canvases > 0 && plural(canvases, "canvas", "canvases")]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <header className="pt-safe shrink-0">
        <div className="h-14 pl-4 pr-2 flex items-center gap-2">
          <button
            type="button"
            onClick={shell.openWorkspaces}
            className="min-w-0 h-11 -ml-2 px-2 rounded-xl flex items-center gap-1.5 active:bg-leaf"
            aria-label={`Workspace ${workspaceName}. Switch workspace`}
          >
            <span className="font-headline text-[23px] font-semibold text-ink-hi truncate">{workspaceName}</span>
            <ChevronDown className="w-4 h-4 text-soft shrink-0 mt-1" />
          </button>
          <span className="flex-1" />
          <SyncChip sync={shell.sync} onClick={openSettings} />
          <IconButton icon={Settings2} label="Sync and settings" onClick={openSettings} />
        </div>
        <p className="px-4 -mt-1 pb-3 landscape:pb-2 text-[13px] text-soft">{summaryLine}</p>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 landscape:px-5 pb-8 space-y-7">
        {arranged.tree.length === 0 ? (
          <div className="pt-16 flex flex-col items-center text-center">
            <BookOpen className="w-8 h-8 text-soft" />
            <p className="font-headline text-[20px] font-semibold text-ink-hi mt-4">A blank notebook</p>
            <p className="text-[15px] text-soft mt-1.5 max-w-[270px]">
              Notes are plain Markdown files stored on this device. Start one here, or jot a rough note with the pen below.
            </p>
            <button
              type="button"
              onClick={() => sheets.create("note", "")}
              className="m-press mt-6 h-12 px-6 rounded-xl bg-sky-500 text-on-accent text-[15px] font-semibold"
            >
              Write your first note
            </button>
          </div>
        ) : (
          <>
            {quick.items.length > 0 && (
              <section aria-label={quick.kind === "pinned" ? "Pinned" : "Recently opened"}>
                <SectionLabel>{quick.kind === "pinned" ? "Pinned" : "Recently opened"}</SectionLabel>
                <ul className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
                  {quick.items.map((item) => {
                    const name = nameOf(item.path);
                    const parent = folderOf(item.path);
                    const canvas = !item.isFolder && isCanvas(name);
                    return (
                      <li key={item.path}>
                        <button
                          type="button"
                          onClick={() => (item.isFolder ? nav.openFolder(item.path) : nav.openFile(item.path))}
                          className="w-full min-h-[60px] px-4 py-2 flex items-center gap-3 text-left active:bg-leaf-2"
                        >
                          {item.isFolder ? <Spine name={name} className="mx-[5px]" /> : <NoteGlyph path={name} accent />}
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-[16px] text-ink-hi">{titleOf(name)}</span>
                            <span className="block truncate text-[13px] text-soft">
                              {item.isFolder ? "Folder" : canvas ? "Canvas" : "Note"}
                              {parent ? ` · ${parent}` : ""}
                            </span>
                          </span>
                          {quick.kind === "pinned" ? (
                            <Pin aria-label="Pinned" className="w-4 h-4 text-sky-400 fill-current shrink-0" />
                          ) : (
                            <Clock aria-hidden className="w-4 h-4 text-muted shrink-0" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {quick.kind === "recent" && (
                  <p className="mt-2 px-1 text-[13px] text-muted">Pin a note or folder from its ⋯ menu to keep it here.</p>
                )}
              </section>
            )}

            {topFolders.length > 0 && (
              <section>
                <SectionLabel>Folders</SectionLabel>
                <ul className="grid grid-cols-2 landscape:grid-cols-3 gap-2.5">
                  {topFolders.map((folder) => (
                    <li key={folder.path} className="min-w-0">
                      <Notebook name={folder.name} meta={folderMeta(folder)} onOpen={() => nav.openFolder(folder.path)} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {topFiles.length > 0 && (
              <section>
                <SectionLabel>{hasTopCanvas ? "Loose notes & canvases" : "Loose notes"}</SectionLabel>
                <ul className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
                  {topFiles.map((note) => {
                    const canvas = isCanvas(note.name);
                    const incoming = links.linksTo(note.path).length;
                    const outgoing = links.linksFrom(note.path).length;
                    return (
                      <li key={note.path}>
                        <button
                          type="button"
                          onClick={() => nav.openFile(note.path)}
                          className="w-full min-h-[64px] px-4 py-2.5 flex items-center gap-3 text-left active:bg-leaf-2"
                        >
                          <NoteGlyph path={note.path} accent />
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-[16px] text-ink-hi">{titleOf(note.name)}</span>
                            <span className="block text-[13px] text-soft">
                              {canvas ? "Canvas" : `${incoming} linking here · ${plural(outgoing, "link")} out`}
                            </span>
                          </span>
                          <StatusDot mark={marks.get(note.path)} />
                          <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <button
              type="button"
              onClick={() => {
                nav.goToFolder("");
                nav.setTab("notes");
              }}
              className="w-full h-12 rounded-xl text-[15px] font-medium text-sky-400 active:bg-leaf"
            >
              Browse all notes
            </button>
          </>
        )}
      </div>
    </>
  );
};
