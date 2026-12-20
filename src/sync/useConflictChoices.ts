import { useState } from "react";
import type { ConflictFile, ConflictResolution } from "../platform/types";

export type Side = "local" | "remote";

const textOf = (file: ConflictFile, side: Side) => (side === "local" ? file.local_content : file.remote_content);

const keep = (file: ConflictFile, side: Side): ConflictResolution => ({
  path: file.path,
  resolution_type: side,
  custom_content: textOf(file, side),
});

/** What to show for one device's version. */
export const versionText = (file: ConflictFile, side: Side): string => {
  if (side === "local" ? file.local_deleted : file.remote_deleted) {
    return side === "local" ? "(deleted on this device)" : "(deleted on the other device)";
  }
  return textOf(file, side);
};

/**
 * The version picked for each conflicting note, as both version choosers do it. Nothing is chosen
 * for the user: each note needs one picked (or written) before the result can be applied.
 */
export function useConflictChoices(conflicts: ConflictFile[]) {
  const [choices, setChoices] = useState<ReadonlyMap<string, ConflictResolution>>(new Map());
  const set = (choice: ConflictResolution) => setChoices((prev) => new Map(prev).set(choice.path, choice));
  return {
    choices,
    left: conflicts.filter((f) => !choices.has(f.path)).length,
    choose: (file: ConflictFile, side: Side) => set(keep(file, side)),
    chooseAll: (side: Side) => setChoices(new Map(conflicts.map((f) => [f.path, keep(f, side)]))),
    /** The user wrote the final text. */
    write: (path: string, text: string) => set({ path, resolution_type: "custom", custom_content: text }),
  };
}
