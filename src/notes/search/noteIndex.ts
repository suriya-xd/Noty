import { folderOf, titleOf } from "../paths";
import { excerptOf } from "./excerpt";
import type { Excerpt } from "./excerpt";
import { pageText } from "./pageText";
import { queryWords, rank, wordMatch, wordsIn } from "./textSearch";

export interface NoteHit {
  path: string;
  /** The best passage; null when only the name or folder matched. */
  passage: Excerpt | null;
}

// A word in the title counts as much as four in the text.
const TITLE_WEIGHT = 4;
const FOLDER_WEIGHT = 1;

/** A page's words and how much each counts. */
class PageWords {
  length = 0;
  private weights = new Map<string, number>();

  constructor(readonly path: string, text: string) {
    this.add(titleOf(path), TITLE_WEIGHT);
    this.add(folderOf(path), FOLDER_WEIGHT);
    this.add(text, 1);
  }

  private add(text: string, weight: number): void {
    for (const { word } of wordsIn(text)) {
      this.weights.set(word, (this.weights.get(word) ?? 0) + weight);
      this.length++;
    }
  }

  counts = (wanted: string): number => {
    let sum = 0;
    for (const [word, weight] of this.weights) sum += weight * wordMatch(wanted, word);
    return sum;
  };
}

/** The text of every page, for searching. Kept up to date as notes are listed, opened and typed in. */
export class NoteIndex {
  private pages: string[] = [];
  private texts = new Map<string, string>();
  /** Worked out when next searched, so typing in a note costs nothing here. */
  private words = new Map<string, PageWords>();
  private listeners = new Set<() => void>();
  /** Advances whenever a search may find something else. */
  version = 0;

  /** Every page there is. The text of pages no longer among them is forgotten. */
  setPages(pages: string[]): void {
    this.pages = pages;
    const present = new Set(pages);
    for (const path of [...this.texts.keys()]) if (!present.has(path)) this.texts.delete(path);
    for (const path of [...this.words.keys()]) if (!present.has(path)) this.words.delete(path);
    this.changed();
  }

  setTexts(texts: Iterable<readonly [path: string, raw: string]>): void {
    let isChanged = false;
    for (const [path, raw] of texts) {
      if (this.texts.get(path) === raw) continue;
      this.texts.set(path, raw);
      this.words.delete(path);
      isChanged = true;
    }
    if (isChanged) this.changed();
  }

  /** The pages that fit the query, best first. */
  search(query: string, limit = 50): NoteHit[] {
    const wanted = queryWords(query);
    const typed = query.trim().toLowerCase();
    if (!typed) return [];
    const ranked = rank(this.pages.map((path) => this.wordsOf(path)), wanted).map((r) => r.doc.path);
    // Names are also found by their middle, which the words above don't match.
    const seen = new Set(ranked);
    const byName = this.pages.filter((p) => !seen.has(p) && titleOf(p).toLowerCase().includes(typed)).sort();
    return [...ranked, ...byName].slice(0, limit).map((path) => ({ path, passage: excerptOf(this.textOf(path), query) }));
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private textOf(path: string): string {
    return pageText(path, this.texts.get(path) ?? "");
  }

  private wordsOf(path: string): PageWords {
    let words = this.words.get(path);
    if (!words) this.words.set(path, (words = new PageWords(path, this.textOf(path))));
    return words;
  }

  private changed(): void {
    this.version++;
    this.listeners.forEach((listener) => listener());
  }
}

/** The open notes folder's text. */
export const noteIndex = new NoteIndex();
