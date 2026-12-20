import { folderOf, isNote, isWithin, joinPath, nameOf, titleOf } from "../paths";
import { linksIn } from "./pageLinks";
import type { PageLink } from "./pageLinks";

/**
 * Finds the page a link means, for every part of the app: an exact path, then a path from the
 * linking page's folder, then any page with that name (the shortest path wins). Case is ignored.
 * A target without an extension can mean a note or a canvas.
 */
export function makeResolver(pages: string[]): (target: string, from?: string) => string | null {
  const byPath = new Map<string, string>();
  const byName = new Map<string, string>();
  const addName = (name: string, page: string) => {
    const key = name.toLowerCase();
    const best = byName.get(key);
    if (best === undefined || page.length < best.length) byName.set(key, page);
  };
  for (const page of pages) {
    const key = page.toLowerCase();
    byPath.set(key, page);
    if (isNote(page)) byPath.set(key.slice(0, -".md".length), page);
    addName(nameOf(page), page);
    addName(titleOf(page), page);
  }
  return (target, from = "") => {
    const wanted = target.trim().replace(/^\.\//, "").toLowerCase();
    if (!wanted) return null;
    return (
      byPath.get(wanted) ??
      byPath.get(joinPath(folderOf(from).toLowerCase(), wanted)) ??
      byName.get(nameOf(wanted)) ??
      null
    );
  };
}

/** Which page links to which, kept up to date as notes are listed, opened and typed in. */
export class LinkIndex {
  private links = new Map<string, PageLink[]>();
  private resolver = makeResolver([]);
  /** Page → the pages that link to it; worked out when next asked for. */
  private linkedBy: Map<string, Set<string>> | null = null;
  private listeners = new Set<() => void>();
  /** Advances whenever a link may lead somewhere else. */
  version = 0;

  /** Every page there is. Links of pages no longer among them are forgotten. */
  setPages(pages: string[]): void {
    this.resolver = makeResolver(pages);
    const present = new Set(pages);
    for (const path of [...this.links.keys()]) if (!present.has(path)) this.links.delete(path);
    this.changed();
  }

  setTexts(texts: Iterable<readonly [path: string, text: string]>): void {
    const targets = (links: PageLink[] = []) => links.map((l) => l.target).join("\n");
    let isChanged = false;
    for (const [path, text] of texts) {
      const links = linksIn(path, text);
      if (targets(links) !== targets(this.links.get(path))) isChanged = true;
      this.links.set(path, links);
    }
    if (isChanged) this.changed();
  }

  /** The page `target` means when written in `from`, or null when there is none yet. */
  resolve(target: string, from?: string): string | null {
    return this.resolver(target, from);
  }

  linksFrom(path: string): PageLink[] {
    return this.links.get(path) ?? [];
  }

  linksTo(path: string): { source: string; link: PageLink }[] {
    if (!this.linkedBy) {
      this.linkedBy = new Map();
      for (const [source, links] of this.links) {
        for (const { target } of links) {
          const page = this.resolve(target, source);
          if (page === null) continue;
          const sources = this.linkedBy.get(page) ?? new Set();
          this.linkedBy.set(page, sources.add(source));
        }
      }
    }
    return [...(this.linkedBy.get(path) ?? [])].flatMap((source) =>
      this.linksFrom(source)
        .filter((link) => this.resolve(link.target, source) === path)
        .map((link) => ({ source, link }))
    );
  }

  /** The pages with a link to this page or, for a folder, to anything in it. */
  pagesLinkingInto(path: string): string[] {
    return [...this.links]
      .filter(([source, links]) => links.some((l) => isWithin(this.resolve(l.target, source) ?? "", path)))
      .map(([source]) => source);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    this.linkedBy = null;
    this.version++;
    this.listeners.forEach((listener) => listener());
  }
}

/** The open notes folder's links. */
export const linkIndex = new LinkIndex();
