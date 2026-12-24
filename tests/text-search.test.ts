import { bestPassage, matchesIn, passagesIn, queryWords, rank, wordMatch, wordsIn } from "../src/notes/search/textSearch";
import { eq } from "./check";

const found = (t: string, q: string) => matchesIn(t, q).map((r) => t.slice(r.from, r.to));

console.log("\nmatches");
eq("beginnings of words, any case", found("Conflict, reconfirm, CONF", "conf"), ["Conflict", "CONF"]);
eq("neighbours are one match", found("a sync conflict, then sync", "sync conflict"), ["sync conflict", "sync"]);
eq("not across lines", found("sync\nconflict", "sync conflict"), ["sync", "conflict"]);
eq("a repeated word is several matches", found("sync sync sync", "sync"), ["sync", "sync", "sync"]);
eq("apostrophes stay inside a word", found("don’t take two", "don't"), ["don’t"]);
eq("accents", found("Un Café noir", "cafe"), ["Café"]);
eq("accents typed apart", found("Un Cafe\u0301 noir", "café"), ["Cafe\u0301"]);
eq("no spaces between words", found("明日の会議です", "会議"), ["会議"]);
eq("nothing to look for", matchesIn("text", " ** "), []);
eq("an emoji is not a word", [queryWords("❤️ love"), found("I love every word", "❤️")], [["love"], []]);
eq("vowel signs tell words apart", found("दिन दान दुनिया", "दिन"), ["दिन"]);
eq("the query's words", queryWords("Sync the sync"), ["sync", "the"]);

console.log("\nranking");
const doc = (text: string) => {
  const words = wordsIn(text);
  return { text, length: words.length, counts: (w: string) => words.reduce((n, { word }) => n + wordMatch(w, word), 0) };
};
const ranked = (texts: string[], q: string) => rank(texts.map(doc), queryWords(q)).map((r) => r.doc.text);
eq("only what matches", ranked(["apple", "pear"], "pear"), ["pear"]);
eq("more of the words first", ranked(["sync sync sync", "sync conflict is here"], "sync conflict"), ["sync conflict is here", "sync sync sync"]);
eq("a rarer word outweighs a common one", ranked(["common a", "common b", "rare c"], "common rare")[0], "rare c");
eq("shorter wins on equal counts", ranked(["plan with many other words", "plan it"], "plan"), ["plan it", "plan with many other words"]);
eq("the word itself beats a longer one", ranked(["planet a", "plan b"], "plan"), ["plan b", "planet a"]);

console.log("\npassages");
const best = (t: string, q: string) => {
  const p = bestPassage(t, q);
  return p && t.slice(p.from, p.to);
};
eq("the passage with more of the words", best("sync sync sync\n\nother\n\nsync conflict", "sync conflict"), "sync conflict");
eq("earlier on a tie", bestPassage("same\n\nsame", "same"), { from: 0, to: 4 });
eq("no match", bestPassage("text", "zebra"), null);
eq("long paragraphs are split", passagesIn(`${"word ".repeat(60)}\n${"word ".repeat(60)}`).length, 2);
eq("Windows line ends", passagesIn("one\r\n\r\ntwo").length, 2);
