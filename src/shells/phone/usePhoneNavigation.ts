import { useCallback, useEffect, useRef, useState } from "react";
import { folderOf, joinPath } from "../../notes/paths";
import { recordOpened } from "../../notes/quickAccess";
import type { Notes, OpenFileOptions } from "../../notes/useNotes";
import { goBack, pushBackEntry, useBackLayer, useBackNavigation } from "../../platform/backNavigation";

export type Tab = "dashboard" | "notes" | "inbox";

/**
 * A page of the notes shelf: a folder's contents, or the notes a note links to (`chain`: the notes
 * above it on the way there, so a loop of links doesn't go round forever).
 */
export type Level = { kind: "folder"; path: string } | { kind: "links"; path: string; chain: string[] };

export const levelKey = (l: Level) => (l.kind === "folder" ? `f:${l.path}` : `l:${[...l.chain, l.path].join(">")}`);

/** The pages from the top of the shelf down to a folder. */
function chainTo(folder: string): Level[] {
  const levels: Level[] = [{ kind: "folder", path: "" }];
  let path = "";
  for (const part of folder ? folder.split("/") : []) {
    path = joinPath(path, part);
    levels.push({ kind: "folder", path });
  }
  return levels;
}

/** Releases (takes off the history) every Back entry in a trail. */
function releaseAll(trail: { current: (() => void)[] }) {
  const releases = trail.current;
  trail.current = [];
  releases.forEach((release) => release());
}

/**
 * Where the user is on the phone: the tab, the page of the notes shelf, and the open note. Android's
 * Back returns to the previously visited one instead of closing the app (platform/backNavigation),
 * so each keeps a trail of where the user came from.
 */
export function usePhoneNavigation(notes: Notes) {
  const { listed, openPath, openPathRef, openNote, closeNote } = notes;
  const [tab, setTabState] = useState<Tab>("dashboard");
  const [query, setQuery] = useState("");
  useBackNavigation();
  const tabTrail = useRef<(() => void)[]>([]);
  const noteTrail = useRef<(() => void)[]>([]);
  const levelTrail = useRef<(() => void)[]>([]);

  /** Shows a tab. Back returns to the tab before; the dashboard is home, so going there clears that trail. */
  const setTab = (next: Tab) => {
    if (next === tab) return;
    if (next === "dashboard") {
      releaseAll(tabTrail);
    } else {
      const previous = tab;
      const release: () => void = pushBackEntry(() => {
        tabTrail.current = tabTrail.current.filter((r) => r !== release);
        setTabState(previous);
      });
      tabTrail.current.push(release);
    }
    setTabState(next);
  };

  // Back from a note: to the note it was opened from (by a link), else to the page underneath.
  const openFile = useCallback(
    (path: string, options?: OpenFileOptions) => {
      const previous = openPathRef.current;
      if (previous && path !== previous) {
        const release: () => void = pushBackEntry(() => {
          noteTrail.current = noteTrail.current.filter((r) => r !== release);
          void openNote(previous);
        });
        noteTrail.current.push(release);
      }
      void openNote(path, options);
    },
    [openNote, openPathRef]
  );
  useBackLayer(!!openPath, closeNote);
  useEffect(() => {
    if (!openPath) releaseAll(noteTrail);
  }, [openPath]);
  /** The editor's back arrow does what the device's Back does. */
  const leaveNote = () => {
    if (!goBack()) closeNote();
  };

  const [levels, setLevels] = useState<Level[]>(() => chainTo(""));
  const top = levels[levels.length - 1];
  const goToFolder = (path: string) => setLevels(chainTo(path));

  // Back steps down the shelf one page at a time while the Notes tab is showing.
  useEffect(() => {
    if (tab !== "notes") {
      releaseAll(levelTrail);
      return;
    }
    const wanted = levels.length - 1;
    while (levelTrail.current.length > wanted) levelTrail.current.pop()?.();
    while (levelTrail.current.length < wanted) {
      const release: () => void = pushBackEntry(() => {
        levelTrail.current = levelTrail.current.filter((r) => r !== release);
        setLevels((prev) => prev.slice(0, -1));
      });
      levelTrail.current.push(release);
    }
  }, [tab, levels.length]);

  // If a page's folder or note goes away (deleted, renamed), the shelf steps back to one that exists.
  useEffect(() => {
    if (listed.length === 0) return; // still loading, or an empty workspace
    const firstGone = levels.findIndex((l) => l.path !== "" && !listed.some((f) => f.path === l.path));
    if (firstGone > 0) setLevels((prev) => prev.slice(0, firstGone));
  }, [listed, levels]);

  return {
    tab,
    setTab,
    query,
    setQuery,
    levels,
    /** The folder the shelf is showing (for a page of links: the folder of the note). */
    shelfFolder: top.kind === "folder" ? top.path : folderOf(top.path),
    goToFolder,
    pushLevel: (level: Level) => {
      if (level.kind === "folder") recordOpened(level.path, true);
      setLevels((prev) => [...prev, level]);
    },
    popTo: (index: number) => setLevels((prev) => prev.slice(0, Math.max(1, index + 1))),
    /** Shows a folder on the shelf, from anywhere. */
    openFolder: (path: string) => {
      recordOpened(path, true);
      goToFolder(path);
      setQuery("");
      setTab("notes");
    },
    openFile,
    leaveNote,
  };
}

export type PhoneNavigation = ReturnType<typeof usePhoneNavigation>;
