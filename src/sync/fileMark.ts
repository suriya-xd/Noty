import type { FileStatus, RepoStatusPayload } from "../platform/types";

/** A note's own sync state, as the notes lists mark it. Most urgent first. */
export type FileMark = "conflict" | "update" | "modified" | "new" | "waiting" | "incoming";

const markOf = (f: FileStatus): FileMark | null => {
  if (f.conflict) return "conflict";
  if (f.update_waiting) return "update";
  if (f.is_modified) return "modified";
  if (f.is_untracked) return "new";
  if (f.not_uploaded) return "waiting";
  return f.has_remote_update ? "incoming" : null;
};

export function fileMarks(status: RepoStatusPayload | null): ReadonlyMap<string, FileMark> {
  const marks = new Map<string, FileMark>();
  for (const f of status?.files ?? []) {
    const mark = markOf(f);
    if (mark) marks.set(f.path, mark);
  }
  return marks;
}

export const FILE_MARKS: Record<FileMark, { label: string; name: string; short: string; badge: string; dot: string }> = {
  conflict: {
    label: "Changed here and on another device. Open it to choose a version.",
    name: "Conflict",
    short: "! Conflict",
    badge: "bg-orange-500/15 text-orange-400 border-orange-500/40",
    dot: "bg-orange-500 ring-2 ring-orange-500/30",
  },
  update: {
    label: "Updated on another device. Open the note to see it.",
    name: "Update",
    short: "↓ Update",
    badge: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    dot: "bg-sky-400",
  },
  modified: {
    label: "Edited, not uploaded yet",
    name: "Modified",
    short: "M",
    badge: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    dot: "bg-amber-400",
  },
  new: {
    label: "New, not uploaded yet",
    name: "New",
    short: "+ New",
    badge: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    dot: "bg-emerald-400",
  },
  waiting: {
    label: "Not uploaded yet",
    name: "Not uploaded",
    short: "↑",
    badge: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    dot: "bg-amber-400",
  },
  incoming: {
    label: "A newer version is waiting. Sync to get it.",
    name: "Update",
    short: "↓ Update",
    badge: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    dot: "bg-sky-400",
  },
};
