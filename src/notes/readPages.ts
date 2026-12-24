import { linkIndex } from "./links/linkIndex";
import { noteIndex } from "./search/noteIndex";

/** Tells what works on the text of all pages (links, search) which pages there are. */
export function pagesListed(pages: string[]): void {
  linkIndex.setPages(pages);
  noteIndex.setPages(pages);
}

/** Tells them what pages say now: read from disk, opened or typed in. */
export function pagesRead(texts: Iterable<readonly [path: string, raw: string]>): void {
  const list = [...texts];
  linkIndex.setTexts(list);
  noteIndex.setTexts(list);
}
