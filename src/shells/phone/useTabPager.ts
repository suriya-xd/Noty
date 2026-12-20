import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { canScrollToward, reducedMotion, shouldCommit, useSwipe } from "../../ui/touch/gestures";

interface TabPagerOptions {
  count: number;
  /** The tab that is showing. */
  index: number;
  onChange: (index: number) => void;
  enabled: boolean;
  /** Whether a rightwards swipe may go to the tab before this one. */
  allowBack: boolean;
  /** Changes when the dock is drawn anew: turned into the rail, or back after a search. */
  layoutKey: string;
}

/**
 * Tabs side by side: a sideways swipe on the page drags them along with the finger, and the dock's
 * highlight follows the same position as a drop of liquid. Its leading edge runs ahead and its
 * trailing edge lags, so it stretches (and thins) between two tabs and gathers itself again when it
 * lands, with a small wobble. Everything is driven from one number, `pos` (the tab's index, with
 * fractions in between), written straight to the elements' styles each frame, so it keeps up with
 * the finger.
 */
export function useTabPager({ count, index, onChange, enabled, allowBack, layoutKey }: TabPagerOptions) {
  const mainRef = useRef<HTMLElement>(null);
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const last = count - 1;
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabDrag = useRef<{ id: number; x0: number; moved: boolean } | null>(null);
  const pos = useRef(index);
  const motion = useRef<{ raf: number; target: number } | null>(null);
  /** A swipe in progress: where it started. */
  const swipeFrom = useRef<number | null>(null);

  /** Draws the pages and the dock's highlight for a position. */
  const draw = useCallback((p: number) => {
    const resting = motion.current === null && swipeFrom.current === null && tabDrag.current?.moved !== true;
    paneRefs.current.forEach((pane, i) => {
      if (!pane) return;
      // At rest the showing page has no transform, so `fixed` things inside it sit on the screen.
      pane.style.transform = resting && i === Math.round(p) ? "none" : `translate3d(${(i - p) * 100}%, 0, 0)`;
      // Pages more than a page away can't be seen.
      pane.style.visibility = Math.abs(i - p) < 1 ? "visible" : "hidden";
    });

    const blob = indicatorRef.current;
    const group = tabsRef.current;
    if (!blob || !group) return;
    // Along the dock, or down the rail when the phone is on its side.
    const vertical = group.dataset.axis === "y";
    const w = ((vertical ? group.clientHeight : group.clientWidth) - 8) / count;
    let left: number;
    let right: number;
    if (p <= 0 || p >= last) {
      // Pulled past the first or last tab: the drop presses against the end and flattens.
      const over = p <= 0 ? -p : p - last;
      const squeeze = Math.min(0.3, over * 0.6);
      const anchor = p <= 0 ? 0 : last;
      left = anchor + (p <= 0 ? 0 : squeeze);
      right = anchor + 1 - (p <= 0 ? squeeze : 0);
    } else {
      // Between two tabs: the edge ahead leads, the edge behind lags, most of all half-way.
      const i0 = Math.floor(p);
      const f = p - i0;
      const pull = 0.9 * f * (1 - f);
      left = i0 + f - pull;
      right = i0 + f + 1 + pull;
    }
    const stretch = right - left - 1;
    const thin = 1 - Math.abs(stretch) * 0.28;
    if (vertical) {
      blob.style.width = "";
      blob.style.height = `${(right - left) * w}px`;
      blob.style.transform = `translate3d(0, ${left * w}px, 0) scaleX(${thin})`;
    } else {
      blob.style.height = "";
      blob.style.width = `${(right - left) * w}px`;
      blob.style.transform = `translate3d(${left * w}px, 0, 0) scaleY(${thin})`;
    }
  }, [last]);

  /** A little wobble as the drop settles on a tab. */
  const wobble = () => {
    const blob = indicatorRef.current;
    if (!blob || reducedMotion() || typeof blob.animate !== "function") return;
    const vertical = tabsRef.current?.dataset.axis === "y";
    const k = (a: number, b: number) => ({ scale: vertical ? `${b} ${a}` : `${a} ${b}` });
    blob.animate(
      [k(1, 1), k(1.08, 0.9), k(0.97, 1.04), k(1.01, 0.99), k(1, 1)],
      { duration: 460, easing: "ease-out" }
    );
  };

  /** Moves to a tab from wherever things are now; `ms` shorter after a fast throw. */
  const glideTo = useCallback(
    (target: number, ms?: number) => {
      if (motion.current?.target === target) return;
      if (motion.current) cancelAnimationFrame(motion.current.raf);
      const from = pos.current;
      if (reducedMotion() || Math.abs(from - target) < 0.001) {
        motion.current = null;
        pos.current = target;
        draw(target);
        return;
      }
      const duration = ms ?? Math.min(520, 340 + 90 * Math.abs(target - from));
      const t0 = performance.now();
      // Matches SETTLE_EASE: quick to answer, soft to land.
      const ease = (t: number) => 1 - Math.pow(1 - t, 4);
      const step = (now: number) => {
        const t = Math.min(1, (now - t0) / duration);
        pos.current = from + (target - from) * ease(t);
        if (t < 1) {
          motion.current = { raf: requestAnimationFrame(step), target };
          draw(pos.current);
        } else {
          motion.current = null;
          pos.current = target;
          draw(target);
          wobble();
        }
      };
      motion.current = { raf: requestAnimationFrame(step), target };
    },
    [draw]
  );

  useLayoutEffect(() => {
    if (swipeFrom.current !== null || tabDrag.current?.moved) return;
    glideTo(index);
  }, [index, glideTo]);

  // First frame in place, and again whenever the dock changes size or turns into the rail
  // (rotation, split screen, the dock coming back after a search).
  useLayoutEffect(() => {
    draw(pos.current);
    const group = tabsRef.current;
    if (!group || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => draw(pos.current));
    ro.observe(group);
    return () => ro.disconnect();
  }, [draw, layoutKey]);
  useEffect(() => () => {
    if (motion.current) cancelAnimationFrame(motion.current.raf);
  }, []);

  /** A finger pulling past the first or last tab meets resistance. */
  const resist = (p: number) => (p < 0 ? p * 0.3 : p > last ? last + (p - last) * 0.3 : p);

  useSwipe(mainRef, {
    axis: "x",
    bothWays: true,
    enabled,
    blocked: (dx, target, el) => !enabled || (dx > 0 && !allowBack) || canScrollToward(target, el, dx),
    onStart: () => {
      if (motion.current) cancelAnimationFrame(motion.current.raf);
      motion.current = null;
      swipeFrom.current = pos.current;
    },
    onMove: (dx) => {
      const from = swipeFrom.current ?? index;
      const width = mainRef.current?.offsetWidth || window.innerWidth;
      pos.current = resist(from - dx / width);
      draw(pos.current);
    },
    onEnd: (dx, v) => {
      const from = Math.round(swipeFrom.current ?? index);
      swipeFrom.current = null;
      const width = mainRef.current?.offsetWidth || window.innerWidth;
      const dir = dx < 0 ? 1 : -1;
      const next = Math.max(0, Math.min(last, from + dir));
      const commit = next !== from && shouldCommit(Math.abs(dx), width, v * -dir);
      const target = commit ? next : from;
      const remaining = Math.abs(target - pos.current) * width;
      const speed = Math.abs(v);
      glideTo(target, speed > 0.2 ? Math.max(220, Math.min(420, remaining / speed + 120)) : undefined);
      if (target !== index) onChange(target);
    },
  });

  /** The highlight slides along with a finger dragged across the tabs, and the pages with it. */
  const tabPointer = {
    onPointerDown: (e: ReactPointerEvent) => {
      tabDrag.current = { id: e.pointerId, x0: tabsRef.current?.dataset.axis === "y" ? e.clientY : e.clientX, moved: false };
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const d = tabDrag.current;
      const group = tabsRef.current;
      if (!d || d.id !== e.pointerId || !group) return;
      const vertical = group.dataset.axis === "y";
      if (!d.moved && Math.abs((vertical ? e.clientY : e.clientX) - d.x0) < 8) return;
      if (!d.moved) {
        d.moved = true;
        group.setPointerCapture(e.pointerId);
        if (motion.current) cancelAnimationFrame(motion.current.raf);
        motion.current = null;
      }
      const rect = group.getBoundingClientRect();
      const w = ((vertical ? rect.height : rect.width) - 8) / count;
      const along = vertical ? e.clientY - rect.top : e.clientX - rect.left;
      pos.current = Math.max(0, Math.min(last, (along - 4 - w / 2) / w));
      draw(pos.current);
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const d = tabDrag.current;
      tabDrag.current = null;
      if (!d || !d.moved) return;
      const target = Math.round(pos.current);
      glideTo(target);
      // The pointer was captured, so no click follows: act here.
      if (target !== index) onChange(target);
      e.preventDefault();
    },
    onPointerCancel: () => {
      tabDrag.current = null;
      glideTo(index);
    },
  };

  return { mainRef, paneRefs, indicatorRef, tabsRef, tabPointer };
}

export type TabPager = ReturnType<typeof useTabPager>;
