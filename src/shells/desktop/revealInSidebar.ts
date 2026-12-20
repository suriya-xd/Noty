const listeners = new Set<(path: string) => void>();

/** Asks the sidebar to open a folder and scroll to it. */
export function revealInSidebar(path: string) {
  listeners.forEach((listener) => listener(path));
}

export function onRevealInSidebar(listener: (path: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
