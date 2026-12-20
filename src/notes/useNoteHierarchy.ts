import { useDeferredValue, useMemo } from "react";
import type { VaultEntry } from "../platform/types";
import { linkIndex } from "./links/linkIndex";
import { useLinkIndex } from "./links/useLinkIndex";
import { buildNoteHierarchy } from "./noteHierarchy";
import type { NoteHierarchy } from "./noteHierarchy";
import { isPage } from "./paths";

/** The hierarchy as the links index has it now. */
export const forwardLinkHierarchy = (entries: VaultEntry[]): NoteHierarchy =>
  buildNoteHierarchy(
    entries.filter((e) => !e.is_directory && isPage(e.path)).map((e) => e.path),
    (path) => linkIndex.linksFrom(path).map((link) => link.target)
  );

/** The notes hierarchy for the listed files, rebuilt as links change. */
export function useNoteHierarchy(entries: VaultEntry[]): NoteHierarchy {
  // Deferred: typing a link in the editor comes before redrawing the list.
  const version = useDeferredValue(useLinkIndex().version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => forwardLinkHierarchy(entries), [entries, version]);
}
