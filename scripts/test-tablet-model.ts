import assert from "node:assert/strict";
import { countInside, crumbs, listFolder, topFolders } from "../src/components/tablet/tabletModel";
import type { VaultEntry } from "../src/types/noetic";

const e = (path: string, is_directory = false): VaultEntry => ({ path, name: path.split("/").pop()!, is_directory, size_bytes: 0, modified_ms: 0 });
const files = [
  e("Welcome.md"), e("Board.canvas"), e("assets", true), e("assets/pic.png"),
  e("Work", true), e("Work/Plans", true), e("Work/Plans/Q1.md"), e("Work/Zeta.md"), e("Work/Alpha.md"),
  e("Personal\\Diary.md"), // only implied by a file, with a Windows separator
];

assert.deepEqual(topFolders(files).map((f) => f.path), ["Personal", "Work"], "root folders only, no assets, sorted");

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
assert.deepEqual(countInside(files, "Work"), { notes: 3, canvases: 0, folders: 1 });
assert.deepEqual(countInside(files, ""), { notes: 5, canvases: 1, folders: 3 }, "the whole workspace");
assert.deepEqual(countInside(files, "Personal"), { notes: 1, canvases: 0, folders: 0 }, "a folder only implied by a file");
assert.deepEqual(countInside(files, "Gone"), { notes: 0, canvases: 0, folders: 0 });
console.log("tablet model: ok");
