import {
  addChildLink,
  appendRoughNote,
  defaultAction,
  fileRoughNote,
  formatRoughContent,
  inboxFolder,
  newRoughNote,
  parseRoughNote,
  removeAppended,
  serializeRoughNote,
  titleFromFirstLine,
  undoFiling,
  uniqueNotePath,
  wordsOf,
} from "../src/utils/roughNotes";
import type { FilingIO } from "../src/utils/roughNotes";
import { hierarchyTrail, rankNotes, suggestionsFrom } from "../src/utils/roughSuggestions";

let failures = 0;
function eq(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}\n       expected ${e}\n       actual   ${a}`);
  }
}

const when = new Date(2026, 11, 10, 14, 32, 5, 7);

console.log("\nthe inbox");
eq("workspace folder", inboxFolder("Personal"), "Personal");
eq("unsafe characters", inboxFolder("my work/x"), "my_work_x");
eq("no workspace", inboxFolder(""), "_local");
{
  const note = newRoughNote("Personal", when, "buy milk\n");
  eq("path is the capture time", note.path, ".noetic/inbox/Personal/20261210-143205-007.md");
  const text = serializeRoughNote(note);
  eq("pending frontmatter", text, "---\nstatus: pending\ncreated: 2026-12-10T14:32:05\n---\nbuy milk\n");
  const back = parseRoughNote(note.path, text);
  eq("round trip", [back.status, back.created, back.body], ["pending", "2026-12-10T14:32:05", "buy milk\n"]);
  eq("no frontmatter is a pending note", parseRoughNote("x.md", "hello").body, "hello");
}

console.log("\nfixed formatting");
const keepsWords = (name: string, input: string) => eq(`${name}: words unchanged`, wordsOf(formatRoughContent(input)), wordsOf(input));
{
  const input = "  \n\nFirst idea here.   \n\n\n\nSecond   paragraph\nwraps onto the\nnext line.\n\n  ";
  eq("whitespace tidied", formatRoughContent(input), "First idea here.\n\nSecond   paragraph\nwraps onto the\nnext line.\n");
  keepsWords("whitespace", input);
}
{
  const input = "milk\neggs\nbread";
  eq("short loose lines become bullets", formatRoughContent(input), "- milk\n- eggs\n- bread\n");
  keepsWords("bullets", input);
}
{
  const input = "Groceries:\nmilk\neggs";
  eq("a lead-in line stays a line", formatRoughContent(input), "Groceries:\n- milk\n- eggs\n");
}
{
  const input = "* one\n• two\n+ three";
  eq("other bullet characters become -", formatRoughContent(input), "- one\n- two\n- three\n");
  keepsWords("bullet characters", input);
}
{
  const input = "This is a sentence that is long enough to read as prose and not a list item.\nAnd it carries on.";
  eq("prose isn't bulleted", formatRoughContent(input), input + "\n");
}
{
  const input = "I went to the shop and\nbought milk";
  eq("lines that run on aren't bulleted", formatRoughContent(input), input + "\n");
}
{
  const input = "1. first\n2. second";
  eq("numbered lists are left alone", formatRoughContent(input), input + "\n");
}
{
  const input = "a single line";
  eq("one line isn't a list", formatRoughContent(input), "a single line\n");
}
{
  const input = "# Heading\nsome text\n\n```\n  code   \n\n\n  more\n```\nafter";
  eq("code is left exactly as written", formatRoughContent(input), "# Heading\nsome text\n\n```\n  code   \n\n\n  more\n```\n\nafter\n");
  keepsWords("code", input);
}
eq("empty", formatRoughContent("  \n \n"), "");

console.log("\ntitles");
eq("first line", titleFromFirstLine("\n\n# My big idea\nmore"), "My big idea");
eq("list marker left out", titleFromFirstLine("- [ ] call Sam"), "call Sam");
eq("characters a file name can't hold", titleFromFirstLine("a/b: c?"), "ab c");
eq("long lines are cut at a word", titleFromFirstLine("word ".repeat(30)).length <= 80, true);
eq("nothing usable", titleFromFirstLine("```\n"), "Rough note");

console.log("\nnames");
eq("free name", uniqueNotePath("", "Idea", ["Other.md"]), "Idea.md");
eq("taken gets 2", uniqueNotePath("", "Idea", ["Idea.md"]), "Idea 2.md");
eq("taken, ignoring case, gets 3", uniqueNotePath("Projects", "idea", ["Projects/Idea.md", "Projects/IDEA 2.md"]), "Projects/idea 3.md");
eq("another folder doesn't count", uniqueNotePath("Projects", "Idea", ["Idea.md"]), "Projects/Idea.md");

console.log("\nappending");
{
  const { text, block, tail } = appendRoughNote("# Ideas\n\nold\n", "new thought\n", when);
  eq("divider and time at the end", text, "# Ideas\n\nold\n\n---\n*2026-12-10 14:32*\n\nnew thought\n");
  eq("undo restores the note", removeAppended(text, block, tail), "# Ideas\n\nold\n");
  eq("undo after an edit elsewhere", removeAppended("# Ideas!\n\nold" + block, block, tail), "# Ideas!\n\nold\n");
  eq("undo refuses an edited block", removeAppended(text.replace("new thought", "changed"), block, tail), null);
  const empty = appendRoughNote("", "x", when).text;
  eq("an empty note never starts with ---", empty.startsWith("---"), false);
}

console.log("\nlinking");
eq("a new list", addChildLink("# Parent\n\ntext\n", "Child").text, "# Parent\n\ntext\n\n- [[Child]]\n");
eq("joins a trailing link list", addChildLink("text\n\n- [[A]]\n- [[B]]\n\n", "Child").text, "text\n\n- [[A]]\n- [[B]]\n- [[Child]]\n");
eq("a plain list isn't a link list", addChildLink("- milk\n", "Child").text, "- milk\n\n- [[Child]]\n");
eq("an empty parent", addChildLink("", "Child").text, "- [[Child]]\n");
{
  const { text, block, tail } = addChildLink("text\n\n- [[A]]\n", "Child");
  eq("undo removes the link line", removeAppended(text, block, tail), "text\n\n- [[A]]\n");
}

console.log("\nappend or link");
eq("short paragraph appends", defaultAction("Call Sam about the lease."), "append");
eq("280 characters appends", defaultAction("a".repeat(280)), "append");
eq("281 characters links", defaultAction("a".repeat(281)), "link");
eq("two paragraphs link", defaultAction("one\n\ntwo"), "link");
eq("a heading links", defaultAction("# Title\ntext"), "link");
eq("a list links", defaultAction("- a\n- b"), "link");
eq("code links", defaultAction("run `npm test`"), "link");

console.log("\nfiling and undo");
async function run() {
  const disk = new Map<string, string>([["Projects/Ideas.md", "# Ideas\n\n- [[Old]]\n"], ["Projects/Old.md", "old\n"]]);
  const io: FilingIO = {
    read: async (p) => disk.get(p) ?? null,
    write: async (p, t) => void disk.set(p, t),
    remove: async (p) => void disk.delete(p),
  };
  const files = () => [...disk.keys()];
  const note = newRoughNote("Personal", when, "milk\neggs\n");

  const standalone = await fileRoughNote(note, { action: "standalone", folder: "", title: "Shopping" }, io, files(), when);
  eq("standalone note created, formatted", disk.get("Shopping.md"), "- milk\n- eggs\n");
  eq("marked filed", [standalone.status, standalone.target, standalone.changed], ["filed", "Shopping.md", ["Shopping.md"]]);
  const text = serializeRoughNote(standalone);
  eq("filed frontmatter survives a round trip", parseRoughNote(standalone.path, text).undo, { created: ["Shopping.md"] });
  const undone = await undoFiling(parseRoughNote(standalone.path, text), io);
  eq("undo deletes the note", disk.has("Shopping.md"), false);
  eq("undo makes it pending", [undone.note.status, undone.note.changed, undone.skipped], ["pending", [], []]);

  const appended = await fileRoughNote(note, { action: "append", target: "Projects/Old.md" }, io, files(), when);
  eq("appended", disk.get("Projects/Old.md"), "old\n\n---\n*2026-12-10 14:32*\n\n- milk\n- eggs\n");
  await undoFiling(appended, io);
  eq("append undone", disk.get("Projects/Old.md"), "old\n");

  disk.set("Projects/Shopping.md", "taken\n");
  const linked = await fileRoughNote(note, { action: "link", parent: "Projects/Ideas.md", title: "Shopping" }, io, files(), when);
  eq("child in the parent's folder, numbered", linked.changed, ["Projects/Shopping 2.md", "Projects/Ideas.md"]);
  eq("child text", disk.get("Projects/Shopping 2.md"), "---\ncreated: 2026-12-10T14:32:05\n---\n- milk\n- eggs\n");
  eq("parent's link list extended", disk.get("Projects/Ideas.md"), "# Ideas\n\n- [[Old]]\n- [[Shopping 2]]\n");
  await undoFiling(linked, io);
  eq("link undone", [disk.has("Projects/Shopping 2.md"), disk.get("Projects/Ideas.md")], [false, "# Ideas\n\n- [[Old]]\n"]);

  const again = await fileRoughNote(note, { action: "standalone", folder: "", title: "Gone" }, io, files(), when);
  disk.delete("Gone.md");
  eq("a deleted note is skipped by undo", (await undoFiling(again, io)).skipped, ["Gone.md"]);
}


// ---------------------------------------------------------------------------
console.log("\nsuggestions");
{
  const own = new Map([
    ["Projects.md", 0.05],
    ["Noetic.md", 0.1],
    ["Ideas.md", 0.62],
    ["Cooking.md", 0.2],
    ["Other.md", 0.15],
  ]);
  const children = new Map([
    ["Projects.md", ["Noetic.md"]],
    ["Noetic.md", ["Ideas.md"]],
  ]);
  const ranked = rankNotes(own, children);
  eq("the child that matches best comes first", ranked[0].path, "Ideas.md");
  eq("a parent whose own text is only links ranks with its child", ranked[1], { path: "Noetic.md", score: 0.62 });
  eq("only direct children count", ranked.map((r) => r.path).includes("Projects.md"), false);
  eq("three at most", ranked.length, 3);
  eq("fewer when there are fewer notes", rankNotes(new Map([["A.md", 0.5]]), new Map()).length, 1);
  eq("trail through the links hierarchy", hierarchyTrail("Ideas.md", children), ["Projects", "Noetic", "Ideas"]);
  eq("trail through folders", hierarchyTrail("work/plans/Q1.md", new Map()), ["work", "plans", "Q1"]);
  const weak = suggestionsFrom(new Map([["A.md", 0.1], ["B.md", 0.2]]), new Map());
  eq("weak matches are marked", weak.map((s) => s.weak), [true, true]);
  eq("a parent with a better own section stays first", rankNotes(new Map([["P.md", 0.7], ["C.md", 0.5]]), new Map([["P.md", ["C.md"]]]))[0].path, "P.md");
}

run().then(() => {
  console.log(failures ? `\n${failures} failed` : "\nall passed");
  process.exit(failures ? 1 : 0);
});
