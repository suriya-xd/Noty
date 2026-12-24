import { useEffect } from "react";
import { useLatest } from "../lib/useLatest";

/** What Escape closes, the newest layer last. A dialog covers the page; the find bar is part of it. */
const layers: { close: () => void; isDialog: boolean }[] = [];

/** Whether a dialog covers the page, so the page's own shortcuts should wait. */
export const isDialogOpen = (): boolean => layers.some((l) => l.isDialog);

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  e.preventDefault();
  layers[layers.length - 1].close();
}

/** Calls `onEscape` when Escape is pressed, while `active` and nothing that opened later is. */
export function useEscapeKey(active: boolean, onEscape: () => void, isDialog = true): void {
  const latest = useLatest(onEscape);
  useEffect(() => {
    if (!active) return;
    const layer = { close: () => latest.current(), isDialog };
    if (layers.push(layer) === 1) window.addEventListener("keydown", onKey);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      if (layers.length === 0) window.removeEventListener("keydown", onKey);
    };
  }, [active, latest, isDialog]);
}
