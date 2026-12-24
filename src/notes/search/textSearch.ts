/**
 * Searching text by its words, ranked with BM25. The notes search and find in note both build on
 * this, so they always agree on what matches and on which passage is best.
 */

/** Offsets in the text that was given. */
export interface Range {
  from: number;
  to: number;
}

export interface Word extends Range {
  /** Lower case, without accents. */
  word: string;
}

// Scripts written without spaces: every character is a word of its own.
const UNSPACED = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}`;
const LETTER = String.raw`(?:(?![${UNSPACED}])[\p{L}\p{N}]\p{M}*)`;
// An apostrophe inside a word belongs to it: the "t" of "don't" is not a word.
const WORD = new RegExp(`[${UNSPACED}]|${LETTER}+(?:['’]${LETTER}+)*`, "gu");

// Only accents are taken off. Marks of other scripts, such as Hindi's vowel signs, make other words.
const fold = (word: string) =>
  word.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").replace(/’/g, "'").toLowerCase();

export function wordsIn(text: string): Word[] {
  return Array.from(text.matchAll(WORD), (m) => ({ word: fold(m[0]), from: m.index, to: m.index + m[0].length }));
}

/** The different words of a search. */
export const queryWords = (query: string): string[] => [...new Set(wordsIn(query).map((w) => w.word))];

const BEGINNING_WEIGHT = 0.6;

/** How well a word matches a wanted one: 1 for the same word, less for its beginning, else 0. */
export function wordMatch(wanted: string, word: string): number {
  if (word === wanted) return 1;
  return word.startsWith(wanted) ? BEGINNING_WEIGHT : 0;
}

/** Every match, in order. Words that follow each other as they do in the query are one match. */
export function matchesIn(text: string, query: string): Range[] {
  const wanted = queryWords(query);
  if (!wanted.length) return [];
  const matches: Range[] = [];
  /** Which wanted word the word before matched, or -1. */
  let previous = -1;
  for (const { word, from, to } of wordsIn(text)) {
    const next = previous + 1;
    const last = matches[matches.length - 1];
    const follows =
      previous >= 0 && next < wanted.length && wordMatch(wanted[next], word) > 0 && !text.slice(last.to, from).includes("\n");
    if (follows) {
      last.to = to;
      previous = next;
      continue;
    }
    previous = wanted.findIndex((w) => wordMatch(w, word) > 0);
    if (previous >= 0) matches.push({ from, to });
  }
  return matches;
}

/** Something BM25 can rank: how many words it has, and how often it has a wanted one. */
export interface Countable {
  length: number;
  counts: (wanted: string) => number;
}

// BM25's usual constants: how fast repeats of a word stop adding, and how much length counts.
const K1 = 1.2;
const B = 0.75;

/** What matches, best first: more of the wanted words, then the higher BM25 score. */
export function rank<T extends Countable>(docs: T[], wanted: string[]): { doc: T; score: number }[] {
  const averageLength = docs.reduce((sum, d) => sum + d.length, 0) / docs.length || 1;
  const found = docs.map((doc) => ({ doc, score: 0, words: 0 }));
  for (const word of wanted) {
    const counts = docs.map((d) => d.counts(word));
    const having = counts.filter((c) => c > 0).length;
    const rarity = Math.log(1 + (docs.length - having + 0.5) / (having + 0.5));
    counts.forEach((count, i) => {
      if (count === 0) return;
      const lengthPenalty = K1 * (1 - B + (B * docs[i].length) / averageLength);
      found[i].score += (rarity * count * (K1 + 1)) / (count + lengthPenalty);
      found[i].words++;
    });
  }
  return found
    .filter((f) => f.words > 0)
    .sort((a, b) => b.words - a.words || b.score - a.score)
    .map(({ doc, score }) => ({ doc, score }));
}

const MAX_PASSAGE_CHARS = 400;

/** The text's paragraphs; long ones are split again at line ends. */
export function passagesIn(text: string): Range[] {
  const passages: Range[] = [];
  let open: Range | null = null;
  let from = 0;
  for (const line of text.split("\n")) {
    const to = from + line.length;
    if (!line.trim()) open = null;
    else if (open && to - open.from <= MAX_PASSAGE_CHARS) open.to = to;
    else passages.push((open = { from, to }));
    from = to + 1;
  }
  return passages;
}

/** The passage that fits the query best; the earlier one on a tie. */
export function bestPassage(text: string, query: string): Range | null {
  const passages = passagesIn(text).map((range) => {
    const words = wordsIn(text.slice(range.from, range.to));
    return {
      range,
      length: words.length,
      counts: (wanted: string) => words.reduce((sum, { word }) => sum + wordMatch(wanted, word), 0),
    };
  });
  return rank(passages, queryWords(query))[0]?.doc.range ?? null;
}
