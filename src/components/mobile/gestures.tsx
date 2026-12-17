import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, FC, ReactNode, RefObject } from "react";

/**
 * Motion for the phone layout: things move with the finger and settle from wherever it let go.
 *
 * Nothing fades. A screen or sheet is a physical page: it slides in from the edge it can be swiped
 * back to, follows the finger while dragged, and on release either finishes the move or springs
 * back, depending on how far and how fast it was thrown. Moves are written straight to the
 * element's style (no React render per frame), so they keep up with the finger.
 */

/** Easing for every settle: quick to answer, soft to land. Matches --m-settle in index.css. */
export const SETTLE_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SETTLE_MS = 340;

export const reducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Eases an element's style to new values and resolves when it lands. With reduced motion it jumps.
 * `ms` can be shortened when a throw is already fast.
 */
export function settle(
  el: HTMLElement | null,
  style: Partial<Pick<CSSStyleDeclaration, "transform" | "opacity">>,
  ms = SETTLE_MS
): Promise<void> {
  if (!el) return Promise.resolve();
  const duration = reducedMotion() ? 0 : ms;
  el.style.transition = duration ? `transform ${duration}ms ${SETTLE_EASE}, opacity ${duration}ms ${SETTLE_EASE}` : "none";
  Object.assign(el.style, style);
  if (!duration) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeEventListener("transitionend", onEnd);
      resolve();
    };
    const onEnd = (e: TransitionEvent) => {
      if (e.target === el && e.propertyName === "transform") finish();
    };
    el.addEventListener("transitionend", onEnd);
    // transitionend doesn't fire when nothing changed or the element left the page.
    setTimeout(finish, duration + 60);
  });
}

/** Puts an element somewhere at once (while the finger moves it). */
export function place(el: HTMLElement | null, style: Partial<Pick<CSSStyleDeclaration, "transform" | "opacity">>) {
  if (!el) return;
  el.style.transition = "none";
  Object.assign(el.style, style);
}

/** A swipe that ends here counts as finished when it went this far... */
const COMMIT_FRACTION = 0.35;
/** ...or was thrown at least this fast (px per ms). */
const COMMIT_VELOCITY = 0.45;
/** Movement before a touch is read as a swipe or a scroll. */
const LOCK_PX = 8;

export const shouldCommit = (distance: number, size: number, velocity: number) =>
  velocity > COMMIT_VELOCITY || (distance > size * COMMIT_FRACTION && velocity > -COMMIT_VELOCITY / 2);

/** How long a settle should take after a throw: faster throws land sooner. */
export const settleMs = (remaining: number, velocity: number) =>
  velocity > 0.2 ? Math.max(160, Math.min(SETTLE_MS, remaining / velocity)) : SETTLE_MS;

/** Swallows the click that a browser fires at the end of a swipe, so the row under it doesn't open. */
function swallowNextClick() {
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 400);
}

/** True when the touch starts inside something that scrolls sideways itself (a wide table, code). */
export function inSidewaysScroller(target: EventTarget | null, stopAt: HTMLElement): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== stopAt) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1) {
      const ox = getComputedStyle(el).overflowX;
      if ((ox === "auto" || ox === "scroll") && el.scrollLeft > 0) return true;
    }
    el = el.parentElement;
  }
  return false;
}

/** True when the touch starts inside a scroller that isn't at its top (so pulling down should scroll it). */
export function inScrolledDown(target: EventTarget | null, stopAt: HTMLElement): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== stopAt) {
    if (el instanceof HTMLElement && el.scrollTop > 0) return true;
    el = el.parentElement;
  }
  return false;
}

export interface SwipeOptions {
  /** "x": rightwards; "y": downwards. Only that direction drives the swipe. */
  axis: "x" | "y";
  enabled?: boolean;
  /** Whether a touch that starts here may become this swipe. */
  accept?: (e: TouchEvent, el: HTMLElement) => boolean;
  /**
   * Asked again when the finger has moved far enough to decide: something else may have taken the
   * touch meanwhile (a row picked up by holding it, text being selected).
   */
  blocked?: () => boolean;
  onStart?: () => void;
  /** How far the finger has gone in the swipe's direction (never below 0). */
  onMove: (distance: number) => void;
  /** The finger let go; velocity in px/ms, positive onwards. */
  onEnd: (distance: number, velocity: number) => void;
}

/**
 * Follows a one-finger swipe in one direction on an element. The first few pixels decide: mostly
 * along the axis and onwards makes it this swipe (and stops the page scrolling); anything else is
 * left to the browser.
 */
export function useSwipe(ref: RefObject<HTMLElement | null>, options: SwipeOptions) {
  const opts = useRef(options);
  opts.current = options;
  const enabled = options.enabled ?? true;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let start: { x: number; y: number } | null = null;
    let state: "idle" | "deciding" | "active" = "idle";
    let last = { d: 0, t: 0 };
    let velocity = 0;

    const reset = () => {
      state = "idle";
      start = null;
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        if (state === "active") opts.current.onEnd(last.d, 0);
        reset();
        return;
      }
      if (opts.current.accept && !opts.current.accept(e, el)) {
        reset();
        return;
      }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      state = "deciding";
    };
    const onTouchMove = (e: TouchEvent) => {
      if (state === "idle" || !start) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const along = opts.current.axis === "x" ? dx : dy;
      const across = opts.current.axis === "x" ? dy : dx;
      if (state === "deciding") {
        const onwards = along > 0 && Math.abs(along) > Math.abs(across);
        // Hold the browser back while it's still undecided, or it starts scrolling first.
        if (onwards && e.cancelable) e.preventDefault();
        if (Math.abs(along) < LOCK_PX && Math.abs(across) < LOCK_PX) return;
        if (!(onwards && Math.abs(along) > Math.abs(across) * 1.2) || opts.current.blocked?.()) {
          reset();
          return;
        }
        state = "active";
        last = { d: along, t: e.timeStamp };
        velocity = 0;
        opts.current.onStart?.();
      }
      if (e.cancelable) e.preventDefault();
      const d = Math.max(0, along);
      const dt = e.timeStamp - last.t;
      if (dt > 0) velocity = 0.7 * ((d - last.d) / dt) + 0.3 * velocity;
      last = { d, t: e.timeStamp };
      opts.current.onMove(d);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (state === "active") {
        // A pause before letting go means no throw.
        const v = e.timeStamp - last.t > 80 ? 0 : velocity;
        swallowNextClick();
        opts.current.onEnd(last.d, v);
      }
      reset();
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [ref, enabled]);
}

/** True when the touch starts inside something that can still scroll sideways the way the finger goes. */
export function canScrollToward(target: EventTarget | null, stopAt: HTMLElement, dx: number): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== stopAt) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === "auto" || ox === "scroll") {
        // A finger going left scrolls the content on to the right, and back.
        if (dx < 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
        if (dx > 0 && el.scrollLeft > 0) return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

export interface PagerSwipeOptions {
  enabled?: boolean;
  /**
   * Whether a swipe that has just shown its direction may move the pages: `dx` is the finger's
   * sideways movement so far (positive: rightwards, so the page on the left comes in).
   */
  allow: (dx: number, target: EventTarget | null) => boolean;
  /** Asked when the swipe would start: something else may have taken the touch meanwhile. */
  blocked?: () => boolean;
  onStart?: () => void;
  /** The finger's sideways movement since the swipe started, either way. */
  onMove: (dx: number) => void;
  /** The finger let go; velocity in px/ms, positive rightwards. */
  onEnd: (dx: number, velocity: number) => void;
}

/**
 * Follows a one-finger sideways swipe either way (for side-by-side pages). As with useSwipe the
 * first few pixels decide: mostly sideways, allowed that way and not taken by anything else makes
 * it this swipe; anything else is left alone. Listens on the element, after its children, so a
 * swipe a child takes (a page stack's swipe back) can be refused through `allow`.
 */
export function usePagerSwipe(ref: RefObject<HTMLElement | null>, options: PagerSwipeOptions) {
  const opts = useRef(options);
  opts.current = options;
  const enabled = options.enabled ?? true;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let start: { x: number; y: number; target: EventTarget | null } | null = null;
    let state: "idle" | "deciding" | "active" = "idle";
    let last = { d: 0, t: 0 };
    let velocity = 0;

    const reset = () => {
      state = "idle";
      start = null;
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        if (state === "active") opts.current.onEnd(last.d, 0);
        reset();
        return;
      }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, target: e.target };
      state = "deciding";
    };
    const onTouchMove = (e: TouchEvent) => {
      if (state === "idle" || !start) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (state === "deciding") {
        if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
        if (
          !(Math.abs(dx) > Math.abs(dy) * 1.2) ||
          canScrollToward(start.target, el, dx) ||
          !opts.current.allow(dx, start.target) ||
          opts.current.blocked?.()
        ) {
          reset();
          return;
        }
        state = "active";
        // Measured from here, so the page doesn't jump by the pixels it took to decide.
        start = { ...start, x: t.clientX };
        last = { d: 0, t: e.timeStamp };
        velocity = 0;
        opts.current.onStart?.();
      }
      if (e.cancelable) e.preventDefault();
      const d = t.clientX - start.x;
      const dt = e.timeStamp - last.t;
      if (dt > 0) velocity = 0.7 * ((d - last.d) / dt) + 0.3 * velocity;
      last = { d, t: e.timeStamp };
      opts.current.onMove(d);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (state === "active") {
        const v = e.timeStamp - last.t > 80 ? 0 : velocity;
        swallowNextClick();
        opts.current.onEnd(last.d, v);
      }
      reset();
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [ref, enabled]);
}

/**
 * Keeps showing the last children while something closes, so a sheet or screen slides away with
 * what it showed instead of emptying first.
 */
export function useKeptWhileClosing<T>(value: T, open: boolean): T {
  const kept = useRef(value);
  if (open) kept.current = value;
  return open ? value : kept.current;
}

/** How far the page underneath a pushed screen sits to the left, as in a stack of pages. */
const UNDER_SHIFT = 0.28;
const UNDER_TRANSFORM = `translateX(${-UNDER_SHIFT * 100}%)`;

interface PushedScreenProps {
  open: boolean;
  /** The finger swiped the screen away (it's already off the screen when this runs). */
  onSwipedBack: () => void;
  /** The page underneath, nudged aside while this screen covers it. */
  underRef?: RefObject<HTMLElement | null>;
  /** Whether a touch starting here may swipe the screen back (default: anywhere). */
  accept?: (e: TouchEvent, el: HTMLElement) => boolean;
  blocked?: () => boolean;
  className?: string;
  style?: CSSProperties;
  label?: string;
  children: ReactNode;
}

/**
 * A screen pushed over the page: slides in from the right, follows a rightward swipe to go back,
 * and slides out when closed any other way (the back arrow, the device's Back).
 */
export const PushedScreen: FC<PushedScreenProps> = ({
  open,
  onSwipedBack,
  underRef,
  accept,
  blocked,
  className = "",
  style,
  label,
  children,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const shadeRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const swipedOut = useRef(false);
  const content = useKeptWhileClosing(children, open);

  const width = () => ref.current?.offsetWidth || window.innerWidth;
  const moveUnder = (progress: number, ms?: number) => {
    // progress 1: this screen fully in, the page underneath pushed aside.
    const under = underRef?.current;
    const transform = progress <= 0 ? "" : `translateX(${-UNDER_SHIFT * progress * 100}%)`;
    const shade = shadeRef.current;
    if (ms === undefined) {
      place(under ?? null, { transform });
      place(shade, { opacity: String(progress * 0.5) });
      return Promise.resolve();
    }
    return Promise.all([settle(under ?? null, { transform }, ms), settle(shade, { opacity: String(progress * 0.5) }, ms)]);
  };

  // A new screen starts off to the right (its style prop); one reopened while leaving turns back
  // from wherever it is.
  useLayoutEffect(() => {
    if (open) {
      if (!mounted) {
        setMounted(true);
        return;
      }
      swipedOut.current = false;
      ref.current?.getBoundingClientRect();
      void settle(ref.current, { transform: "translateX(0)" });
      void moveUnder(1, SETTLE_MS);
      return;
    }
    if (!mounted) return;
    if (swipedOut.current) {
      swipedOut.current = false;
      moveUnder(0);
      setMounted(false);
      return;
    }
    let cancelled = false;
    void Promise.all([settle(ref.current, { transform: "translateX(100%)" }), moveUnder(0, SETTLE_MS)]).then(() => {
      if (!cancelled) setMounted(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mounted]);

  // Leaving the page underneath where it was found.
  useEffect(
    () => () => {
      const under = underRef?.current;
      if (under) {
        under.style.transition = "";
        under.style.transform = "";
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useSwipe(ref, {
    axis: "x",
    enabled: mounted && open,
    accept,
    blocked,
    onMove: (d) => {
      place(ref.current, { transform: `translateX(${d}px)` });
      moveUnder(1 - d / width());
    },
    onEnd: (d, v) => {
      const w = width();
      if (shouldCommit(d, w, v)) {
        const ms = settleMs(w - d, v);
        swipedOut.current = true;
        void Promise.all([settle(ref.current, { transform: "translateX(100%)" }, ms), moveUnder(0, ms)]).then(() => {
          onSwipedBack();
          // Going back can land on another page of the same screen (the note a link was followed
          // from): then the screen stays, and the page it now shows comes forward from underneath.
          setTimeout(() => {
            if (!openRef.current || !swipedOut.current) return;
            swipedOut.current = false;
            place(ref.current, { transform: UNDER_TRANSFORM });
            ref.current?.getBoundingClientRect();
            void settle(ref.current, { transform: "translateX(0)" });
            void moveUnder(1, SETTLE_MS);
          }, 80);
        });
      } else {
        void settle(ref.current, { transform: "translateX(0)" });
        void moveUnder(1, SETTLE_MS);
      }
    },
  });

  if (!mounted) return null;
  return (
    <>
      {/* The page underneath dims as this one covers it, in step with the movement. */}
      <div ref={shadeRef} aria-hidden className="absolute inset-0 z-30 bg-black pointer-events-none" style={{ opacity: 0 }} />
      <div
        ref={ref}
        role={label ? "region" : undefined}
        aria-label={label}
        className={`absolute inset-0 z-30 shadow-[-12px_0_32px_rgba(0,0,0,0.45)] ${className}`}
        style={{ transform: "translateX(100%)", ...style }}
      >
        {content}
      </div>
    </>
  );
};

export interface StackPage {
  key: string;
  node: ReactNode;
}

interface PageStackProps {
  /** Bottom to top; the last one is showing. */
  pages: StackPage[];
  /** The top page was swiped away (it's already off the screen); drop it from `pages`. */
  onSwipedBack: () => void;
  accept?: (e: TouchEvent, el: HTMLElement) => boolean;
  blocked?: () => boolean;
  /** Positions the stack; it needs a position of its own (default `relative`). */
  className?: string;
}

const UNDER = UNDER_TRANSFORM;
const SHADE = 0.5;

/**
 * Pages stacked like sheets of paper, each one pushed in from the right over the one before. Swipe
 * right to lift the top page off and reveal the one underneath; going back any other way (a crumb,
 * the device's Back) slides it off too. Every page stays mounted, so each keeps its scroll place.
 */
export const PageStack: FC<PageStackProps> = ({ pages, onSwipedBack, accept, blocked, className = "relative" }) => {
  const root = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLDivElement>());
  const shade = useRef<HTMLDivElement>(null);
  const leavingEl = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState<StackPage | null>(null);
  const previous = useRef<StackPage[]>(pages);
  const swiped = useRef(false);

  const keys = pages.map((p) => p.key);
  const el = (i: number) => els.current.get(keys[i]) ?? null;
  const n = pages.length;

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = pages;
    const was = before.map((p) => p.key);
    if (was.join("\n") === keys.join("\n")) return;
    const startsWith = (long: string[], short: string[]) =>
      short.length < long.length && short.every((k, i) => k === long[i]);
    const top = el(n - 1);

    if (startsWith(keys, was)) {
      // Pushed: the new page comes in from the right, the old one moves aside under a shade.
      // (React has already given the old page its resting place aside; start it from where it was.)
      const oldTop = els.current.get(was[was.length - 1]) ?? null;
      place(top, { transform: "translateX(100%)" });
      place(oldTop, { transform: "translateX(0)" });
      place(shade.current, { opacity: "0" });
      top?.getBoundingClientRect();
      void settle(top, { transform: "translateX(0)" });
      void settle(oldTop, { transform: UNDER });
      void settle(shade.current, { opacity: String(SHADE) });
      return;
    }
    if (startsWith(was, keys)) {
      if (swiped.current) {
        // Already off the screen under the finger.
        swiped.current = false;
        place(top, { transform: "translateX(0)" });
        place(shade.current, { opacity: n > 1 ? String(SHADE) : "0" });
        return;
      }
      // Went back: the old top page slides off and the one now on top comes forward.
      setLeaving(before[before.length - 1]);
      place(top, { transform: UNDER });
      top?.getBoundingClientRect();
      void settle(top, { transform: "translateX(0)" });
      return;
    }
    // Replaced with another path entirely: just show it.
    pages.forEach((_, i) => place(el(i), { transform: i === n - 1 ? "translateX(0)" : UNDER }));
    place(shade.current, { opacity: n > 1 ? String(SHADE) : "0" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys.join("\n")]);

  useLayoutEffect(() => {
    if (!leaving) return;
    let cancelled = false;
    place(shade.current, { opacity: String(SHADE) });
    void settle(shade.current, { opacity: "0" });
    void settle(leavingEl.current, { transform: "translateX(100%)" }).then(() => {
      if (!cancelled) {
        setLeaving(null);
        place(shade.current, { opacity: n > 1 ? String(SHADE) : "0" });
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  useSwipe(root, {
    axis: "x",
    enabled: n > 1 && !leaving,
    accept,
    blocked,
    onMove: (d) => {
      const w = root.current?.offsetWidth || window.innerWidth;
      const p = Math.min(1, d / w);
      place(el(n - 1), { transform: `translateX(${d}px)` });
      place(el(n - 2), { transform: `translateX(${-UNDER_SHIFT * (1 - p) * 100}%)` });
      place(shade.current, { opacity: String(SHADE * (1 - p)) });
    },
    onEnd: (d, v) => {
      const w = root.current?.offsetWidth || window.innerWidth;
      if (shouldCommit(d, w, v)) {
        const ms = settleMs(w - d, v);
        swiped.current = true;
        void Promise.all([
          settle(el(n - 1), { transform: "translateX(100%)" }, ms),
          settle(el(n - 2), { transform: "translateX(0)" }, ms),
          settle(shade.current, { opacity: "0" }, ms),
        ]).then(onSwipedBack);
      } else {
        void settle(el(n - 1), { transform: "translateX(0)" });
        void settle(el(n - 2), { transform: UNDER });
        void settle(shade.current, { opacity: String(SHADE) });
      }
    },
  });

  const pageClass = "absolute inset-0 bg-page flex flex-col";
  return (
    <div ref={root} className={`overflow-hidden ${className}`}>
      {pages.map((p, i) => (
        <div
          key={p.key}
          ref={(node) => {
            if (node) els.current.set(p.key, node);
            else els.current.delete(p.key);
          }}
          className={pageClass}
          aria-hidden={i < n - 1 || undefined}
          inert={i < n - 1 || undefined}
          style={{
            zIndex: 2 * i + 2,
            transform: i === n - 1 ? "translateX(0)" : UNDER,
            // Pages more than one below the top can't be seen; they only keep their place.
            visibility: i >= n - 2 ? "visible" : "hidden",
            boxShadow: i > 0 ? "-12px 0 32px rgba(0,0,0,0.45)" : undefined,
          }}
        >
          {p.node}
        </div>
      ))}
      <div
        ref={shade}
        aria-hidden
        className="absolute inset-0 bg-black pointer-events-none"
        style={{ zIndex: leaving ? 2 * n + 1 : 2 * n - 1, opacity: 0 }}
      />
      {leaving && (
        <div
          ref={leavingEl}
          aria-hidden
          className={`${pageClass} pointer-events-none`}
          style={{ zIndex: 2 * n + 2, transform: "translateX(0)", boxShadow: "-12px 0 32px rgba(0,0,0,0.45)" }}
        >
          {leaving.node}
        </div>
      )}
    </div>
  );
};
