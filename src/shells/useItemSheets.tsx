import { useState } from "react";
import type { ReactNode } from "react";
import { Folder, Home } from "lucide-react";
import { deleteQuestion } from "../notes/deleteQuestion";
import { asPage, folderOf, isCanvas, isPage, isWithin, joinPath, nameOf, renamedPath, titleOf } from "../notes/paths";
import type { Notes } from "../notes/useNotes";
import { ConfirmSheet, Sheet, SheetAction, TextPromptSheet } from "../ui/touch/touchUi";

type NewKind = "note" | "folder" | "canvas";
interface Item {
  path: string;
  isDirectory: boolean;
}

const CREATE: Record<NewKind, { title: string; placeholder: string; suffix?: string }> = {
  note: { title: "New note", placeholder: "Note title", suffix: ".md" },
  folder: { title: "New folder", placeholder: "Folder name" },
  canvas: { title: "New canvas", placeholder: "Canvas name", suffix: ".canvas" },
};

/** Creating, renaming, moving and deleting on a touch screen. Render `sheets` once, over the shell. */
export function useItemSheets(notes: Notes) {
  const [creating, setCreating] = useState<{ kind: NewKind; folder: string } | null>(null);
  const [renaming, setRenaming] = useState<Item | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Item | null>(null);

  const destinations = moving
    ? ["", ...notes.listed.filter((f) => f.is_directory).map((f) => f.path).sort((a, b) => a.localeCompare(b))].filter(
        (f) => f !== folderOf(moving) && !isWithin(f, moving)
      )
    : [];
  const question = deleting ? deleteQuestion(deleting.path, deleting.isDirectory) : { title: "", message: "" };

  const sheets: ReactNode = (
    <>
      <Sheet open={!!moving} onClose={() => setMoving(null)} title="Move to" subtitle={moving ? titleOf(moving) : undefined}>
        {destinations.length === 0 ? (
          <p className="px-3 py-4 text-[15px] text-soft">There's nowhere else to move this yet. Create a folder first.</p>
        ) : (
          destinations.map((f) => (
            <SheetAction
              key={f}
              icon={f ? Folder : Home}
              label={f ? nameOf(f) : "Top level"}
              hint={folderOf(f) || undefined}
              onClick={() => {
                if (moving) void notes.rename(moving, joinPath(f, nameOf(moving)));
                setMoving(null);
              }}
            />
          ))
        )}
      </Sheet>

      <TextPromptSheet
        open={!!creating}
        title={creating ? CREATE[creating.kind].title : ""}
        subtitle={creating?.folder ? `In ${creating.folder}` : undefined}
        placeholder={creating ? CREATE[creating.kind].placeholder : undefined}
        suffix={creating ? CREATE[creating.kind].suffix : undefined}
        confirmLabel="Create"
        onSubmit={(name) => {
          if (creating?.kind === "folder") void notes.createFolder(joinPath(creating.folder, name));
          else if (creating) void notes.createNote(joinPath(creating.folder, asPage(name, creating.kind as "note" | "canvas")));
          setCreating(null);
        }}
        onClose={() => setCreating(null)}
      />

      <TextPromptSheet
        open={!!renaming}
        title={renaming?.isDirectory ? "Rename folder" : "Rename"}
        initialValue={renaming ? (renaming.isDirectory ? nameOf(renaming.path) : titleOf(renaming.path)) : ""}
        suffix={renaming && !renaming.isDirectory && isPage(renaming.path) ? (isCanvas(renaming.path) ? ".canvas" : ".md") : undefined}
        confirmLabel="Rename"
        onSubmit={(name) => {
          if (renaming) void notes.rename(renaming.path, renamedPath(renaming.path, name, renaming.isDirectory));
          setRenaming(null);
        }}
        onClose={() => setRenaming(null)}
      />

      <ConfirmSheet
        open={!!deleting}
        {...question}
        confirmLabel="Delete"
        onConfirm={() => {
          if (deleting) void notes.remove(deleting.path);
          setDeleting(null);
        }}
        onClose={() => setDeleting(null)}
      />
    </>
  );

  return {
    create: (kind: NewKind, folder: string) => setCreating({ kind, folder }),
    rename: setRenaming,
    move: setMoving,
    remove: setDeleting,
    sheets,
  };
}

export type ItemSheets = ReturnType<typeof useItemSheets>;
