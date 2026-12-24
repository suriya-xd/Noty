import { useDeferredValue, useMemo, useSyncExternalStore } from "react";
import type { VaultEntry } from "../../platform/types";
import { nameOf } from "../paths";
import type { OpenFileOptions } from "../useNotes";
import { noteIndex } from "./noteIndex";
import type { NoteHit } from "./noteIndex";

const MAX_FOLDERS = 6;

/** How to open what was found: at the match, unless only the name or folder matched. */
export const openOptions = (hit: NoteHit, query: string): OpenFileOptions => (hit.passage ? { find: query.trim() } : {});

/** What the notes search finds among the listed notes and folders, best first. */
export function useSearch(query: string, listed: VaultEntry[]): { folders: string[]; notes: NoteHit[] } {
  const version = useSyncExternalStore(noteIndex.subscribe, () => noteIndex.version);
  const wanted = useDeferredValue(query);
  return useMemo(() => {
    const typed = wanted.trim().toLowerCase();
    if (!typed) return { folders: [], notes: [] };
    const files = new Set(listed.filter((f) => !f.is_directory).map((f) => f.path));
    return {
      folders: listed
        .filter((f) => f.is_directory && nameOf(f.path).toLowerCase().includes(typed))
        .map((f) => f.path)
        .sort((a, b) => a.localeCompare(b))
        .slice(0, MAX_FOLDERS),
      notes: noteIndex.search(wanted).filter((hit) => files.has(hit.path)),
    };
    // `version`: the index changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, listed, version]);
}
