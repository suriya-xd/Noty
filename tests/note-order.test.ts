import { sortTreeNodes } from "../src/notes/customOrder";
import type { SortMode } from "../src/notes/customOrder";
import { buildFileTree } from "../src/notes/noteTree";
import { eq } from "./check";

const tree = buildFileTree(
  ["b 10.md", "B 2.md", "a.md", "Work/z.md", "Work/y.md", "Home/x.md"].map((path) => ({
    path, name: path.split("/").pop()!, is_directory: false, size_bytes: 0, modified_ms: 0,
  }))
);
const listed = (mode: SortMode, order = {}) => {
  const sorted = sortTreeNodes(tree, "", mode, order);
  return [sorted.map((n) => n.name), sorted.find((n) => n.name === "Work")!.children.map((n) => n.name)];
};

console.log("\nthe order notes are listed in");
eq("by name: folders first, numbers as numbers", listed("alpha-asc"), [["Home", "Work", "a.md", "B 2.md", "b 10.md"], ["y.md", "z.md"]]);
eq("by name backwards: folders still first", listed("alpha-desc"), [["Work", "Home", "b 10.md", "B 2.md", "a.md"], ["z.md", "y.md"]]);
eq(
  "by hand, then whatever hasn't been arranged",
  listed("custom", { "": ["b 10.md", "Work", "Gone.md"], Work: ["z.md"] }),
  [["b 10.md", "Work", "Home", "a.md", "B 2.md"], ["z.md", "y.md"]]
);
