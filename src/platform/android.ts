/** What the Android app offers the page (MainActivity.kt). Undefined everywhere else. */
interface AndroidApp {
  /** JSON list of the texts shared to Noetic since it was last asked. */
  takeSharedText(): string;
  /** The path of the pinned item tapped in the gallery widget; "" for none. */
  takeOpenItem(): string;
  /** JSON `WidgetState`. */
  updateWidgets(json: string): void;
  /** `<mime type>;<base64>`, or "" when the clipboard holds no image. */
  readClipboardImage(): string;
}

export const androidApp = (): AndroidApp | undefined => (globalThis as { NoeticAndroid?: AndroidApp }).NoeticAndroid;

/** Calls `listener` each time the app comes back on screen. Returns how to stop. */
export function onAppShown(listener: () => void): () => void {
  const check = () => {
    if (!document.hidden) listener();
  };
  document.addEventListener("visibilitychange", check);
  return () => document.removeEventListener("visibilitychange", check);
}

/**
 * Things handed to the Android app while the page was busy or away (shared text, a tapped widget)
 * wait in MainActivity. `take` collects them now, when it announces more, and on every return.
 */
export function collectFromAndroid(event: "noetic-shared-text" | "noetic-open-item", take: () => void): () => void {
  take();
  window.addEventListener(event, take);
  const stop = onAppShown(take);
  return () => {
    window.removeEventListener(event, take);
    stop();
  };
}
