import type { QuickItem } from "./quickAccess";

/**
 * Android home screen widgets (native code in src-tauri/gen/android/.../widgets).
 *
 * The widgets run outside the page, so the page hands them what they show: the open notes folder,
 * the workspace's inbox folder (for the rough note box) and the workspace's pinned items (for the
 * gallery). MainActivity keeps it and redraws the widgets. Taps on a pinned item come back
 * through `takeOpenItem()`.
 */

export type WidgetItemKind = "note" | "canvas" | "folder";

export interface WidgetItem {
  path: string;
  name: string;
  kind: WidgetItemKind;
  /** The folder it is in, "" at the top. */
  parent: string;
}

export interface WidgetState {
  /** Absolute path of the notes folder on the device. */
  vault: string;
  workspace: string;
  /** Folder name under `.noetic/inbox/` for this workspace (see `inboxFolder`). */
  inbox: string;
  items: WidgetItem[];
}

export interface OpenItemRequest {
  path: string;
  isFolder: boolean;
}

interface AndroidWidgetBridge {
  updateWidgets?: (json: string) => void;
  takeOpenItem?: () => string;
}

function bridge(): AndroidWidgetBridge | undefined {
  return (globalThis as { NoeticAndroid?: AndroidWidgetBridge }).NoeticAndroid;
}

export const widgetsAvailable = () => typeof bridge()?.updateWidgets === "function";

const displayName = (name: string) => name.replace(/\.(md|canvas)$/, "");

/** The pins that still exist, in pinned order, as the gallery widget lists them. */
export function widgetItems(pins: readonly QuickItem[], existing: ReadonlyMap<string, boolean>): WidgetItem[] {
  return pins
    .filter((p) => existing.has(p.path))
    .map((p) => {
      const isFolder = existing.get(p.path) ?? p.isFolder;
      const slash = p.path.lastIndexOf("/");
      const base = slash < 0 ? p.path : p.path.slice(slash + 1);
      return {
        path: p.path,
        name: isFolder ? base : displayName(base),
        kind: isFolder ? "folder" : p.path.endsWith(".canvas") ? "canvas" : "note",
        parent: slash < 0 ? "" : p.path.slice(0, slash),
      };
    });
}

let lastSent = "";

/** Hands the widgets their state; does nothing outside the Android app or when nothing changed. */
export function pushWidgetState(state: WidgetState) {
  const update = bridge()?.updateWidgets;
  if (typeof update !== "function") return;
  const json = JSON.stringify(state);
  if (json === lastSent) return;
  lastSent = json;
  try {
    update.call(bridge(), json);
  } catch (err) {
    lastSent = "";
    console.warn("Couldn't update the home screen widgets:", err);
  }
}

/** A pinned item tapped in the gallery widget since the page last asked, taken once. */
export function takeOpenItem(): OpenItemRequest | null {
  const take = bridge()?.takeOpenItem;
  if (typeof take !== "function") return null;
  try {
    const raw = take.call(bridge());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OpenItemRequest>;
    return typeof parsed.path === "string" && parsed.path ? { path: parsed.path, isFolder: !!parsed.isFolder } : null;
  } catch {
    return null;
  }
}
