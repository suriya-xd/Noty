import { useCallback, useEffect, useMemo, useState } from "react";
import { forwardLinkHierarchy } from "../notes/useNoteHierarchy";
import type { Notes } from "../notes/useNotes";
import { NoeticBridge } from "../platform/noeticBridge";
import { formatRoughContent, newRoughNote, parseRoughNote, serializeRoughNote } from "./roughNotes";
import type { FilingChoice, FilingIO, RoughNote } from "./roughNotes";
import { suggestionsFrom } from "./roughSuggestions";
import type { Suggestion } from "./roughSuggestions";

/**
 * The open workspace's inbox of rough notes (local only, never synced), and where to file them.
 *
 * @param syncsFinished counts syncs: one deletes filed rough notes whose changes it uploaded, and
 *   may bring in notes that can be suggested
 */
export function useRoughNotes({ vaultPath, workspace, filesRef, saves, changeOnDisk }: Notes, syncsFinished: number) {
  const [list, setList] = useState<RoughNote[]>([]);

  const refresh = useCallback(async () => {
    if (!vaultPath) return;
    try {
      const inbox = await NoeticBridge.listRoughNotes(vaultPath, workspace);
      setList(inbox.map((f) => parseRoughNote(f.path, f.content, f.modified_ms)));
    } catch (err) {
      console.error("Failed to read the rough notes inbox:", err);
    }
  }, [vaultPath, workspace]);
  useEffect(() => void refresh(), [refresh, syncsFinished]);

  const io = useMemo<FilingIO>(
    () => ({
      read: async (path) => (filesRef.current.some((f) => f.path === path) ? NoeticBridge.readFile(vaultPath, path) : null),
      write: (path, text) => NoeticBridge.writeFile(vaultPath, path, text),
      remove: (path) => NoeticBridge.deleteFile(vaultPath, path),
    }),
    [vaultPath, filesRef]
  );

  // Suggestions come from an embedding model in the app (not in a plain browser). Its index is
  // brought up to date some time after the notes change, so filing finds it ready.
  const [canSuggest, setCanSuggest] = useState(false);
  useEffect(() => void NoeticBridge.suggestionsAvailable().then(setCanSuggest), []);
  useEffect(() => {
    if (!canSuggest || !vaultPath) return;
    const timer = setTimeout(() => {
      NoeticBridge.refreshNoteIndex(vaultPath, workspace).catch((err) => console.warn("Suggestions index:", err));
    }, 5000);
    return () => clearTimeout(timer);
  }, [canSuggest, vaultPath, workspace, saves, syncsFinished]);

  const suggest = useCallback(
    async (text: string, onProgress: (p: { done: number; total: number }) => void): Promise<Suggestion[]> => {
      const poll = setInterval(() => {
        NoeticBridge.indexProgress()
          .then((p) => p && onProgress(p))
          .catch(() => {});
      }, 400);
      try {
        const scores = await NoeticBridge.scoreNotes(vaultPath, workspace, formatRoughContent(text));
        const { children } = forwardLinkHierarchy(filesRef.current);
        return suggestionsFrom(new Map(scores.map((s) => [s.path, s.score])), children);
      } finally {
        clearInterval(poll);
      }
    },
    [vaultPath, workspace, filesRef]
  );

  const remember = useCallback(
    (text: string, choice: FilingChoice) => {
      if (!canSuggest) return;
      const chosen = choice.action === "append" ? choice.target : choice.action === "link" ? choice.parent : "";
      NoeticBridge.logFilingChoice(workspace, formatRoughContent(text), chosen, choice.action).catch(() => {});
    },
    [canSuggest, workspace]
  );

  return {
    workspace,
    list,
    pendingCount: list.filter((n) => n.status === "pending").length,
    refresh,
    io,
    /** Runs a change to notes on disk: pending typing is saved first and everything refreshed after. */
    change: <T>(run: () => Promise<T>) => changeOnDisk(true, run),
    /** Adds texts from outside to the inbox, in order. */
    add: async (texts: string[]) => {
      const start = Date.now();
      for (const [i, text] of texts.entries()) {
        const note = newRoughNote(workspace, new Date(start + i), text);
        await io.write(note.path, serializeRoughNote(note));
      }
      await refresh();
    },
    /** Suggests notes for a rough note; missing where suggestions aren't available. */
    suggest: canSuggest ? suggest : undefined,
    /** Remembers where a rough note was filed, so later suggestions can learn from it. */
    remember,
  };
}

export type RoughNotes = ReturnType<typeof useRoughNotes>;
