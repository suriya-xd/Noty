import { useCallback, useEffect, useRef, useState } from "react";
import { useLatest } from "../lib/useLatest";
import { registerPendingEdits } from "../notes/pendingEdits";
import { CanvasHistory } from "./history";
import { serializeCanvas } from "./parser";
import type { CanvasData } from "./types";

const SAVE_DELAY_MS = 500;

type Change = (board: CanvasData) => CanvasData;

/** The board being edited: what is on it, undo and redo, and saving it a moment after each change. */
export function useBoard(filePath: string, initial: CanvasData, onSave: (filePath: string, content: string) => Promise<void>) {
  const [board, setBoard] = useState(initial);
  const [history] = useState(() => new CanvasHistory());
  // Ahead of the next render, so changes made in one go build on each other.
  const current = useRef(initial);
  /** How the board was before the drag or resize under way. */
  const beforeGesture = useRef<CanvasData | null>(null);

  const saveLatest = useLatest(onSave);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = useCallback(async () => {
    if (timer.current === undefined) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    await saveLatest.current(filePath, serializeCanvas(current.current));
  }, [filePath, saveLatest]);
  useEffect(() => {
    const unregister = registerPendingEdits(flush);
    return () => {
      unregister();
      void flush();
    };
  }, [flush]);

  /** Draws the board, with what can be undone and redone now. */
  const show = (next: CanvasData) => {
    current.current = next;
    setBoard(next);
  };
  const scheduleSave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };
  /** Makes what changed since `before` one step to undo, and saves it. */
  const record = (before: CanvasData) => {
    if (serializeCanvas(before) === serializeCanvas(current.current)) return;
    history.push(before);
    show({ ...current.current });
    scheduleSave();
  };
  const endGesture = () => {
    const before = beforeGesture.current;
    beforeGesture.current = null;
    if (before) record(before);
  };
  const travel = (to: CanvasData | null) => {
    if (!to) return;
    show(to);
    scheduleSave();
  };

  return {
    board,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    change: (change: Change) => {
      endGesture();
      const before = current.current;
      show(change(before));
      record(before);
    },
    /** A step of a drag or resize: shown at once, but saved and undoable only as a whole. */
    preview: (change: Change) => {
      beforeGesture.current ??= current.current;
      show(change(current.current));
    },
    endGesture,
    undo: () => {
      endGesture();
      travel(history.undo(current.current));
    },
    redo: () => {
      endGesture();
      travel(history.redo(current.current));
    },
  };
}
