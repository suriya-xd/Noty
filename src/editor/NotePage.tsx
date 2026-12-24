import { useRef } from "react";
import type { ComponentProps, FC } from "react";
import { CanvasView } from "../canvas/LazyCanvasView";
import { isCanvas } from "../notes/paths";
import type { Notes, OpenFileOptions } from "../notes/useNotes";
import { Editor } from "./Editor";
import type { FindPlace } from "./Editor";

export type PreviewImage = (src: string, alt?: string, title?: string) => void;

/** For a tool drawn outside the editor: pressing it keeps the editor focused, and the keyboard up. */
export const keepFocus = {
  onPointerDown: (e: { preventDefault: () => void }) => e.preventDefault(),
  onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
};

interface NotePageProps extends Pick<ComponentProps<typeof Editor>, "apiRef" | "onSaveStatusChange" | "onHistoryChange"> {
  notes: Notes;
  /** A phone or tablet: the shell draws the title and tools around the page, and fingers do the work. */
  touch?: boolean;
  onOpenFile?: (path: string, options?: OpenFileOptions) => void;
  onPreviewImage: PreviewImage;
}

/** The open note or canvas. Rebuilt when a sync changed it on disk (`editorVersion`). */
export const NotePage: FC<NotePageProps> = ({ notes, touch = false, onOpenFile = notes.openNote, onPreviewImage, ...editor }) => {
  const findPlaceRef = useRef<FindPlace | null>(null);
  const path = notes.openPath;
  if (!path) return null;
  const shared = {
    filePath: path,
    initialContent: notes.openContent,
    vaultPath: notes.vaultPath,
    vaultFiles: notes.files,
    onSave: notes.saveNote,
    onAddImage: notes.addImage,
    onOpenFile,
    onCreateFile: notes.createNote,
    onPreviewImage,
    onClose: touch ? undefined : notes.closeNote,
  };
  if (isCanvas(path)) return <CanvasView key={`${path}:${notes.editorVersion}`} {...shared} onRefreshFiles={notes.refreshFiles} touchMode={touch} />;
  return (
    // Sets the note text's colours and type (index.css, .note-page).
    <div className="note-page relative flex-1 min-h-0 flex flex-col overflow-hidden">
      <Editor
        key={notes.editorVersion}
        {...shared}
        {...editor}
        chrome={touch ? "minimal" : "full"}
        onRenameFile={notes.rename}
        findRequest={notes.findRequest}
        onFindRequestUsed={notes.findRequestUsed}
        findPlaceRef={findPlaceRef}
      />
    </div>
  );
};
