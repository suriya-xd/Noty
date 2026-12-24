import { useRef, useState } from "react";
import type { FC, ReactNode } from "react";
import {
  ChevronRight,
  ImagePlus,
  ArrowLeftRight,
  Maximize2,
  Menu,
  Minimize2,
  MoreHorizontal,
  Redo2,
  RefreshCw,
  Search,
  Undo2,
} from "lucide-react";
import type { EditorHandle } from "../../editor/Editor";
import { FORMAT_BUTTONS } from "../../editor/FormatToolbar";
import { NotePage, keepFocus } from "../../editor/NotePage";
import { isCanvas } from "../../notes/paths";
import type { OpenFileOptions } from "../../notes/useNotes";
import { TONE } from "../../sync/syncLook";
import { runSyncAction } from "../shellProps";
import type { ShellProps } from "../shellProps";
import { crumbs } from "./tabletModel";
import { TIconButton } from "./tabletUi";

interface TabletPageProps {
  shell: ShellProps;
  /** Below the wide width: navigation lives in a drawer, opened from here. */
  drawerMode: boolean;
  focus: boolean;
  /** The sync chip in the header, when the navigation (which has its own) is out of sight. */
  showSync: boolean;
  onOpenDrawer: () => void;
  onToggleFocus: () => void;
  onOpenFolder: (path: string) => void;
  onOpenFile: (path: string, options?: OpenFileOptions) => void;
  onNoteMenu: () => void;
  /** The page when no note is open. */
  desk: ReactNode;
}

/** The third region: the open note, with its trail, sync state and tools. */
export const TabletPage: FC<TabletPageProps> = (p) => {
  const editorApi = useRef<EditorHandle | null>(null);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const { notes, sync, noteBanner, previewImage } = p.shell;
  const path = notes.openPath;
  const canvas = !!path && isCanvas(path);
  const tone = TONE[sync.summary.tone];
  const trail = path ? crumbs(path) : [];

  return (
    <section aria-label="Note" className="h-full min-w-0 flex flex-col bg-page">
      <header className="shrink-0 h-16 px-3 flex items-center gap-2 border-b border-rule">
        {p.drawerMode ? (
          <TIconButton icon={Menu} label="Show notes" onClick={p.onOpenDrawer} />
        ) : (
          <TIconButton
            icon={p.focus ? Minimize2 : Maximize2}
            label={p.focus ? "Leave focus" : "Focus on the page"}
            active={p.focus}
            onClick={p.onToggleFocus}
          />
        )}

        <nav aria-label="Where this note is" className="flex-1 min-w-0 flex items-center gap-1 text-[14px] overflow-hidden">
          {trail.map((c, i) => {
            const last = i === trail.length - 1;
            return (
              <span key={c.path} className={`flex items-center gap-1 min-w-0 ${last ? "" : "shrink-[2]"}`}>
                {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-faint shrink-0" />}
                {last ? (
                  <span className="truncate font-semibold text-ink-hi">{c.name}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => p.onOpenFolder(c.path)}
                    className="t-press truncate h-11 px-1.5 rounded-lg text-soft hover:text-ink active:bg-rule"
                  >
                    {c.name}
                  </button>
                )}
              </span>
            );
          })}
        </nav>

        {p.showSync && (
          <button
            type="button"
            onClick={() => runSyncAction(p.shell)}
            className={`t-press h-9 px-3 rounded-full border flex items-center gap-2 text-[13px] font-medium shrink-0 ${tone.chip}`}
          >
            {sync.working ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <span className={`w-2 h-2 rounded-full ${tone.dot}`} />
            )}
            <span className="max-w-44 truncate">{sync.working ? "Syncing…" : sync.summary.chip}</span>
          </button>
        )}
        {path && <TIconButton icon={MoreHorizontal} label="Note options" onClick={p.onNoteMenu} />}
      </header>

      {path && !canvas && (
        <div role="toolbar" aria-label="Formatting" className="shrink-0 h-14 px-2 flex items-center border-b border-rule bg-leaf/60 overflow-x-auto no-scrollbar">
          <div className="w-max mx-auto flex items-center gap-0.5">
            <button type="button" aria-label="Undo" title="Undo" disabled={!history.canUndo} {...keepFocus} onClick={() => editorApi.current?.undo()} className="t-press w-11 h-11 rounded-xl flex items-center justify-center text-ink-2 hover:bg-rule/60 active:bg-rule-2 disabled:text-faint">
              <Undo2 className="w-5 h-5" />
            </button>
            <button type="button" aria-label="Redo" title="Redo" disabled={!history.canRedo} {...keepFocus} onClick={() => editorApi.current?.redo()} className="t-press w-11 h-11 rounded-xl flex items-center justify-center text-ink-2 hover:bg-rule/60 active:bg-rule-2 disabled:text-faint">
              <Redo2 className="w-5 h-5" />
            </button>
            <span aria-hidden className="w-px h-6 mx-1.5 bg-rule-2" />
            {FORMAT_BUTTONS.map((b, i) =>
              b === "divider" ? (
                <span key={`d${i}`} aria-hidden className="w-px h-6 mx-1.5 bg-rule-2" />
              ) : (
                <button
                  key={b.kind}
                  type="button"
                  aria-label={b.label}
                  title={b.label}
                  {...keepFocus}
                  onClick={() => editorApi.current?.format(b.kind)}
                  className="t-press min-w-11 h-11 px-1 rounded-xl flex items-center justify-center text-ink-2 hover:bg-rule/60 active:bg-rule-2 active:text-ink-hi"
                >
                  {b.icon ? <b.icon className="w-5 h-5" /> : <span className="font-mono text-[13px] font-semibold whitespace-nowrap">{b.text}</span>}
                </button>
              )
            )}
            <span aria-hidden className="w-px h-6 mx-1.5 bg-rule-2" />
            <button type="button" aria-label="Find in note" title="Find in note" {...keepFocus} onClick={() => editorApi.current?.openFind()} className="t-press w-11 h-11 rounded-xl flex items-center justify-center text-ink-2 hover:bg-rule/60 active:bg-rule-2">
              <Search className="w-5 h-5" />
            </button>
            <button type="button" aria-label="Insert image" title="Insert image" {...keepFocus} onClick={() => editorApi.current?.openInsertImage()} className="t-press w-11 h-11 rounded-xl flex items-center justify-center text-ink-2 hover:bg-rule/60 active:bg-rule-2">
              <ImagePlus className="w-5 h-5" />
            </button>
            <button type="button" aria-label="Links to this note" title="Links to this note" {...keepFocus} onClick={() => editorApi.current?.toggleLinks()} className="t-press w-11 h-11 rounded-xl flex items-center justify-center text-ink-2 hover:bg-rule/60 active:bg-rule-2">
              <ArrowLeftRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {noteBanner}

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {path ? (
          <NotePage
            touch
            notes={notes}
            apiRef={editorApi}
            onHistoryChange={setHistory}
            onOpenFile={p.onOpenFile}
            onPreviewImage={previewImage}
          />
        ) : (
          p.desk
        )}
      </div>
    </section>
  );
};
