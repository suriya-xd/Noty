import { fileNameFromTitle } from "../src/notes/noteTitle";
import { eq } from "./check";

console.log("\nfileNameFromTitle");
eq("plain", fileNameFromTitle("Running"), "Running");
eq("illegal characters removed", fileNameFromTitle('Notes: Day 1 / "Draft"?'), "Notes Day 1 Draft");
eq("wikilink characters removed", fileNameFromTitle("See [[Foo#bar|baz]]"), "See Foobarbaz");
eq("whitespace collapsed", fileNameFromTitle("  a   b  "), "a b");
eq("leading and trailing dots dropped", fileNameFromTitle("..Hidden.."), "Hidden");
eq("nothing usable", fileNameFromTitle("???"), "");
eq("length capped", fileNameFromTitle("x".repeat(500)).length, 120);

