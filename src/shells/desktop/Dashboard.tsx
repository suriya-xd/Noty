import { useState, useMemo } from "react";
import type { FC, FormEvent } from "react";
import {
  FileText,
  Folder,
  FolderPlus,
  FilePlus,
  Search,
  Sparkles,
  ArrowRight,
  ArrowLeftRight,
  Plus,
  X,
  LayoutGrid,
  Pin,
  Clock,
  FolderOpen,
} from "lucide-react";
import { plural } from "../../lib/plural";
import { timeAgo } from "../../lib/timeAgo";
import { buildFileTree, countNotes } from "../../notes/noteTree";
import { useLinkIndex } from "../../notes/links/useLinkIndex";
import { asPage, folderOf, isCanvas, isNote, joinPath, nameOf, titleOf } from "../../notes/paths";
import { dashboardItems, togglePin, useQuickAccess } from "../../notes/quickAccess";
import { revealInSidebar } from "./revealInSidebar";
import type { Notes } from "../../notes/useNotes";
import { FILE_MARKS, fileMarks } from "../../sync/fileMark";
import { workspaceLabel } from "../shellProps";

export const Dashboard: FC<{ notes: Notes }> = ({ notes }) => {
  const { listed: files, status } = notes;
  const links = useLinkIndex();
  const [searchQuery, setSearchQuery] = useState("");
  const [creatingType, setCreatingType] = useState<"file" | "folder" | null>(null);
  const [creatingParent, setCreatingParent] = useState<string>("");
  const [createInputValue, setCreateInputValue] = useState("");

  const workspaceName = workspaceLabel(status);

  const marks = useMemo(() => fileMarks(status), [status]);
  const topLevel = useMemo(() => buildFileTree(files), [files]);
  const wanted = searchQuery.trim().toLowerCase();
  const shown = topLevel.filter((node) => node.name.toLowerCase().includes(wanted));
  const topFolders = shown.filter((node) => node.isDirectory);
  const topNotes = shown.filter((node) => !node.isDirectory);
  const totalNotesCount = files.filter((f) => !f.is_directory && isNote(f.path)).length;
  const totalFoldersCount = topLevel.filter((node) => node.isDirectory).length;

  const quickAccess = useQuickAccess();
  const quick = useMemo(() => dashboardItems(quickAccess, notes.kinds), [quickAccess, notes.kinds]);
  const openQuickItem = (path: string, isFolder: boolean) =>
    isFolder ? revealInSidebar(path) : void notes.openNote(path);

  const handleStartCreate = (type: "file" | "folder", parent = "") => {
    setCreatingType(type);
    setCreatingParent(parent);
    setCreateInputValue("");
  };

  const handleCancelCreate = () => {
    setCreatingType(null);
    setCreatingParent("");
    setCreateInputValue("");
  };

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = createInputValue.trim();
    if (!clean || !creatingType) return;

    if (creatingType === "file") void notes.createNote(joinPath(creatingParent, asPage(clean)));
    else void notes.createFolder(joinPath(creatingParent, clean));
    handleCancelCreate();
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-page text-zinc-100 select-none">
      <div className="border-b border-rule-2/70 bg-gradient-to-b from-leaf to-page/60 px-8 py-7">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 mb-1.5">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-sky-500 via-indigo-500 to-purple-500 flex items-center justify-center shadow-lg shadow-sky-500/20">
                  <Sparkles className="w-4 h-4 text-white" />
                </div>
                <h1 className="font-headline font-bold text-2xl tracking-tight text-white flex items-center gap-2">
                  <span>{workspaceName}</span>
                  <span className="text-xs font-mono font-medium px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 border border-sky-500/20">
                    {status?.branch ? "Workspace" : "Dashboard"}
                  </span>
                </h1>
              </div>
              <p className="text-xs text-zinc-400">
                Explore your notes hierarchy, browse folders, or jump directly into any note.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleStartCreate("file")}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white shadow-md shadow-sky-600/20 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
                title="Create a new note at root"
              >
                <FilePlus className="w-3.5 h-3.5" />
                <span>New Note</span>
              </button>
              <button
                type="button"
                onClick={() => handleStartCreate("folder")}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-rule hover:bg-rule-2 text-zinc-200 border border-rule-2 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
                title="Create a new folder at root"
              >
                <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                <span>New Folder</span>
              </button>
            </div>
          </div>

          <div className="mt-6 flex flex-col md:flex-row md:items-center justify-between gap-4 pt-4 border-t border-rule-2/40">
            <div className="flex items-center flex-wrap gap-2 text-xs">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-leaf border border-rule-2 text-zinc-300">
                <FileText className="w-3.5 h-3.5 text-sky-400" />
                <span className="font-semibold text-white">{totalNotesCount}</span>
                <span className="text-zinc-400">{totalNotesCount === 1 ? "note" : "notes"}</span>
              </div>

              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-leaf border border-rule-2 text-zinc-300">
                <Folder className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-semibold text-white">{totalFoldersCount}</span>
                <span className="text-zinc-400">{totalFoldersCount === 1 ? "folder" : "folders"}</span>
              </div>

            </div>

            <div className="relative w-full md:w-64">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter top hierarchy..."
                className="w-full bg-leaf border border-rule-2 focus:border-sky-500 text-xs rounded-lg pl-8 pr-3 py-1.5 text-zinc-200 placeholder-zinc-500 outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {creatingType && (
            <form
              onSubmit={handleCreateSubmit}
              className="mt-4 p-3 rounded-lg bg-leaf border border-sky-500/50 flex items-center gap-2 m-pop-in"
            >
              <div className="flex items-center gap-1.5 text-xs font-medium text-sky-400 px-2 py-1 rounded bg-sky-500/10 border border-sky-500/20">
                {creatingType === "file" ? <FilePlus className="w-3.5 h-3.5" /> : <FolderPlus className="w-3.5 h-3.5" />}
                <span>New {creatingType === "file" ? "Note" : "Folder"}</span>
                {creatingParent && <span className="text-zinc-400 font-mono">in /{creatingParent}</span>}
              </div>

              <input
                type="text"
                autoFocus
                value={createInputValue}
                onChange={(e) => setCreateInputValue(e.target.value)}
                placeholder={creatingType === "file" ? "e.g. Daily Standup.md" : "e.g. Research"}
                className="flex-1 bg-page border border-rule-2 focus:border-sky-500 text-xs text-white rounded px-2.5 py-1.5 outline-none font-mono"
                onKeyDown={(e) => {
                  if (e.key === "Escape") handleCancelCreate();
                }}
              />

              <button
                type="submit"
                className="px-3 py-1.5 rounded text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
              >
                Create
              </button>
              <button
                type="button"
                onClick={handleCancelCreate}
                className="p-1.5 rounded hover:bg-rule text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          )}
        </div>
      </div>

      <div className="flex-1 max-w-6xl w-full mx-auto p-8 space-y-10">
        {quick.items.length > 0 && (
          <section aria-label={quick.kind === "pinned" ? "Pinned" : "Recently opened"}>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                {quick.kind === "pinned" ? (
                  <Pin className="w-4 h-4 text-sky-400 fill-current" />
                ) : (
                  <Clock className="w-4 h-4 text-zinc-400" />
                )}
                <h2 className="text-sm font-semibold text-white tracking-wide uppercase">
                  {quick.kind === "pinned" ? "Pinned" : "Recently opened"}
                </h2>
                <span className="text-xs px-2 py-0.5 rounded-full bg-leaf border border-rule-2 text-zinc-400 font-mono">
                  {quick.items.length}
                </span>
              </div>
              {quick.kind === "recent" && (
                <span className="text-[11px] text-zinc-500">Pin notes, canvases or folders from the sidebar to keep them here.</span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {quick.items.map((item) => {
                const name = nameOf(item.path);
                const parent = folderOf(item.path);
                const canvas = !item.isFolder && isCanvas(name);
                const Icon = item.isFolder ? FolderOpen : canvas ? LayoutGrid : FileText;
                const tone = item.isFolder
                  ? "bg-amber-500/10 border-amber-500/20 text-amber-400"
                  : canvas
                  ? "bg-purple-500/10 border-purple-500/20 text-purple-400"
                  : "bg-sky-500/10 border-sky-500/20 text-sky-400";
                const label = titleOf(name);
                return (
                  <div
                    key={item.path}
                    className="group relative bg-leaf/70 hover:bg-leaf-2 border border-rule-2/80 hover:border-sky-500/40 rounded-xl transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => openQuickItem(item.path, item.isFolder)}
                      title={item.isFolder ? `Show ${item.path} in the sidebar` : `Open ${item.path}`}
                      className="w-full flex items-center gap-3 p-3 pr-9 text-left cursor-pointer"
                    >
                      <span className={`w-9 h-9 shrink-0 rounded-lg border flex items-center justify-center ${tone}`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-white truncate group-hover:text-sky-300 transition-colors">
                          {label}
                        </span>
                        <span className="block text-[11px] text-zinc-500 truncate">
                          {item.isFolder ? "Folder" : canvas ? "Canvas" : "Note"}
                          {parent ? ` · ${parent}` : ""}
                          {quick.kind === "recent" && item.at ? ` · ${timeAgo(item.at)}` : ""}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePin(item.path, item.isFolder)}
                      title={quick.kind === "pinned" ? `Unpin ${label}` : `Pin ${label}`}
                      aria-label={quick.kind === "pinned" ? `Unpin ${label}` : `Pin ${label}`}
                      className={`absolute top-2 right-2 p-1.5 rounded-md transition-all cursor-pointer hover:bg-rule-2 ${
                        quick.kind === "pinned"
                          ? "text-sky-400 opacity-60 group-hover:opacity-100"
                          : "text-zinc-500 hover:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                      }`}
                    >
                      <Pin className={`w-3.5 h-3.5 ${quick.kind === "pinned" ? "fill-current" : ""}`} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Folder className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-white tracking-wide uppercase">
                Folders
              </h2>
              <span className="text-xs px-2 py-0.5 rounded-full bg-leaf border border-rule-2 text-zinc-400 font-mono">
                {topFolders.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleStartCreate("folder")}
              className="text-xs text-zinc-400 hover:text-amber-300 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Add Folder</span>
            </button>
          </div>

          {topFolders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-rule-2 bg-leaf/30 p-6 text-center text-xs text-zinc-500">
              No top-level folders found. Click <span className="text-amber-400 font-medium">Add Folder</span> to organize your notes.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {topFolders.map((folder) => {
                const hasChildren = folder.children.length > 0;

                return (
                  <div
                    key={folder.path}
                    className="group bg-leaf/70 hover:bg-leaf-2 border border-rule-2/80 hover:border-amber-500/40 rounded-xl p-4 transition-all duration-200 flex flex-col justify-between shadow-sm"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3 mb-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 group-hover:scale-105 transition-transform">
                            <Folder className="w-4 h-4" />
                          </div>
                          <div>
                            <h3 className="text-sm font-semibold text-white group-hover:text-amber-300 transition-colors">
                              {folder.name}
                            </h3>
                            <p className="text-[11px] text-zinc-400">
                              {plural(countNotes(folder), "note")}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleStartCreate("file", folder.path)}
                          title={`Create note inside ${folder.name}`}
                          className="opacity-0 group-hover:opacity-100 flex items-center gap-1 text-[11px] font-medium text-amber-400 hover:text-amber-300 px-2 py-1 rounded bg-rule hover:bg-rule-2 transition-all cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>note</span>
                        </button>
                      </div>

                      <div className="mt-3 pt-3 border-t border-rule-2/40">
                        {hasChildren ? (
                          <div className="space-y-1">
                            <div className="text-[10px] uppercase font-mono text-zinc-500 mb-1">
                              Contents:
                            </div>
                            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                              {folder.children.map((child) => (
                                <button
                                  key={child.path}
                                  type="button"
                                  disabled={child.isDirectory}
                                  onClick={() => void notes.openNote(child.path)}
                                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono transition-colors truncate max-w-full ${
                                    child.isDirectory
                                      ? "bg-rule text-amber-400/80 cursor-default"
                                      : "bg-page hover:bg-sky-500/20 text-zinc-300 hover:text-sky-300 border border-rule-2 hover:border-sky-500/40 cursor-pointer"
                                  }`}
                                  title={child.path}
                                >
                                  {child.isDirectory ? (
                                    <Folder className="w-2.5 h-2.5 text-amber-400" />
                                  ) : (
                                    <FileText className="w-2.5 h-2.5 text-sky-400" />
                                  )}
                                  <span className="truncate">{child.name}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <p className="text-[11px] text-zinc-500 italic">
                            Empty folder · No notes yet
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-white tracking-wide uppercase">
                {topNotes.some((n) => isCanvas(n.name)) ? "Notes & canvases" : "Notes"}
              </h2>
              <span className="text-xs px-2 py-0.5 rounded-full bg-leaf border border-rule-2 text-zinc-400 font-mono">
                {topNotes.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleStartCreate("file")}
              className="text-xs text-zinc-400 hover:text-sky-300 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Add Note</span>
            </button>
          </div>

          {topNotes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-rule-2 bg-leaf/30 p-8 text-center text-xs text-zinc-500">
              No top-level notes found. Click <span className="text-sky-400 font-medium">Add Note</span> to start writing.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {topNotes.map((note) => {
                const mark = marks.get(note.path);
                const incomingLinks = links.linksTo(note.path).length;
                const outgoingLinks = links.linksFrom(note.path).length;

                return (
                  <div
                    key={note.path}
                    onClick={() => void notes.openNote(note.path)}
                    className="group bg-leaf/70 hover:bg-leaf-2 border border-rule-2/80 hover:border-sky-500/50 hover:shadow-lg hover:shadow-sky-500/5 rounded-xl p-4 transition-all duration-200 cursor-pointer flex flex-col justify-between min-h-[125px]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {isCanvas(note.name) ? (
                            <div className="w-9 h-9 shrink-0 rounded-lg bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400 group-hover:scale-105 transition-transform">
                              <LayoutGrid className="w-4 h-4" />
                            </div>
                          ) : (
                            <div className="w-9 h-9 shrink-0 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400 group-hover:scale-105 transition-transform">
                              <FileText className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <h3
                              title={note.name}
                              className="text-sm font-semibold text-white group-hover:text-sky-300 transition-colors line-clamp-2 break-words"
                            >
                              {titleOf(note.name)}
                            </h3>
                            <span className="font-mono text-[10px] text-zinc-500">
                              {isCanvas(note.name) ? "Canvas" : "Markdown note"}
                            </span>
                          </div>
                        </div>

                        {mark && (
                          <span
                            title={FILE_MARKS[mark].label}
                            className={`shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded border ${FILE_MARKS[mark].badge}`}
                          >
                            {FILE_MARKS[mark].name}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-3 pt-2 text-[11px] font-mono text-zinc-400">
                        <div className="flex items-center gap-1" title={`${incomingLinks} incoming backlinks, ${outgoingLinks} outgoing links`}>
                          <ArrowLeftRight className="w-3 h-3 text-sky-400" />
                          <span>{incomingLinks} in · {outgoingLinks} out</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-2.5 border-t border-rule-2/40 flex items-center justify-between text-xs text-zinc-400 group-hover:text-sky-300 transition-colors">
                      <span className="text-[11px] font-medium">{isCanvas(note.name) ? "Open canvas" : "Open note"}</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
