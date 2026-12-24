import { useState } from "react";
import type { FC } from "react";
import { ArrowLeftRight, Check, Edit2, FileText, HardDrive, Image as ImageIcon, LayoutDashboard, Redo2, Search, Undo2, X } from "lucide-react";
import { useLinkIndex } from "../notes/links/useLinkIndex";
import { asPage } from "../notes/paths";
import { MOD_LABEL } from "../platform/shortcuts";
import { MAX_UNDO_STEPS } from "./editorHistory";
import type { HistoryStatus } from "./editorHistory";

/** The note's path; a click turns it into a field for renaming or moving the note. */
const NotePath: FC<{ filePath: string; onRename: (newPath: string) => void }> = ({ filePath, onRename }) => {
  const [typed, setTyped] = useState<string | null>(null);
  const cancel = () => setTyped(null);
  const submit = () => {
    const newPath = typed?.trim() ? asPage(typed.trim()) : filePath;
    setTyped(null);
    if (newPath !== filePath) onRename(newPath);
  };

  if (typed === null) {
    return (
      <button
        type="button"
        onClick={() => setTyped(filePath)}
        title="Click to rename note"
        className="group flex items-center gap-2 font-mono text-zinc-300 hover:text-white px-2 py-1 -my-1 rounded-md hover:bg-rule/80 transition-all cursor-pointer border border-transparent hover:border-rule-2 min-w-0"
      >
        <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0 group-hover:scale-110 transition-transform" />
        <span className="font-semibold text-white group-hover:text-sky-300 transition-colors truncate">
          {filePath}
        </span>
        <Edit2 className="w-3 h-3 text-zinc-500 group-hover:text-sky-400 opacity-60 group-hover:opacity-100 transition-all ml-0.5 shrink-0" />
      </button>
    );
  }
  return (
    <div className="flex items-center gap-2 font-mono">
      <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex items-center gap-1.5"
      >
        <input
          autoFocus
          onFocus={(e) => e.target.setSelectionRange(0, filePath.length - ".md".length)}
          type="text"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              cancel();
            }
          }}
          onBlur={submit}
          className="bg-page border border-sky-500 rounded px-2 py-0.5 text-xs text-white font-mono outline-none shadow-sm focus:ring-1 focus:ring-sky-400 w-44 sm:w-60"
          placeholder="filename.md"
        />
        <button
          type="submit"
          onMouseDown={(e) => e.preventDefault()}
          title="Save (Enter)"
          className="p-1 rounded hover:bg-rule text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={cancel}
          title="Cancel (Esc)"
          className="p-1 rounded hover:bg-rule text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};

interface EditorHeaderProps {
  filePath: string;
  onClose?: () => void;
  onRename: (newPath: string) => void;
  history: HistoryStatus;
  onUndo: () => void;
  onRedo: () => void;
  onInsertImage: () => void;
  onFind: () => void;
  linksShown: boolean;
  onToggleLinks: () => void;
  saveStatus: "synced" | "saving";
  size: { words: number; chars: number };
}

/** The desktop's bar above a note. The phone and tablet draw their own. */
export const EditorHeader: FC<EditorHeaderProps> = ({
  filePath,
  onClose,
  onRename,
  history,
  onUndo,
  onRedo,
  onInsertImage,
  onFind,
  linksShown,
  onToggleLinks,
  saveStatus,
  size,
}) => {
  const links = useLinkIndex();
  const incomingCount = links.linksTo(filePath).length;
  const outgoingCount = links.linksFrom(filePath).length;
  return (
    <div className="h-10 border-b border-rule px-6 flex items-center justify-between bg-leaf/40 text-xs shrink-0 select-none gap-3">
      <div className="flex items-center gap-1.5 min-w-0">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Return to Dashboard"
            className="flex items-center gap-1.5 px-2 py-1 -ml-2 mr-1 rounded-md hover:bg-rule text-zinc-400 hover:text-white transition-colors cursor-pointer text-xs font-medium"
          >
            <LayoutDashboard className="w-3.5 h-3.5 text-zinc-400 hover:text-sky-400" />
            <span className="hidden xl:inline">Dashboard</span>
          </button>
        )}
        <NotePath key={filePath} filePath={filePath} onRename={onRename} />
      </div>

      <div className="flex items-center gap-2 lg:gap-3 text-zinc-400 text-[11px] shrink-0">
        <div className="flex items-center gap-0.5">
          {(
            [
              { label: "Undo", shortcut: "Ctrl/Cmd+Z", icon: Undo2, run: onUndo, enabled: history.canUndo },
              { label: "Redo", shortcut: "Ctrl/Cmd+Shift+Z", icon: Redo2, run: onRedo, enabled: history.canRedo },
            ] as const
          ).map((b) => (
            <button
              key={b.label}
              type="button"
              title={`${b.label} (${b.shortcut}). Up to ${MAX_UNDO_STEPS} steps.`}
              aria-label={b.label}
              disabled={!b.enabled}
              // Keep the cursor in the note while the button is pressed.
              onMouseDown={(e) => e.preventDefault()}
              onClick={b.run}
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-rule transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-zinc-400"
            >
              <b.icon className="w-3.5 h-3.5" />
            </button>
          ))}
          <button
            type="button"
            title={`Find in note (${MOD_LABEL}F)`}
            aria-label="Find in note"
            // Keep the selection: find starts with it.
            onMouseDown={(e) => e.preventDefault()}
            onClick={onFind}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-rule transition-colors cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onInsertImage}
          title="Insert Image (Ctrl+Shift+I)"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-sans border border-rule-2 hover:border-purple-500/50 bg-leaf hover:bg-rule text-zinc-300 hover:text-white transition-all cursor-pointer shadow-xs group"
        >
          <ImageIcon className="w-3.5 h-3.5 text-purple-400 group-hover:scale-110 transition-transform" />
          <span className="font-medium hidden lg:inline">Image</span>
        </button>

        <button
          type="button"
          onClick={onToggleLinks}
          title={`Toggle Links panel (${incomingCount} incoming backlinks, ${outgoingCount} outgoing links)`}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-sans border transition-all cursor-pointer ${
            linksShown
              ? "bg-sky-500/15 border-sky-500/40 text-sky-300 shadow-sm"
              : "hover:bg-rule border-rule-2 text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400" />
          <span className="font-medium hidden lg:inline">Links</span>
          <span className="flex items-center gap-1 font-mono text-[10px]">
            <span className="px-1.5 py-0.5 bg-rule text-sky-400 rounded-full whitespace-nowrap" title={`${incomingCount} incoming backlinks`}>
              {incomingCount} in
            </span>
            <span className="text-zinc-600 font-sans">·</span>
            <span className="px-1.5 py-0.5 bg-rule text-indigo-400 rounded-full whitespace-nowrap" title={`${outgoingCount} outgoing links`}>
              {outgoingCount} out
            </span>
          </span>
        </button>

        <div className="h-3 w-[1px] bg-rule-2 hidden md:block" />

        <div
          title={saveStatus === "saving" ? "Saving to this device…" : "Saved on this device. Use Sync now to back it up."}
          className={`flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono border transition-all ${
            saveStatus === "saving"
              ? "bg-amber-500/10 border-amber-500/30 text-amber-400"
              : "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
          }`}
        >
          <HardDrive className="w-3 h-3" />
          <span className="hidden lg:inline whitespace-nowrap">{saveStatus === "saving" ? "Saving…" : "Saved locally"}</span>
        </div>

        <div className="h-3 w-[1px] bg-rule-2 hidden xl:block" />

        <div className="hidden xl:flex items-center gap-1.5 font-mono text-zinc-400 text-[11px] whitespace-nowrap">
          <span>{size.words} words</span>
          <span>•</span>
          <span>{size.chars} chars</span>
          <span className="hidden 2xl:inline">•</span>
          <span className="hidden 2xl:inline">{Math.max(1, Math.ceil(size.words / 200))} min read</span>
        </div>
      </div>
    </div>
  );
};
