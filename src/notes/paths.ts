/**
 * Paths in the notes folder: relative to it, with "/" between folders on every device (the
 * backends hand them out that way). "" is the top.
 */

/** "Work/Plan.md" → "Work"; "" at the top. */
export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** "Work/Plan.md" → "Plan.md". */
export const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

export const joinPath = (folder: string, name: string): string => (folder ? `${folder}/${name}` : name);

export const isCanvas = (path: string): boolean => /\.canvas$/i.test(path);
export const isNote = (path: string): boolean => /\.md$/i.test(path);
/** A note or a canvas: what the notes lists show and open. */
export const isPage = (path: string): boolean => isNote(path) || isCanvas(path);

/** What a list calls a note or canvas: "Work/Plan.md" → "Plan". */
export const titleOf = (path: string): string => nameOf(path).replace(/\.(md|canvas)$/i, "");

/** The name links use: a canvas keeps its extension there ("[[Board.canvas]]"). */
export const linkNameOf = (path: string): string => nameOf(path).replace(/\.md$/i, "");

/** True for the folder itself and everything below it. */
export const isWithin = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`);

/** Where `path` is after `from` was renamed or moved to `to`; a folder takes its contents along. */
export const movedPath = (path: string, from: string, to: string): string =>
  isWithin(path, from) ? to + path.slice(from.length) : path;

/** The file a typed name means: a note, unless it already says it is one or a canvas. */
export const asPage = (typed: string, kind: "note" | "canvas" = "note"): string => {
  if (kind === "canvas") return isCanvas(typed) ? typed : `${typed}.canvas`;
  return isPage(typed) ? typed : `${typed}.md`;
};

/** The path after typing a new name for something: same folder, and the same kind of file. */
export function renamedPath(path: string, typed: string, isFolder: boolean): string {
  let name = typed;
  if (!isFolder && isPage(path)) name = asPage(typed, isCanvas(path) ? "canvas" : "note");
  else if (!isFolder) {
    const extension = /\.[^./]+$/.exec(path)?.[0] ?? "";
    if (!typed.endsWith(extension)) name += extension;
  }
  return joinPath(folderOf(path), name);
}
