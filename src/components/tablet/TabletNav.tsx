import type { FC } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronsUpDown, Home, Inbox, NotebookPen, PanelLeftOpen, PenLine, Pin, RefreshCw, Settings } from "lucide-react";
import type { RepoStatusPayload } from "../../types/noetic";
import type { SyncSummary } from "../syncLook";
import { TONE } from "../syncLook";
import { useQuickAccess } from "../../utils/quickAccess";
import type { ListItem, Section } from "./tabletModel";
import { baseName, displayName, GroupLabel, itemLook } from "./tabletUi";

export interface TabletNavProps {
  section: Section;
  folder: string;
  topFolders: ListItem[];
  /** Paths that exist, and whether each is a folder: pins to removed items are left out. */
  existing: ReadonlyMap<string, boolean>;
  activeFilePath: string | null;
  status: RepoStatusPayload | null;
  sync: SyncSummary;
  isLoading: boolean;
  inboxCount: number;
  onSection: (s: Section) => void;
  onOpenFolder: (path: string) => void;
  onOpenFile: (path: string) => void;
  onOpenWorkspaces: () => void;
  onOpenSettings: () => void;
  onSyncAction: () => void;
  onNewRoughNote: () => void;
}

const NavRow: FC<{
  icon: LucideIcon;
  tint?: string;
  label: string;
  selected?: boolean;
  count?: number;
  onClick: () => void;
}> = ({ icon: Icon, tint = "", label, selected, count, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-current={selected ? "page" : undefined}
    className={`t-press w-full h-11 px-3 rounded-xl flex items-center gap-3 text-left text-[15px] ${
      selected ? "bg-leaf-2 text-ink-hi" : "text-ink-2 hover:bg-leaf active:bg-rule"
    }`}
  >
    <Icon className={`w-[18px] h-[18px] shrink-0 ${selected ? "text-ink-hi" : tint || "text-soft"}`} />
    <span className="flex-1 min-w-0 truncate">{label}</span>
    {count ? (
      <span className="min-w-6 h-6 px-1.5 rounded-full bg-sky-500/15 text-sky-300 text-xs font-semibold flex items-center justify-center tabular-nums">
        {count}
      </span>
    ) : null}
  </button>
);

/** The first pane: where you are (workspace, section, pinned, folders) and the always-there actions. */
export const TabletNav: FC<TabletNavProps> = ({
  section,
  folder,
  topFolders,
  existing,
  activeFilePath,
  status,
  sync,
  isLoading,
  inboxCount,
  onSection,
  onOpenFolder,
  onOpenFile,
  onOpenWorkspaces,
  onOpenSettings,
  onSyncAction,
  onNewRoughNote,
}) => {
  const qa = useQuickAccess();
  const pins = qa.pins.filter((p) => existing.get(p.path) === p.isFolder);
  const topOfFolder = folder.split("/")[0];
  const tone = TONE[sync.tone];

  return (
    <nav aria-label="Notes" className="h-full flex flex-col bg-page">
      <div className="px-3 pt-3 pb-2 shrink-0">
        <button
          type="button"
          onClick={onOpenWorkspaces}
          className="t-press w-full h-14 px-3 rounded-2xl bg-leaf border border-rule flex items-center gap-3 text-left hover:border-rule-2 active:bg-leaf-2"
        >
          <span className="w-8 h-8 rounded-lg bg-sky-400 text-on-accent font-headline font-bold text-[15px] flex items-center justify-center shrink-0">
            {(status?.branch || "N").charAt(0).toUpperCase()}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[11px] uppercase tracking-[0.12em] text-muted leading-none mb-1">Workspace</span>
            <span className="block text-[15px] font-semibold text-ink-hi truncate leading-tight">{status?.branch || "None yet"}</span>
          </span>
          <ChevronsUpDown className="w-4 h-4 text-muted shrink-0" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 pb-3">
        <div className="space-y-0.5">
          <NavRow icon={Home} label="Home" selected={section === "home"} onClick={() => onSection("home")} />
          <NavRow
            icon={NotebookPen}
            label="All notes"
            selected={section === "notes" && folder === ""}
            onClick={() => onOpenFolder("")}
          />
          <NavRow icon={Inbox} label="Inbox" count={inboxCount} selected={section === "inbox"} onClick={() => onSection("inbox")} />
        </div>

        {pins.length > 0 && (
          <>
            <GroupLabel>Pinned</GroupLabel>
            <div className="space-y-0.5">
              {pins.map((p) => {
                const look = itemLook(p.path, p.isFolder);
                const selected = p.isFolder ? section === "notes" && folder === p.path : activeFilePath === p.path;
                return (
                  <NavRow
                    key={p.path}
                    icon={look.icon}
                    tint={look.tint}
                    label={displayName(baseName(p.path))}
                    selected={selected}
                    onClick={() => (p.isFolder ? onOpenFolder(p.path) : onOpenFile(p.path))}
                  />
                );
              })}
            </div>
          </>
        )}

        {topFolders.length > 0 && (
          <>
            <GroupLabel>Folders</GroupLabel>
            <div className="space-y-0.5">
              {topFolders.map((f) => (
                <NavRow
                  key={f.path}
                  icon={itemLook(f.path, true).icon}
                  tint="text-amber-400"
                  label={f.name}
                  selected={section === "notes" && topOfFolder === f.path}
                  onClick={() => onOpenFolder(f.path)}
                />
              ))}
            </div>
          </>
        )}
        {pins.length === 0 && (
          <p className="mx-3 mt-5 text-[13px] leading-relaxed text-muted flex gap-2">
            <Pin className="w-4 h-4 shrink-0 mt-0.5" />
            Pin a note or folder from its ⋯ menu to keep it here.
          </p>
        )}
      </div>

      <div className="shrink-0 px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] border-t border-rule space-y-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSyncAction}
            disabled={isLoading && sync.action === "sync"}
            className={`t-press flex-1 min-w-0 h-11 px-3 rounded-xl border flex items-center gap-2 text-[13px] font-medium ${tone.chip}`}
          >
            {isLoading ? (
              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <span className={`w-2 h-2 rounded-full shrink-0 ${tone.dot}`} />
            )}
            <span className="truncate">{isLoading ? "Syncing…" : sync.chip}</span>
          </button>
          <button
            type="button"
            aria-label="Settings"
            title="Settings"
            onClick={onOpenSettings}
            className="t-press w-11 h-11 shrink-0 rounded-xl flex items-center justify-center text-soft hover:text-ink hover:bg-leaf active:bg-rule"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
        <button
          type="button"
          onClick={onNewRoughNote}
          className="t-press w-full h-12 rounded-xl bg-sky-400 text-on-accent font-semibold text-[15px] flex items-center justify-center gap-2 hover:bg-sky-300 active:bg-sky-500"
        >
          <PenLine className="w-[18px] h-[18px]" />
          Rough note
        </button>
      </div>
    </nav>
  );
};

/** Focus mode's rail: the same places as icons, 64px wide. */
export const TabletRail: FC<{
  section: Section;
  inboxCount: number;
  sync: SyncSummary;
  onExpand: () => void;
  onSection: (s: Section) => void;
  onOpenSettings: () => void;
  onSyncAction: () => void;
  onNewRoughNote: () => void;
}> = ({ section, inboxCount, sync, onExpand, onSection, onOpenSettings, onSyncAction, onNewRoughNote }) => {
  const item = (icon: LucideIcon, label: string, onClick: () => void, selected = false, badge = 0) => {
    const Icon = icon;
    return (
      <button
        key={label}
        type="button"
        aria-label={label}
        title={label}
        aria-current={selected ? "page" : undefined}
        onClick={onClick}
        className={`t-press relative w-11 h-11 rounded-xl flex items-center justify-center ${
          selected ? "bg-leaf-2 text-ink-hi" : "text-soft hover:text-ink hover:bg-leaf active:bg-rule"
        }`}
      >
        <Icon className="w-5 h-5" />
        {badge ? <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-sky-400" /> : null}
      </button>
    );
  };
  return (
    <nav aria-label="Notes" className="h-full w-16 flex flex-col items-center gap-1 py-3 pb-[max(12px,env(safe-area-inset-bottom))] bg-page border-r border-rule">
      {item(PanelLeftOpen, "Show notes", onExpand)}
      <span className="w-6 h-px bg-rule my-2" />
      {item(Home, "Home", () => onSection("home"), section === "home")}
      {item(NotebookPen, "All notes", () => onSection("notes"), section === "notes")}
      {item(Inbox, "Inbox", () => onSection("inbox"), section === "inbox", inboxCount)}
      <span className="flex-1" />
      <button
        type="button"
        aria-label={sync.chip}
        title={sync.chip}
        onClick={onSyncAction}
        className="t-press w-11 h-11 rounded-xl flex items-center justify-center hover:bg-leaf active:bg-rule"
      >
        <span className={`w-2.5 h-2.5 rounded-full ${TONE[sync.tone].dot}`} />
      </button>
      {item(Settings, "Settings", onOpenSettings)}
      <button
        type="button"
        aria-label="Rough note"
        title="Rough note"
        onClick={onNewRoughNote}
        className="t-press w-11 h-11 rounded-xl bg-sky-400 text-on-accent flex items-center justify-center hover:bg-sky-300 active:bg-sky-500"
      >
        <PenLine className="w-5 h-5" />
      </button>
    </nav>
  );
};
