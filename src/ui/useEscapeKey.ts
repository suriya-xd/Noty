import { useEffect } from "react";
import { useLatest } from "../lib/useLatest";

/** What Escape closes, the newest layer last. */
const layers: (() => void)[] = [];

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  e.preventDefault();
  layers[layers.length - 1]();
}

/** Calls `onEscape` when Escape is pressed, while `active` and nothing that opened later is. */
export function useEscapeKey(active: boolean, onEscape: () => void): void {
  const latest = useLatest(onEscape);
  useEffect(() => {
    if (!active) return;
    const layer = () => latest.current();
    if (layers.push(layer) === 1) window.addEventListener("keydown", onKey);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      if (layers.length === 0) window.removeEventListener("keydown", onKey);
    };
  }, [active, latest]);
}
