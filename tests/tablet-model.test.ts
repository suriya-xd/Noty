import assert from "node:assert/strict";
import { withoutAssets } from "../src/notes/assets";
import { buildFileTree, countNotes } from "../src/notes/noteTree";
import { countInside, crumbs, listFolder } from "../src/shells/tablet/tabletModel";
import type { VaultEntry } from "../src/platform/types";

const e = (path: string, is_directory = false): VaultEntry => ({ path, name: path.split("/").pop()!, is_directory, size_bytes: 0, modified_ms: 0 });
const files = buildFileTree(withoutAssets([
  e("Welcome.md"), e("Board.canvas"), e("assets", true), e("assets/pic.png"),
  e("Work", true), e("Work/Plans", true), e("Work/Plans/Q1.md"), e("Work/Zeta.md"), e("Work/Alpha.md"),
  e("Personal/Diary.md"), // a folder only implied by a file
]));

const work = listFolder(files, "Work");
assert.equal(work.folder, "Work");
assert.deepEqual(work.items.map((i) => i.name), ["Plans", "Alpha.md", "Zeta.md"], "folders first, then by name");
assert.equal(work.items[0].isDirectory, true);

const root = listFolder(files, "");
assert.deepEqual(root.items.map((i) => i.name), ["Personal", "Work", "Board.canvas", "Welcome.md"], "assets left out at the root");

assert.equal(listFolder(files, "Work/Gone").folder, "Work", "a deleted folder falls back to its parent");
assert.equal(listFolder(files, "Nope/Deep").folder, "", "falls back to the root");

assert.deepEqual(crumbs("Work/Plans/Q1.md").map((c) => c.name), ["Work", "Plans", "Q1"]);
assert.deepEqual(crumbs("Work/Plans/Q1.md").map((c) => c.path), ["Work", "Work/Plans", "Work/Plans/Q1.md"]);
assert.deepEqual(crumbs("Board.canvas").map((c) => c.name), ["Board"]);
// Notebook counts: everything below a folder, assets never counted.
assert.deepEqual(files.filter((n) => n.isDirectory).map((n) => [n.name, countNotes(n)]), [["Work", 3], ["Personal", 1]]);
assert.deepEqual(countInside(files), { notes: 5, canvases: 1, folders: 3 }, "the whole workspace");
console.log("tablet model: ok");
