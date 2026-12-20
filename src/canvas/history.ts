import type { CanvasData } from "./types";

const MAX_STEPS = 50;

/** The boards to go back and forward to. */
export class CanvasHistory {
  private past: CanvasData[] = [];
  private future: CanvasData[] = [];

  /** Records how the board was before a change. */
  push(before: CanvasData): void {
    this.past.push(before);
    if (this.past.length > MAX_STEPS) this.past.shift();
    this.future = [];
  }

  undo(current: CanvasData): CanvasData | null {
    const previous = this.past.pop();
    if (!previous) return null;
    this.future.push(current);
    return previous;
  }

  redo(current: CanvasData): CanvasData | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(current);
    return next;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }
}
