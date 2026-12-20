import type { FC, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { FileText, LayoutGrid, MoreHorizontal, RefreshCw } from "lucide-react";
import { plural } from "../../lib/plural";
import { countNotes } from "../../notes/noteTree";
import type { TreeNode } from "../../notes/noteTree";
import { isCanvas } from "../../notes/paths";
import { FILE_MARKS } from "../../sync/fileMark";
import type { FileMark } from "../../sync/fileMark";
import { TONE } from "../../sync/syncLook";
import type { Sync } from "../../sync/useSync";
import { clothStyle, spineColour } from "../../ui/spines";

export const IconButton: FC<{
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  className?: string;
}> = ({ icon: Icon, label, onClick, className = "" }) => (
  <button
    type="button"
    aria-label={label}
    onClick={onClick}
    className={`w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-soft active:bg-rule active:text-ink-hi transition-colors ${className}`}
  >
    <Icon className="w-5 h-5" />
  </button>
);

export const SectionLabel: FC<{ children: ReactNode }> = ({ children }) => (
  <h3 className="px-1 pb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{children}</h3>
);

/** A small cloth swatch standing for a folder in lists. */
export const Spine: FC<{ name: string; className?: string }> = ({ name, className = "" }) => (
  <span aria-hidden className={`w-2.5 h-6 rounded-[3px] shrink-0 ${className}`} style={{ backgroundColor: spineColour(name) }} />
);

/** A folder, drawn as a notebook standing on a shelf: a coloured cloth spine and a paper label. */
export const Notebook: FC<{
  name: string;
  meta: string;
  onOpen: () => void;
  onMenu?: () => void;
  /** Props that make it a place to drop things into (and something to pick up). */
  dropProps?: Record<string, unknown>;
  highlight?: boolean;
  dimmed?: boolean;
}> = ({ name, meta, onOpen, onMenu, dropProps, highlight, dimmed }) => (
  <div className={`relative min-w-0 select-none [-webkit-touch-callout:none] ${dimmed ? "opacity-40" : ""}`} {...dropProps}>
    <button
      type="button"
      onClick={onOpen}
      className={`m-press w-full h-[108px] rounded-[14px] overflow-hidden bg-leaf border text-left flex ${
        highlight ? "border-sky-400 ring-2 ring-sky-400/40" : "border-rule"
      }`}
    >
      <span
        aria-hidden
        className="w-3 shrink-0 h-full"
        style={clothStyle(name)}
      />
      <span className="flex-1 min-w-0 pl-3 pr-9 py-3 flex flex-col justify-between">
        <span className="font-headline text-[16px] leading-snug font-semibold text-ink-hi line-clamp-2 break-words">{name}</span>
        <span className="text-[12px] text-soft truncate">{meta}</span>
      </span>
    </button>
    {onMenu && (
      <IconButton icon={MoreHorizontal} label={`Actions for folder ${name}`} onClick={onMenu} className="absolute top-0.5 right-0.5" />
    )}
  </div>
);

/** A note's sync state, as a dot at the end of its row. */
export const StatusDot: FC<{ mark?: FileMark }> = ({ mark }) =>
  mark ? <span role="img" aria-label={FILE_MARKS[mark].label} className={`w-2 h-2 rounded-full shrink-0 ${FILE_MARKS[mark].dot}`} /> : null;

export const NoteGlyph: FC<{ path: string; accent?: boolean }> = ({ path, accent }) =>
  isCanvas(path) ? (
    <LayoutGrid className="w-5 h-5 text-purple-400 shrink-0" />
  ) : (
    <FileText className={`w-5 h-5 shrink-0 ${accent ? "text-sky-400" : "text-soft"}`} />
  );

/** What's in a folder: "3 notes · 1 folder". */
export function folderMeta(node: TreeNode): string {
  const notes = countNotes(node);
  const folders = node.children.filter((c) => c.isDirectory).length;
  return [notes > 0 && plural(notes, "note"), folders > 0 && plural(folders, "folder")].filter(Boolean).join(" · ") || "Empty";
}

/** The sync state in the header; opens Sync & settings. */
export const SyncChip: FC<{ sync: Sync; onClick: () => void }> = ({ sync, onClick }) => {
  const tone = TONE[sync.summary.tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Sync status: ${sync.summary.headline}. Open sync and settings`}
      className={`h-9 px-3 rounded-full border flex items-center gap-2 text-[13px] font-medium shrink-0 ${tone.chip}`}
    >
      {sync.working ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span className={`w-2 h-2 rounded-full ${tone.dot}`} />}
      <span>{sync.summary.chip}</span>
    </button>
  );
};
