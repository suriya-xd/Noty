/** Which shell the app shows: the phone screens, the tablet panes or the desktop window. */
export type LayoutMode = "phone" | "tablet" | "desktop";

export interface LayoutInputs {
  /** The window's width in CSS px. */
  width: number;
  /** The device screen's short side in CSS px (the same in either orientation). */
  screenShort: number;
  /** A touch screen is the main pointer. */
  coarse: boolean;
}

export function pickLayout({ width, screenShort, coarse }: LayoutInputs): LayoutMode {
  // A tablet: a touch screen at least 600px on its short side, in a window that wide.
  if (coarse && screenShort >= 600 && width >= 600) return "tablet";
  if (width < 768) return "phone";
  // A phone in either orientation.
  if (coarse && screenShort < 500) return "phone";
  return "desktop";
}

export function currentLayout(): LayoutMode {
  if (typeof window === "undefined") return "desktop";
  const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const screenShort = Math.min(window.screen?.width ?? window.innerWidth, window.screen?.height ?? window.innerHeight);
  return pickLayout({ width: window.innerWidth, screenShort, coarse });
}
