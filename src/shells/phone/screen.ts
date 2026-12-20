import { useEffect, useState } from "react";

/**
 * How much of the page the on-screen keyboard covers, for browsers that draw the keyboard over
 * the page instead of making the page shorter. (The Android app makes the page shorter itself,
 * see MainActivity.kt, so there this stays 0.) Pinch-zooming also shrinks the visible area, so
 * it's ignored while zoomed.
 */
export function useKeyboardOverlap(): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const covered = window.innerHeight - vv.height - vv.offsetTop;
      setOverlap(Math.abs(vv.scale - 1) < 0.01 && covered > 60 ? Math.round(covered) : 0);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return overlap;
}

/**
 * Whether the phone is on its side, and whether it's short on height too (sideways with the
 * keyboard up), when the note screen keeps only the page and the formatting bar.
 */
export function useLandscape(): { landscape: boolean; cramped: boolean } {
  const read = () => {
    if (typeof window === "undefined") return { landscape: false, cramped: false };
    const landscape = !!window.matchMedia?.("(orientation: landscape)").matches;
    const height = window.visualViewport?.height ?? window.innerHeight;
    return { landscape, cramped: landscape && height < 300 };
  };
  const [state, setState] = useState(read);
  useEffect(() => {
    const update = () =>
      setState((prev) => {
        const next = read();
        return next.landscape === prev.landscape && next.cramped === prev.cramped ? prev : next;
      });
    const mq = window.matchMedia?.("(orientation: landscape)");
    mq?.addEventListener?.("change", update);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    return () => {
      mq?.removeEventListener?.("change", update);
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, []);
  return state;
}
