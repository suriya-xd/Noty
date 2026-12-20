import type { FC } from "react";
import {
  RefreshCw,
  Layers,
  Sparkles,
  ChevronDown,
  Inbox,
  PenLine,
} from "lucide-react";
import type { SyncKind } from "../../sync/syncStatus";
import { GithubIcon } from "../../ui/GithubIcon";
import { runSyncAction, workspaceLabel } from "../shellProps";
import type { ShellProps } from "../shellProps";

const BADGE: Record<SyncKind, { bg: string; dot: string }> = {
  synced: { bg: "bg-emerald-950/60 border-emerald-500/40 text-emerald-400", dot: "bg-emerald-400" },
  waiting: { bg: "bg-amber-950/60 border-amber-500/40 text-amber-400", dot: "bg-amber-400 animate-pulse" },
  updates: { bg: "bg-sky-950/60 border-sky-500/40 text-sky-400", dot: "bg-sky-400" },
  conflict: { bg: "bg-orange-950/60 border-orange-500/40 text-orange-400", dot: "bg-orange-400 animate-pulse" },
  offline: { bg: "bg-purple-950/60 border-purple-500/40 text-purple-400", dot: "bg-purple-400" },
  "sign-in": { bg: "bg-red-950/60 border-red-500/40 text-red-400", dot: "bg-red-400" },
  "signed-out": { bg: "bg-rule border-rule-2 text-zinc-300", dot: "bg-zinc-500" },
};

export const TopBar: FC<ShellProps> = (shell) => {
  const { notes, sync, inboxCount } = shell;
  const { summary } = sync;
  const isSignedOut = !!notes.status && !notes.status.remote_url;
  const needsAnswer = summary.kind === "sign-in" || summary.kind === "conflict";
  const badge = BADGE[summary.kind];

  return (
    <header className="h-14 border-b border-rule-2/70 bg-leaf/95 backdrop-blur-xl px-4 flex items-center justify-between z-20 select-none">
      <div className="flex-1 min-w-0 flex items-center gap-3">
        <button
          type="button"
          onClick={notes.closeNote}
          title="Return to Dashboard"
          className="flex items-center gap-2 group cursor-pointer border-none bg-transparent p-0 text-left shrink-0"
        >
          <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-sky-500 via-indigo-500 to-purple-500 flex items-center justify-center shadow-md shadow-sky-500/20 group-hover:scale-105 transition-transform">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <span className="font-headline font-bold text-sm tracking-tight text-white group-hover:text-sky-300 transition-colors">Noetic</span>
        </button>

        <div className="h-4 w-[1px] bg-rule-2 shrink-0" />

        <button
          id="btn-workspaces"
          onClick={shell.openWorkspaces}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rule hover:bg-rule-2 text-xs text-zinc-300 border border-rule-2 transition-colors cursor-pointer group min-w-0"
          title={isSignedOut ? "Sign in to use workspaces" : "Switch workspace"}
        >
          <Layers className="w-3.5 h-3.5 text-sky-400 group-hover:scale-105 transition-transform shrink-0" />
          <span className="font-medium text-white truncate">{workspaceLabel(notes.status)}</span>
          <ChevronDown className="w-3 h-3 text-zinc-500 group-hover:text-zinc-300 shrink-0" />
        </button>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={needsAnswer ? () => runSyncAction(shell) : undefined}
          title={summary.detail}
          className={`flex items-center gap-2 px-3 py-1 rounded-full border text-xs font-medium transition-all duration-300 ${badge.bg} ${
            needsAnswer ? "cursor-pointer" : "cursor-default"
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
          <span>{summary.chip}</span>
        </button>

        <button
          id="btn-sync"
          type="button"
          onClick={() => void sync.syncNow()}
          disabled={sync.working || !notes.status?.remote_url}
          title="Sync now: upload your changes and get the ones from your other devices"
          aria-label="Sync now"
          className="p-1.5 rounded-md transition-colors cursor-pointer text-sky-400 hover:text-sky-300 hover:bg-sky-500/15 disabled:text-zinc-600 disabled:hover:bg-transparent disabled:cursor-not-allowed"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${sync.working ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="flex-1 min-w-0 flex items-center justify-end gap-2">
        <button
          id="btn-rough-note"
          type="button"
          onClick={shell.newRoughNote}
          title="Jot something down now and file it later"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 text-xs font-medium text-sky-300 border border-sky-500/30 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          <PenLine className="w-3.5 h-3.5" />
          <span>Rough note</span>
        </button>
        <button
          id="btn-inbox"
          type="button"
          onClick={shell.openInbox}
          title="Inbox: rough notes waiting to be filed"
          aria-label={`Inbox, ${inboxCount} to file`}
          className="relative p-1.5 rounded-md text-zinc-300 hover:text-white hover:bg-rule-2 transition-colors cursor-pointer shrink-0"
        >
          <Inbox className="w-4 h-4" />
          {inboxCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-sky-500 text-[10px] leading-4 font-semibold text-on-accent text-center">
              {inboxCount > 99 ? "99+" : inboxCount}
            </span>
          )}
        </button>
        {!notes.status?.remote_url && (
          <button
            onClick={shell.openSignIn}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-amber-500/20 to-orange-500/20 border border-amber-500/40 text-amber-300 hover:text-white hover:border-amber-400 transition-all cursor-pointer shadow-sm shadow-amber-500/10 shrink-0 whitespace-nowrap"
            title="Sign in to back up your notes and sync them across devices"
          >
            <GithubIcon className="w-3.5 h-3.5" />
            <span>Sign in to sync</span>
          </button>
        )}
      </div>
    </header>
  );
};
