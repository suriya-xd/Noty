/**
 * Where a rough note belongs: the notes most similar to it, by a local embedding model (see
 * src-tauri/src/embeddings.rs). The backend gives each note its best-matching section; this
 * ranks them with the links hierarchy. Pure functions, no UI.
 */

import { noteNameOf } from "./roughNotes";

export interface Suggestion {
  path: string;
  /** Cosine similarity of the best-matching section, -1 to 1. */
  score: number;
  /** Below `WEAK_MATCH`: shown as a weak match. */
  weak: boolean;
  /** Where the note sits, from the top: ["Projects", "Noetic", "Ideas"]. */
  trail: string[];
}

export interface SuggestionResult {
  suggestions: Suggestion[];
  /** Set while the index is still being built: suggestions may improve. */
  progress?: { done: number; total: number };
}

/** Similarity under which a suggestion is a weak match. Tuned for all-MiniLM-L6-v2. */
export const WEAK_MATCH = 0.3;
export const SUGGESTION_COUNT = 3;

/**
 * Ranks notes for a rough note. A note's score is its best section, taken across its own sections
 * and its direct children's (children from the links hierarchy), so a parent whose own text is
 * only links ranks as well as its best child. A child that matches better than its parent ranks
 * above it, so it is suggested first.
 *
 * @param own each note's best own section score
 * @param children the links hierarchy: note → the notes it links to
 */
export function rankNotes(
  own: ReadonlyMap<string, number>,
  children: ReadonlyMap<string, readonly string[]>,
  limit = SUGGESTION_COUNT
): { path: string; score: number }[] {
  const ranked = [...own.entries()].map(([path, mine]) => {
    let score = mine;
    for (const child of children.get(path) ?? []) {
      const theirs = own.get(child);
      if (theirs !== undefined && theirs > score) score = theirs;
    }
    return { path, score, mine };
  });
  ranked.sort((a, b) => b.score - a.score || b.mine - a.mine || a.path.localeCompare(b.path));
  return ranked.slice(0, limit).map(({ path, score }) => ({ path, score }));
}

/**
 * A note's place in the hierarchy, for showing with a suggestion: the notes that link to it, up to
 * one nothing links to, then the note. A note no other note links to shows its folders instead.
 */
export function hierarchyTrail(path: string, children: ReadonlyMap<string, readonly string[]>): string[] {
  const parents = new Map<string, string[]>();
  for (const [parent, kids] of children) {
    for (const kid of kids) parents.set(kid, [...(parents.get(kid) ?? []), parent]);
  }
  const folder = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  const trail = [path];
  const seen = new Set(trail);
  for (let current = path; trail.length < 6; ) {
    const options = (parents.get(current) ?? []).filter((p) => !seen.has(p));
    if (!options.length) break;
    // A parent in the same folder is the one the notes list nests it under.
    const next = options.find((p) => folder(p) === folder(current)) ?? options.sort()[0];
    trail.unshift(next);
    seen.add(next);
    current = next;
  }
  const top = trail[0];
  const folders = folder(top) ? folder(top).split("/") : [];
  return [...folders, ...trail.map(noteNameOf)];
}

/** The suggestions to show, from each note's best own section score. */
export function suggestionsFrom(
  own: ReadonlyMap<string, number>,
  children: ReadonlyMap<string, readonly string[]>
): Suggestion[] {
  return rankNotes(own, children).map(({ path, score }) => ({
    path,
    score,
    weak: score < WEAK_MATCH,
    trail: hierarchyTrail(path, children),
  }));
}
