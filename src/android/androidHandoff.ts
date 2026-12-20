import { isCanvas, folderOf, nameOf, titleOf } from "../notes/paths";
import type { QuickItem } from "../notes/quickAccess";
import { androidApp } from "../platform/android";

/**
 * Android home screen widgets (native code: GalleryWidget.kt and QuickCaptureActivity.kt).
 *
 * The widgets run outside the page, so the page hands them what they show: the open notes folder,
 * the workspace's inbox folder (for the rough note box) and the workspace's pinned items (for the
 * gallery). MainActivity keeps it and redraws the widgets. Taps on a pinned item come back
 * through `AndroidApp.takeOpenItem()`.
 */

type WidgetItemKind = "note" | "canvas" | "folder";

interface WidgetItem {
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

/** The pins that still exist, in pinned order, as the gallery widget lists them. */
export function widgetItems(pins: readonly QuickItem[], existing: ReadonlyMap<string, boolean>): WidgetItem[] {
  return pins
    .filter((p) => existing.has(p.path))
    .map((p) => {
      const isFolder = existing.get(p.path) ?? p.isFolder;
      return {
        path: p.path,
        name: isFolder ? nameOf(p.path) : titleOf(p.path),
        kind: isFolder ? "folder" : isCanvas(p.path) ? "canvas" : "note",
        parent: folderOf(p.path),
      };
    });
}

let lastSent = "";

/** Hands the widgets their state; does nothing outside the Android app or when nothing changed. */
export function pushWidgetState(state: WidgetState) {
  const json = JSON.stringify(state);
  if (json === lastSent) return;
  lastSent = json;
  try {
    androidApp()?.updateWidgets(json);
  } catch (err) {
    lastSent = "";
    console.warn("Couldn't update the home screen widgets:", err);
  }
}

/** The texts shared to Noetic from other apps since last asked. */
export function takeSharedTexts(): string[] {
  try {
    return JSON.parse(androidApp()?.takeSharedText() || "[]");
  } catch {
    return [];
  }
}
