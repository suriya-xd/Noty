// Checks what the Android gallery widget is handed (src/utils/androidWidgets.ts).
import assert from "node:assert/strict";
import { widgetItems } from "../src/utils/androidWidgets";

const existing = new Map<string, boolean>([
  ["Ideas.md", false],
  ["Projects", true],
  ["Projects/Board.canvas", false],
  ["Projects/Sync design.md", false],
]);

const items = widgetItems(
  [
    { path: "Projects/Sync design.md", isFolder: false },
    { path: "Gone.md", isFolder: false },
    { path: "Projects", isFolder: true },
    { path: "Projects/Board.canvas", isFolder: false },
    { path: "Ideas.md", isFolder: false },
  ],
  existing
);

assert.deepEqual(items, [
  { path: "Projects/Sync design.md", name: "Sync design", kind: "note", parent: "Projects" },
  { path: "Projects", name: "Projects", kind: "folder", parent: "" },
  { path: "Projects/Board.canvas", name: "Board", kind: "canvas", parent: "Projects" },
  { path: "Ideas.md", name: "Ideas", kind: "note", parent: "" },
]);
assert.deepEqual(widgetItems([], existing), []);
console.log("widgets: all passed");
