/**
 * Editors write to disk a moment after typing stops. Each open editor registers how to write what
 * is pending right now, so a save or sync always starts from what is on screen.
 */
type Flush = () => Promise<void> | void;

const flushers = new Set<Flush>();

export function registerPendingEdits(flush: Flush): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

export async function flushPendingEdits(): Promise<void> {
  await Promise.all([...flushers].map((flush) => flush()));
}

/**
 * Runs something that typing must not get in the way of: what is typed is written first, and
 * nothing more can be typed until it is done, so no autosave lands in the middle of it.
 */
export async function pausingEdits<T>(run: () => Promise<T>): Promise<T> {
  const root = document.getElementById("root");
  root?.setAttribute("inert", "");
  try {
    await flushPendingEdits();
    return await run();
  } finally {
    root?.removeAttribute("inert");
  }
}
