import { useState } from "react";
import type { FC, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronDown, ChevronRight, Edit2, GripVertical, Pin, Trash2 } from "lucide-react";
import { togglePin } from "../../notes/quickAccess";
import type { SidebarDrag } from "./useSidebarDrag";

/** A small button among a row's actions. */
export const RowAction: FC<{ icon: LucideIcon; title: string; hover: string; onClick: () => void }> = ({
  icon: Icon,
  title,
  hover,
  onClick,
}) => (
  <button type="button" title={title} aria-label={title} onClick={onClick} className={`p-1 text-zinc-400 transition-colors ${hover}`}>
    <Icon className="w-3 h-3" />
  </button>
);

const PinButton: FC<{ path: string; isFolder: boolean; label: string; pinned: boolean }> = ({ path, isFolder, label, pinned }) => {
  const title = pinned ? `Unpin ${label} from the dashboard` : `Pin ${label} to the dashboard`;
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={pinned}
      onClick={() => togglePin(path, isFolder)}
      className={`p-1 transition-colors ${pinned ? "text-sky-400 hover:text-sky-300" : "text-zinc-500 hover:text-white"}`}
    >
      <Pin className={`w-3 h-3 ${pinned ? "fill-current" : ""}`} />
    </button>
  );
};

const DropLine: FC<{ edge: "-top-1" | "-bottom-1" }> = ({ edge }) => (
  <div
    className={`absolute ${edge} left-0 right-0 h-0.5 bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)] z-30 pointer-events-none rounded-full flex items-center`}
  >
    <div className="w-2 h-2 -ml-1 rounded-full bg-sky-400 border border-page" />
  </div>
);

interface SidebarRowProps {
  path: string;
  name: string;
  isFolder: boolean;
  /** Its own place in the folder, rather than a copy under a note that links to it. */
  isPlace: boolean;
  icon: ReactNode;
  /** After the name, dimmer: the folder a linked note is in. */
  elsewhere?: string;
  look: string;
  pinned: boolean;
  drag: SidebarDrag;
  /** Whether what hangs under it is shown; undefined when nothing does. */
  open?: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  badge?: ReactNode;
  /** Gives way to the actions while the pointer is on the row. */
  count?: number;
  actions?: ReactNode;
  children?: ReactNode;
}

/** A note or folder in the sidebar's tree, and (`children`) what hangs under it. */
export const SidebarRow: FC<SidebarRowProps> = (p) => {
  const [typed, setTyped] = useState<string | null>(null);
  const submit = () => {
    const name = typed?.trim();
    if (name && name !== p.name) p.onRename(name);
    setTyped(null);
  };
  const { drag } = p;
  const dropAt = p.isPlace && drag.target?.path === p.path ? drag.target.position : null;
  const toggleTitle = `${p.open ? "Hide" : "Show"} ${p.isFolder ? "contents" : "linked notes"}`;
  const pin = <PinButton path={p.path} isFolder={p.isFolder} label={p.isFolder ? `folder ${p.name}` : p.name} pinned={p.pinned} />;

  return (
    <div className="relative select-none">
      {dropAt === "before" && <DropLine edge="-top-1" />}
      <div
        {...drag.row(p.path, p.isFolder, p.isPlace)}
        draggable={typed === null}
        onClick={() => typed === null && p.onOpen()}
        data-tree-path={p.isPlace ? p.path : undefined}
        className={`group flex items-center justify-between px-2 py-1.5 rounded-md text-xs cursor-pointer transition-all ${
          dropAt === "inside"
            ? "bg-sky-500/25 ring-2 ring-sky-400 text-white shadow-md"
            : drag.dragged === p.path
            ? "opacity-40 border border-dashed border-sky-400"
            : p.look
        }`}
      >
        <div className="flex items-center gap-1.5 overflow-hidden flex-1 mr-1">
          <GripVertical className="w-3 h-3 text-zinc-600 hover:text-zinc-400 cursor-grab active:cursor-grabbing shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
          {p.open !== undefined && (
            <button
              type="button"
              title={toggleTitle}
              aria-label={toggleTitle}
              aria-expanded={p.open}
              onClick={(e) => {
                e.stopPropagation();
                p.onToggle();
              }}
              className="text-zinc-500 hover:text-zinc-200 p-0.5"
            >
              {p.open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          )}
          {p.icon}
          {typed !== null ? (
            <input
              type="text"
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onBlur={submit}
              onKeyDown={(e) => {
                if (e.key === "Enter") submit();
                if (e.key === "Escape") setTyped(null);
              }}
              className="w-full bg-page border border-sky-500 text-white rounded px-1.5 py-0.5 text-xs outline-none"
            />
          ) : (
            <span className="truncate">{p.name}</span>
          )}
          {p.elsewhere && (
            <span className="truncate shrink-[2] text-[10px] text-zinc-600" title={`In ${p.elsewhere}`}>
              {p.elsewhere}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          {p.badge}
          {p.pinned && <span className="group-hover:hidden">{pin}</span>}
          {p.count !== undefined && (
            <span className="group-hover:hidden font-mono text-[10px] text-zinc-500 bg-rule px-1.5 rounded">{p.count}</span>
          )}
          <div className="hidden group-hover:flex items-center gap-0.5">
            {pin}
            {p.actions}
            <RowAction icon={Edit2} title={p.isFolder ? "Rename folder" : "Rename note"} hover="hover:text-white" onClick={() => setTyped(p.name)} />
            <RowAction icon={Trash2} title={p.isFolder ? "Delete folder" : "Delete note"} hover="hover:text-red-400" onClick={p.onDelete} />
          </div>
        </div>
      </div>
      {p.open && p.children}
      {dropAt === "after" && <DropLine edge="-bottom-1" />}
    </div>
  );
};
