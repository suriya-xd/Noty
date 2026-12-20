// Checks what the Android gallery widget is handed (src/android/androidHandoff.ts).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { widgetItems } from "../src/android/androidHandoff";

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

// Home screen widgets inflate through RemoteViews, which only takes these classes. Any other one
// (a plain <View> divider, say) makes the launcher refuse the widget: "Couldn't add widget".
// QuickCaptureActivity's layout is an ordinary activity, so it may use anything.
const REMOTE_OK = new Set([
  "FrameLayout", "LinearLayout", "RelativeLayout", "GridLayout",
  "AnalogClock", "Button", "Chronometer", "ImageButton", "ImageView", "ProgressBar", "TextClock",
  "TextView", "ViewFlipper", "ListView", "GridView", "StackView", "AdapterViewFlipper", "ViewStub",
  "CheckBox", "RadioButton", "RadioGroup", "Switch", "include", "merge",
]);
const layouts = "src-tauri/gen/android/app/src/main/res/layout";
for (const file of readdirSync(layouts)) {
  if (!file.startsWith("noetic_widget_")) continue;
  const xml = readFileSync(`${layouts}/${file}`, "utf8").replace(/<!--[\s\S]*?-->/g, "");
  for (const [, tag] of xml.matchAll(/<([A-Za-z][\w.]*)[\s/>]/g)) {
    assert.ok(REMOTE_OK.has(tag), `${file}: <${tag}> cannot be shown in a home screen widget`);
  }
}
console.log("widgets: all passed");
