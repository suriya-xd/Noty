import type { FC, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronDown, Home, Inbox, NotebookPen, PanelLeftOpen, PenLine, RefreshCw, Settings } from "lucide-react";
import type { RepoStatusPayload } from "../../types/noetic";
import type { SyncSummary } from "../syncLook";
import { TONE } from "../syncLook";
import { clothStyle } from "../spines";
import { useQuickAccess } from "../../utils/quickAccess";
import type { ListItem, Section } from "./tabletModel";
import { baseName, displayName, GroupLabel, itemLook, plural } from "./tabletUi";

export interface TabletNavProps {
  section: Section;
  folder: string;
  /** The top folders, each with how many notes are anywhere inside it. */
  notebooks: (ListItem & { notes: number })[];
  /** The whole workspace's counts, under its name. */
  totals: { notes: number; canvases: number; folders: number };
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

/**
 * A row on the shelf. Where you are is marked the same way everywhere on the tablet: a raised fill
 * and a sky ribbon at the left edge, like a bookmark.
 */
export const ShelfRow: FC<{
  lead: ReactNode;
  label: string;
  selected?: boolean;
  trailing?: ReactNode;
  serif?: boolean;
  onClick: () => void;
}> = ({ lead, label, selected, trailing, serif, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-current={selected ? "page" : undefined}
    className={`t-press relative w-full h-11 pl-3 pr-2.5 rounded-lg flex items-center gap-3 text-left ${
      selected ? "bg-leaf-2 text-ink-hi" : "text-ink-2 hover:bg-leaf active:bg-rule"
    }`}
  >
    {selected && <span aria-hidden className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-sky-400" />}
    <span className="w-[18px] shrink-0 flex items-center justify-center">{lead}</span>
    <span className={`flex-1 min-w-0 truncate ${serif ? "font-serif-page text-[15.5px]" : "text-[15px]"}`}>{label}</span>
    {trailing}
  </button>
);

const navIcon = (Icon: LucideIcon, selected: boolean) => (
  <Icon className={`w-[18px] h-[18px] shrink-0 ${selected ? "text-sky-300" : "text-soft"}`} />
);

/** The first pane, the shelf: the workspace, where to go, pinned things and the notebooks. */
export const TabletNav: FC<TabletNavProps> = ({
  section,
  folder,
  notebooks,
  totals,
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
  const counts = [plural(totals.notes, "note"), plural(totals.folders, "folder")];
  if (totals.canvases) counts.push(plural(totals.canvases, "canvas", "canvases"));

  return (
    <nav aria-label="Notes" className="h-full flex flex-col bg-page">
      <header className="shrink-0 px-5 pt-5 pb-3">
        <button
          type="button"
          onClick={onOpenWorkspaces}
          aria-label={`Workspace ${status?.branch || ""}. Switch workspace`}
          className="t-press -mx-2 px-2 py-1 rounded-lg flex items-center gap-1.5 max-w-full hover:bg-leaf active:bg-rule"
        >
          <span className="font-headline text-[26px] leading-tight font-semibold text-ink-hi truncate">
            {status?.branch || "Noetic"}
          </span>
          <ChevronDown className="w-4 h-4 text-muted shrink-0 mt-1" />
        </button>
        <p className="text-[13px] text-muted mt-0.5">{counts.join(" · ")}</p>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 pb-3">
        <div className="space-y-0.5">
          <ShelfRow lead={navIcon(Home, section === "home")} label="Home" selected={section === "home"} onClick={() => onSection("home")} />
          <ShelfRow
            lead={navIcon(NotebookPen, section === "notes" && folder === "")}
            label="All notes"
            selected={section === "notes" && folder === ""}
            onClick={() => onOpenFolder("")}
          />
          <ShelfRow
            lead={navIcon(Inbox, section === "inbox")}
            label="Inbox"
            selected={section === "inbox"}
            onClick={() => onSection("inbox")}
            trailing={
              inboxCount ? (
                <span className="min-w-6 h-6 px-1.5 rounded-full bg-sky-500/15 text-sky-300 text-xs font-semibold flex items-center justify-center tabular-nums">
                  {inboxCount}
                </span>
              ) : null
            }
          />
        </div>

        {pins.length > 0 && (
          <>
            <GroupLabel>Pinned</GroupLabel>
            <div className="space-y-0.5">
              {pins.map((p) => {
                const look = itemLook(p.path, p.isFolder);
                const selected = p.isFolder ? section === "notes" && folder === p.path : activeFilePath === p.path;
                return (
                  <ShelfRow
                    key={p.path}
                    serif={!p.isFolder}
                    lead={
                      p.isFolder ? (
                        <span aria-hidden className="w-2.5 h-6 rounded-[3px] shrink-0" style={clothStyle(baseName(p.path))} />
                      ) : (
                        <look.icon className={`w-[18px] h-[18px] shrink-0 ${look.tint}`} />
                      )
                    }
                    label={displayName(baseName(p.path))}
                    selected={selected}
                    onClick={() => (p.isFolder ? onOpenFolder(p.path) : onOpenFile(p.path))}
                  />
                );
              })}
            </div>
          </>
        )}

        {notebooks.length > 0 && (
          <>
            <GroupLabel>Notebooks</GroupLabel>
            <div className="space-y-0.5">
              {notebooks.map((f) => (
                <ShelfRow
                  key={f.path}
                  lead={<span aria-hidden className="w-2.5 h-6 rounded-[3px] shrink-0" style={clothStyle(f.name)} />}
                  label={f.name}
                  selected={section === "notes" && topOfFolder === f.path}
                  onClick={() => onOpenFolder(f.path)}
                  trailing={<span className="text-xs text-muted tabular-nums">{f.notes}</span>}
                />
              ))}
            </div>
          </>
        )}
      </div>

      <footer className="shrink-0 px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] border-t border-rule space-y-2">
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
      </footer>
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
          selected ? "bg-leaf-2 text-sky-300" : "text-soft hover:text-ink hover:bg-leaf active:bg-rule"
        }`}
      >
        <Icon className="w-5 h-5" />
        {badge ? <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-sky-400" /> : null}
      </button>
    );
  };
  return (
    <nav aria-label="Notes" className="h-full w-16 flex flex-col items-center gap-1 py-3 pb-[max(12px,env(safe-area-inset-bottom))] bg-page border-r border-rule">
      {item(PanelLeftOpen, "Show the shelf", onExpand)}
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
