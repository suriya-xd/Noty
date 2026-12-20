/** 0-based line numbers, both included. */
export interface LineRange {
  from: number;
  to: number;
}

// With more backticks further on, as in ```this```, it is code within the line.
const FENCE = /^\s*(`{3,}(?!.*`)|~{3,})/;

export const isFence = (line: string): boolean => FENCE.test(line);

/**
 * The fenced code blocks in a note's lines. One is closed by at least as many marks as opened it, or
 * else runs to the end.
 */
export function findFences(lines: readonly string[]): LineRange[] {
  const fences: LineRange[] = [];
  let open: { from: number; marker: string } | null = null;
  lines.forEach((line, i) => {
    const marker = FENCE.exec(line)?.[1];
    if (!marker) return;
    if (!open) open = { from: i, marker };
    else if (marker.startsWith(open.marker)) {
      fences.push({ from: open.from, to: i });
      open = null;
    }
  });
  const unclosed = open as { from: number } | null;
  if (unclosed) fences.push({ from: unclosed.from, to: lines.length - 1 });
  return fences;
}
