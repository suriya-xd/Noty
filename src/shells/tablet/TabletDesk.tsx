import type { FC } from "react";
import { ArrowRight, FilePlus, Inbox, PenLine } from "lucide-react";
import { plural } from "../../lib/plural";
import { timeAgo } from "../../lib/timeAgo";
import type { TreeNode } from "../../notes/noteTree";
import { folderOf, titleOf } from "../../notes/paths";
import { clothStyle } from "../../ui/spines";

/** A folder at the top, with how many notes are anywhere inside it. */
export type Notebook = TreeNode & { notes: number };

interface TabletDeskProps {
  workspace: string;
  totalNotes: number;
  inboxCount: number;
  /** The note edited last, to pick up again. */
  latest: TreeNode | undefined;
  /** Shown when the shelf is out of sight (portrait, focus): the notebooks to open. */
  notebooks: Notebook[] | null;
  /** Shown when the index is out of sight (portrait, focus): the notes edited last, with their times. */
  recent: TreeNode[] | null;
  /** The shelf, with its own Rough note button, is out of sight: the desk carries the main action. */
  shelfHidden: boolean;
  onOpenFile: (path: string) => void;
  onOpenFolder: (path: string) => void;
  onOpenInbox: () => void;
  onNewNote: () => void;
  onNewRoughNote: () => void;
}

const today = () => new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

/** The page when no note is open: the date, the note to pick up, and (shelf hidden) the notebooks. */
export const TabletDesk: FC<TabletDeskProps> = ({
  workspace,
  totalNotes,
  inboxCount,
  latest,
  notebooks,
  recent,
  shelfHidden,
  onOpenFile,
  onOpenFolder,
  onOpenInbox,
  onNewNote,
  onNewRoughNote,
}) => {
  const primary = "bg-sky-400 text-on-accent font-semibold hover:bg-sky-300 active:bg-sky-500";
  const secondary = "bg-rule text-ink font-medium hover:bg-rule-2 active:bg-rule-2";
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-page flex flex-col">
      {/* With the shelf and index beside it the desk is short: it sits a little above the middle. */}
      <div className={`w-full max-w-[760px] mx-auto px-10 pt-14 pb-16 ${shelfHidden ? "" : "my-auto pb-[12vh]"}`}>
        <h1 className="font-headline text-[40px] leading-[1.1] font-semibold text-ink-hi tracking-[-0.01em]">{today()}</h1>
        <p className="mt-3 text-[15px] text-soft flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            {plural(totalNotes, "note")} in {workspace || "this workspace"}
          </span>
          {inboxCount > 0 && (
            <>
              <span aria-hidden className="text-faint">·</span>
              <button
                type="button"
                onClick={onOpenInbox}
                className="t-press -mx-1.5 px-1.5 h-11 rounded-lg inline-flex items-center gap-1.5 text-sky-300 hover:bg-leaf active:bg-rule"
              >
                <Inbox className="w-4 h-4" />
                {plural(inboxCount, "rough note")} to file
              </button>
            </>
          )}
        </p>

        {latest && (
          <button
            type="button"
            onClick={() => onOpenFile(latest.path)}
            className="t-press group mt-10 w-full text-left rounded-2xl overflow-hidden border border-rule hover:border-rule-2"
          >
            {/* A torn-off corner of the note page itself: night paper, grain and the margin line. */}
            <span className="m-paper relative block bg-page px-8 pl-12 pt-6 pb-7">
              <span aria-hidden className="absolute left-7 top-0 bottom-0 w-px bg-[rgba(196,112,92,0.3)]" />
              <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                Last edited {timeAgo(latest.modified)}
                {folderOf(latest.path) ? ` · ${folderOf(latest.path)}` : ""}
              </span>
              <span className="mt-3 flex items-end justify-between gap-6">
                <span className="font-serif-page text-[30px] leading-tight font-semibold text-ink-hi truncate">
                  {titleOf(latest.path)}
                </span>
                <span className="shrink-0 inline-flex items-center gap-1.5 text-[14px] font-medium text-sky-300">
                  Pick up
                  <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-[3px]" />
                </span>
              </span>
            </span>
          </button>
        )}

        <div className="mt-6 flex flex-wrap gap-2">
          <button type="button" onClick={onNewRoughNote} className={`t-press h-12 px-5 rounded-xl text-[15px] flex items-center gap-2 ${shelfHidden ? primary : secondary}`}>
            <PenLine className="w-[18px] h-[18px]" />
            Rough note
          </button>
          <button type="button" onClick={onNewNote} className={`t-press h-12 px-5 rounded-xl text-[15px] flex items-center gap-2 ${secondary}`}>
            <FilePlus className="w-[18px] h-[18px]" />
            New note
          </button>
        </div>

        {notebooks && notebooks.length > 0 && (
          <section aria-label="Notebooks" className="mt-12">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted mb-3">Notebooks</h2>
            <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
              {notebooks.map((n) => (
                <button
                  key={n.path}
                  type="button"
                  onClick={() => onOpenFolder(n.path)}
                  className="t-press h-[108px] rounded-[14px] overflow-hidden bg-leaf border border-rule text-left flex hover:border-rule-2 active:bg-leaf-2"
                >
                  <span aria-hidden className="w-3 shrink-0 h-full" style={clothStyle(n.name)} />
                  <span className="flex-1 min-w-0 px-4 py-3.5 flex flex-col justify-between">
                    <span className="font-headline text-[18px] font-semibold text-ink-hi truncate">{n.name}</span>
                    <span className="text-[13px] text-muted">{plural(n.notes, "note")}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {recent && recent.length > 0 && (
          <section aria-label="Recently edited" className="mt-12">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted mb-1">Recently edited</h2>
            <ul className="m-ruled border-y border-rule">
              {recent.map((n) => (
                <li key={n.path}>
                  <button
                    type="button"
                    onClick={() => onOpenFile(n.path)}
                    className="t-press w-full min-h-14 py-2.5 flex items-center gap-4 text-left hover:bg-leaf/60 active:bg-leaf"
                  >
                    <span className="flex-1 min-w-0 font-serif-page text-[17px] text-ink truncate">{titleOf(n.path)}</span>
                    <span className="text-[13px] text-muted truncate max-w-[40%]">{folderOf(n.path)}</span>
                    <span className="text-[13px] text-muted tabular-nums w-16 text-right shrink-0">{timeAgo(n.modified)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
};
