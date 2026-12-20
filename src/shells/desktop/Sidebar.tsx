import { useEffect, useMemo, useState } from "react";
import type { FC, FormEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowDownToLine, Check, FilePlus, FileText, Folder, FolderOpen, FolderPlus, LayoutDashboard, LayoutGrid, Settings, X } from "lucide-react";
import { deleteQuestion } from "../../notes/deleteQuestion";
import { childrenOnBranch } from "../../notes/noteHierarchy";
import { countNotes } from "../../notes/noteTree";
import type { TreeNode } from "../../notes/noteTree";
import { asPage, folderOf, isCanvas, joinPath, nameOf, renamedPath } from "../../notes/paths";
import { recordOpened, useQuickAccess } from "../../notes/quickAccess";
import { onRevealInSidebar } from "./revealInSidebar";
import { useArrangedTree } from "../../notes/useArrangedTree";
import { useNoteHierarchy } from "../../notes/useNoteHierarchy";
import type { Notes } from "../../notes/useNotes";
import { FILE_MARKS, fileMarks } from "../../sync/fileMark";
import { ConfirmDialog } from "../../ui/dialogs";
import { RowAction, SidebarRow } from "./SidebarRow";
import { SortMenu } from "./SortMenu";
import { useSidebarDrag } from "./useSidebarDrag";

type NewKind = "note" | "folder" | "canvas";

const NEW: Record<NewKind, { icon: LucideIcon; tint: string; placeholder: string }> = {
  note: { icon: FileText, tint: "text-sky-400", placeholder: "Note name (e.g. Ideas)..." },
  folder: { icon: Folder, tint: "text-amber-400", placeholder: "Folder name..." },
  canvas: { icon: LayoutGrid, tint: "text-purple-400", placeholder: "Canvas name (e.g. Roadmap)..." },
};

const NewItemForm: FC<{ kind: NewKind; onSubmit: (name: string) => void; onCancel: () => void }> = ({ kind, onSubmit, onCancel }) => {
  const [name, setName] = useState("");
  const { icon: Icon, tint, placeholder } = NEW[kind];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) onSubmit(name.trim());
    else onCancel();
  };
  return (
    <form onSubmit={submit} className="my-1 p-1.5 bg-leaf border border-sky-500/40 rounded-md shadow-sm flex items-center gap-1.5">
      <Icon className={`w-3.5 h-3.5 shrink-0 ${tint}`} />
      <input
        type="text"
        autoFocus
        placeholder={placeholder}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        className="w-full text-xs bg-page border border-rule-2 rounded px-2 py-1 text-white outline-none focus:border-sky-500"
      />
      <button type="submit" title="Create" className="p-1 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs transition-colors shrink-0">
        <Check className="w-3 h-3" />
      </button>
      <button
        type="button"
        title="Cancel"
        onClick={onCancel}
        className="p-1 hover:bg-rule text-zinc-400 hover:text-white rounded text-xs transition-colors shrink-0"
      >
        <X className="w-3 h-3" />
      </button>
    </form>
  );
};

/** The closed rows: everything starts open. */
function useClosed() {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  return {
    closed,
    open: (...paths: string[]) => setClosed((prev) => new Set([...prev].filter((p) => !paths.includes(p)))),
    toggle: (path: string) =>
      setClosed((prev) => new Set(prev.has(path) ? [...prev].filter((p) => p !== path) : [...prev, path])),
  };
}

interface SidebarProps {
  notes: Notes;
  /** Opens the version chooser for a note changed in the same place on two devices. */
  onOpenConflict: (path: string) => void;
  onOpenSettings: () => void;
}

export const Sidebar: FC<SidebarProps> = ({ notes, onOpenConflict, onOpenSettings }) => {
  const arranged = useArrangedTree(notes);
  // Notes that link to other notes show them nested underneath (see notes/noteHierarchy).
  const hierarchy = useNoteHierarchy(notes.listed);
  const folders = useClosed();
  const linked = useClosed();
  const [creating, setCreating] = useState<{ kind: NewKind; folder: string } | null>(null);
  const [deleting, setDeleting] = useState<{ path: string; isFolder: boolean } | null>(null);
  const { pins } = useQuickAccess();
  const pinned = useMemo(() => new Set(pins.map((p) => p.path)), [pins]);
  const marks = useMemo(() => fileMarks(notes.status), [notes.status]);
  const isConnected = !!notes.status?.remote_url;

  const drag = useSidebarDrag((source, target, position) => {
    void arranged.drop(source, target, position);
    if (position === "inside") folders.open(target);
  });

  // The dashboard can ask to show a folder here: open it and everything above it, then scroll to it.
  const [flashPath, setFlashPath] = useState<string | null>(null);
  useEffect(
    () =>
      onRevealInSidebar((path) => {
        const trail: string[] = [];
        for (let p = path; p; p = folderOf(p)) trail.push(p);
        folders.open(...trail);
        setFlashPath(path);
        requestAnimationFrame(() =>
          document
            .querySelector(`[data-tree-path="${CSS.escape(path)}"]`)
            ?.scrollIntoView({ block: "center", behavior: "smooth" })
        );
        setTimeout(() => setFlashPath((p) => (p === path ? null : p)), 1600);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const startCreating = (kind: NewKind, folder: string) => {
    setCreating({ kind, folder });
    folders.open(folder);
  };
  const newItemForm = (folder: string) =>
    creating?.folder === folder && (
      <NewItemForm
        key={creating.kind}
        kind={creating.kind}
        onCancel={() => setCreating(null)}
        onSubmit={(name) => {
          if (creating.kind === "folder") void notes.createFolder(joinPath(folder, name));
          else void notes.createNote(joinPath(folder, asPage(name, creating.kind)));
          setCreating(null);
        }}
      />
    );

  const badge = (path: string) => {
    const mark = marks.get(path);
    if (!mark) return null;
    const look = FILE_MARKS[mark];
    const cls = `font-semibold text-[10px] leading-tight border px-1.5 py-0.5 rounded font-mono ${look.badge}`;
    return mark === "conflict" ? (
      <button type="button" title={look.label} onClick={() => onOpenConflict(path)} className={`${cls} cursor-pointer hover:bg-orange-500/25`}>
        {look.short}
      </button>
    ) : (
      <span title={look.label} className={cls}>
        {look.short}
      </span>
    );
  };

  const folderRow = (node: TreeNode) => {
    const open = !folders.closed.has(node.path);
    const toggle = () => {
      // Opening a folder counts as visiting it (for "Recently opened" on the dashboard).
      if (!open) recordOpened(node.path, true);
      folders.toggle(node.path);
    };
    const Icon = open ? FolderOpen : Folder;
    return (
      <SidebarRow
        key={node.path}
        path={node.path}
        name={node.name}
        isFolder
        isPlace
        icon={<Icon className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
        look={`hover:bg-leaf text-zinc-200 font-medium ${flashPath === node.path ? "ring-2 ring-sky-400/70 bg-sky-500/10" : ""}`}
        pinned={pinned.has(node.path)}
        drag={drag}
        open={open}
        onToggle={toggle}
        onOpen={toggle}
        onRename={(name) => void notes.rename(node.path, renamedPath(node.path, name, true))}
        onDelete={() => setDeleting({ path: node.path, isFolder: true })}
        count={countNotes(node)}
        actions={
          <>
            <RowAction icon={FilePlus} title="New Note inside folder" hover="hover:text-sky-400" onClick={() => startCreating("note", node.path)} />
            <RowAction icon={FolderPlus} title="New Subfolder inside folder" hover="hover:text-amber-400" onClick={() => startCreating("folder", node.path)} />
          </>
        }
      >
        <div className="pl-3 border-l border-rule ml-3.5 my-0.5 space-y-0.5">
          {newItemForm(node.path)}
          {node.children.length === 0 && creating?.folder !== node.path ? (
            <div className="py-1 px-2 text-[11px] text-zinc-500 flex items-center justify-between">
              <span className="italic">Empty folder</span>
              <button onClick={() => startCreating("note", node.path)} className="text-sky-400 hover:underline cursor-pointer">
                + note
              </button>
            </div>
          ) : (
            rows(node.children)
          )}
        </div>
      </SidebarRow>
    );
  };

  /** @param above the notes it hangs under, so a circle of links isn't drawn forever; none at its own place */
  const noteRow = (path: string, above: string[]) => {
    const isActive = notes.openPath === path;
    const children = childrenOnBranch(hierarchy, path, new Set(above));
    const parent = above.at(-1);
    const canvas = isCanvas(path);
    const Icon = canvas ? LayoutGrid : FileText;
    const tint = canvas ? "text-purple-400" : isActive ? "text-sky-400" : "text-zinc-500 group-hover:text-zinc-400";
    return (
      <SidebarRow
        key={path}
        path={path}
        name={nameOf(path)}
        isFolder={false}
        isPlace={above.length === 0}
        icon={<Icon className={`w-3.5 h-3.5 shrink-0 ${tint}`} />}
        elsewhere={parent !== undefined && folderOf(parent) !== folderOf(path) ? folderOf(path) || "Top level" : undefined}
        look={
          isActive
            ? "bg-leaf-2 text-white border-l-2 border-sky-400 shadow-sm font-medium"
            : "text-zinc-400 hover:bg-leaf hover:text-zinc-200"
        }
        pinned={pinned.has(path)}
        drag={drag}
        open={children.length > 0 ? !linked.closed.has(path) : undefined}
        onToggle={() => linked.toggle(path)}
        onOpen={() => void notes.openNote(path)}
        onRename={(name) => void notes.rename(path, renamedPath(path, name, false))}
        onDelete={() => setDeleting({ path, isFolder: false })}
        badge={badge(path)}
      >
        <div className="pl-3 border-l border-rule border-dashed ml-3.5 my-0.5 space-y-0.5">
          {children.map((child) => noteRow(child, [...above, path]))}
        </div>
      </SidebarRow>
    );
  };

  const rows = (nodes: TreeNode[]) =>
    nodes.map((n) => (n.isDirectory ? folderRow(n) : hierarchy.nested.has(n.path) ? null : noteRow(n.path, [])));

  const overTop = drag.target?.path === "";
  const question = deleting ? deleteQuestion(deleting.path, deleting.isFolder) : { title: "", message: "" };
  const newButton = (kind: NewKind, label: string, Icon: LucideIcon, hover: string) => (
    <button
      id={`btn-sidebar-new-${kind}`}
      onClick={() => startCreating(kind, "")}
      title={label}
      aria-label={label}
      className={`p-1.5 rounded-md text-zinc-400 ${hover} hover:bg-rule border border-transparent hover:border-rule-2 transition-all cursor-pointer active:scale-95`}
    >
      <Icon className="w-4 h-4" />
    </button>
  );

  return (
    <aside className="w-64 border-r border-rule-2 bg-page flex flex-col h-full select-none">
      <div className="px-3 py-2.5 border-b border-rule flex items-center justify-between relative">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 font-mono truncate">Notes</span>
          <span
            className="bg-rule text-zinc-400 font-mono text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0"
            title="Notes and canvases in this workspace"
          >
            {notes.listed.filter((f) => !f.is_directory).length}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <SortMenu mode={arranged.sortMode} onChange={arranged.setSortMode} onReset={arranged.resetOrder} />
          {newButton("folder", "New Folder", FolderPlus, "hover:text-amber-400")}
          {newButton("canvas", "New Canvas Board", LayoutGrid, "hover:text-purple-400")}
          {newButton("note", "New Note", FilePlus, "hover:text-sky-400")}
        </div>
      </div>

      <div className="px-2 pt-2 pb-1 border-b border-rule">
        <button
          type="button"
          onClick={notes.closeNote}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
            !notes.openPath
              ? "bg-sky-500/15 text-sky-300 border border-sky-500/30 shadow-sm"
              : "text-zinc-400 hover:bg-leaf hover:text-zinc-200 border border-transparent"
          }`}
          title="Open dashboard"
        >
          <LayoutDashboard className={`w-3.5 h-3.5 ${!notes.openPath ? "text-sky-400" : "text-zinc-500"}`} />
          <span>Dashboard</span>
        </button>
      </div>

      {creating?.folder === "" && <div className="p-2 border-b border-rule bg-leaf">{newItemForm("")}</div>}

      <div
        {...drag.topLevel}
        className={`flex-1 overflow-y-auto py-2 px-2 space-y-0.5 transition-colors ${
          overTop ? "bg-sky-500/10 ring-1 ring-sky-500/30 rounded-lg" : ""
        }`}
      >
        {arranged.tree.length === 0 && !creating ? (
          <div className="px-4 py-8 text-center text-zinc-500 text-xs">No notes yet. Click + Note or + Folder to get started.</div>
        ) : (
          rows(arranged.tree)
        )}

        {drag.dragged && folderOf(drag.dragged) && (
          <div
            className={`my-2 p-2 rounded-lg border-2 border-dashed flex items-center justify-center gap-1.5 text-xs font-medium transition-all ${
              overTop
                ? "border-sky-400 bg-sky-500/20 text-sky-300 ring-2 ring-sky-500/50"
                : "border-rule-2 bg-leaf/70 text-zinc-400 hover:border-zinc-500"
            }`}
          >
            <ArrowDownToLine className="w-3.5 h-3.5 text-sky-400" />
            <span>Drop here to move to Root (/)</span>
          </div>
        )}
      </div>

      <div className="p-2 border-t border-rule bg-leaf">
        <button
          id="btn-sidebar-settings"
          onClick={onOpenSettings}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-rule border border-transparent hover:border-rule-2 transition-all cursor-pointer group"
          title="Account & settings"
        >
          <div className="flex items-center gap-2.5">
            <Settings className="w-4 h-4 text-zinc-400 group-hover:text-sky-400 transition-colors" />
            <span className="font-medium whitespace-nowrap">Settings</span>
          </div>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-medium flex items-center gap-1 whitespace-nowrap shrink-0 ${
              isConnected ? "bg-emerald-500/10 text-emerald-400" : "bg-rule text-zinc-400"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? "bg-emerald-400" : "bg-zinc-500"}`}></span>
            {isConnected ? "Connected" : "Local only"}
          </span>
        </button>
      </div>

      <ConfirmDialog
        open={!!deleting}
        {...question}
        confirmLabel="Delete"
        onConfirm={() => {
          if (deleting) void notes.remove(deleting.path);
          setDeleting(null);
        }}
        onClose={() => setDeleting(null)}
      />
    </aside>
  );
};
