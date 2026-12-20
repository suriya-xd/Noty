import { LinkIndex, makeResolver } from "../src/notes/links/linkIndex";
import { linksIn, linksToMarkdown, retargetLinks } from "../src/notes/links/pageLinks";
import { renameWithLinks } from "../src/notes/links/renameWithLinks";
import { eq } from "./check";

console.log("\nreading links");
const read = (text: string, path = "A.md") => linksIn(path, text).map(({ target, header, alias }) => [target, header, alias]);
eq("plain", read("[[Plan]]"), [["Plan", undefined, undefined]]);
eq("heading and alias", read("[[ My Note#Section Title|Custom Label ]]"), [["My Note", "Section Title", "Custom Label"]]);
eq("not in code", read("`[[No]]`\n```\n[[No]]\n```\n[[sub/Yes]]"), [["sub/Yes", undefined, undefined]]);
eq("nor in a ~~~ block, or one left open", read("~~~\n[[No]]\n~~~\n[[Yes]]\n```\n[[No]]"), [["Yes", undefined, undefined]]);
eq("where it is", linksIn("A.md", "one\n\n  see [[B]] there  \nend").map((l) => [l.line, l.context]), [[3, "see [[B]] there"]]);
const board = JSON.stringify({ nodes: [{ type: "file", file: "Work/Plan.md" }, { type: "text", text: "to [[Ideas]]" }, { type: "link", url: "x" }] });
eq("notes and text on a canvas", read(board, "B.canvas").map((l) => l[0]), ["Work/Plan.md", "Ideas"]);
eq("a canvas that can't be read has none", read("{broken", "B.canvas"), []);
eq("for the Markdown renderer", linksToMarkdown("See [[A b#H|x]], [[C]] and `[[D]]`"), "See [x](wikilink:A%20b?header=H), [C](wikilink:C) and `[[D]]`");

console.log("\nfinding the page a link means");
const resolve = makeResolver(["A.md", "docs/Plan.md", "docs/A.md", "Map.canvas", "deep/x/A.md", "Both.md", "work/Both.canvas"]);
eq("bare name, any case", resolve("plan", "A.md"), "docs/Plan.md");
eq("with .md", resolve("docs/Plan.md", "A.md"), "docs/Plan.md");
eq("exact path", resolve("docs/A", "A.md"), "docs/A.md");
eq("an exact path beats the linking note's folder", resolve("A", "docs/Plan.md"), "A.md");
eq("from the linking note's folder", resolve("x/A", "deep/Note.md"), "deep/x/A.md");
eq("a path that moved is found by name", resolve("old/Plan", "A.md"), "docs/Plan.md");
eq("canvas by full name", resolve("Map.canvas", "A.md"), "Map.canvas");
eq("canvas by bare name", resolve("Map", "A.md"), "Map.canvas");
eq("an extension is taken at its word", resolve("Both.canvas", "A.md"), "work/Both.canvas");
eq("unknown", resolve("Nope", "A.md"), null);

console.log("\nthe index");
{
  const index = new LinkIndex();
  index.setPages(["Today.md", "a/Plan.md", "b/Plan.md", "b/Note.md"]);
  index.setTexts([["Today.md", "[[a/Plan]] then [[b/Plan|that]]"], ["b/Note.md", "[[Plan]] [[Missing]]"]]);
  eq("notes with the same name are told apart", index.linksTo("a/Plan.md").map((l) => l.source), ["Today.md"]);
  eq("links by folder and by name", index.linksTo("b/Plan.md").map((l) => l.source), ["Today.md", "b/Note.md"]);
  let changes = 0;
  index.subscribe(() => changes++);
  index.setTexts([["Today.md", "more words, [[a/Plan]] then [[b/Plan|that]]"]]);
  eq("typing words is not a change of links", changes, 0);
  index.setTexts([["Today.md", "nothing"]]);
  eq("removing a link is", [changes, index.linksTo("a/Plan.md")], [1, []]);
  index.setPages(["Today.md", "b/Note.md", "Missing.md"]);
  eq("a missing note's links lead there once it exists", index.linksTo("Missing.md").map((l) => l.source), ["b/Note.md"]);
}

console.log("\nrenaming");
async function rename(files: Record<string, string>, from: string, to: string) {
  const index = new LinkIndex();
  index.setPages(Object.keys(files));
  index.setTexts(Object.entries(files));
  const result = await renameWithLinks(from, to, {
    read: async (path) => files[path],
    write: async (path, text) => void (files[path] = text),
    rename: async (a, b) => {
      for (const path of Object.keys(files)) {
        if (path !== a && !path.startsWith(`${a}/`)) continue;
        files[b + path.slice(a.length)] = files[path];
        delete files[path];
      }
    },
  }, index);
  return { files, result };
}
{
  const { files, result } = await rename(
    { "Today.md": "[[Alpha#Road|Our Plan]], [[alpha]], [[docs/Alpha.md]], `[[Alpha]]`", "p/P.md": "[[Other]]", "docs/Alpha.md": "#", "p/Other.md": "" },
    "docs/Alpha.md",
    "docs/Gamma.md"
  );
  eq("headings, aliases, paths and code are kept", files["Today.md"], "[[Gamma#Road|Our Plan]], [[Gamma]], [[docs/Gamma.md]], `[[Alpha]]`");
  eq("counted", result, { links: 3, pages: 1 });
  eq("the file moved", ["docs/Alpha.md" in files, files["docs/Gamma.md"]], [false, "#"]);
}
{
  const { files } = await rename({ "T.md": "[[a/Plan]] [[b/Plan]]", "a/Plan.md": "", "b/Plan.md": "" }, "b/Plan.md", "b/New.md");
  eq("a note with the same name elsewhere keeps its links", files["T.md"], "[[a/Plan]] [[b/New]]");
}
{
  const { files, result } = await rename({ "T.md": "[[Plan]] [[a/Plan]]", "a/Plan.md": "" }, "a/Plan.md", "b/Plan.md");
  eq("moving changes only links that say where", [files["T.md"], result.links], ["[[Plan]] [[b/Plan]]", 1]);
}
{
  const { files } = await rename({ "Work.md": "", "T.md": "[[Work]] [[Work/Plan]]", "Work/Plan.md": "", "B.canvas": JSON.stringify({ nodes: [{ type: "file", file: "Work/Plan.md", id: "1" }] }) }, "Work", "Jobs");
  eq("renaming a folder leaves a note of that name alone", files["T.md"], "[[Work]] [[Jobs/Plan]]");
  eq("notes placed on a canvas follow", JSON.parse(files["B.canvas"]), { nodes: [{ type: "file", file: "Jobs/Plan.md", id: "1" }] });
}
eq("nothing to change leaves a canvas byte for byte", retargetLinks("B.canvas", '{"nodes":[]}', () => "x").text, '{"nodes":[]}');
