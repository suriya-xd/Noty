import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { VaultEntry } from "../../platform/types";
import { nameOf } from "../paths";
import type { OpenFileOptions } from "../useNotes";
import { noteIndex } from "./noteIndex";
import type { NoteHit } from "./noteIndex";

const MAX_FOLDERS = 6;
/** Results already shown follow the notes once typing pauses for this long. A new query never waits. */
const REFRESH_DELAY_MS = 400;

/** How to open what was found: at the match, unless only the name or folder matched. */
export const openOptions = (hit: NoteHit, query: string): OpenFileOptions => (hit.passage ? { find: query.trim() } : {});

/**
 * What the notes search finds among the listed notes and folders, best first. `hidden`: the results
 * are covered by a note, so they are only brought up to date once they show again.
 */
export function useSearch(query: string, listed: VaultEntry[], hidden = false): { folders: string[]; notes: NoteHit[] } {
  const [version, setVersion] = useState(noteIndex.version);
  useEffect(() => {
    if (hidden) return;
    const refresh = () => setVersion(noteIndex.version);
    refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = noteIndex.subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(refresh, REFRESH_DELAY_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [hidden]);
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
