import { isWithin, movedPath } from "../paths";
import type { LinkIndex } from "./linkIndex";
import { retargetLinks } from "./pageLinks";

interface Files {
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

/**
 * Renames or moves a page or folder, and points every link to it at the new place. The index
 * still describes the old place afterwards: list the pages again.
 */
export async function renameWithLinks(
  from: string,
  to: string,
  files: Files,
  index: LinkIndex
): Promise<{ links: number; pages: number }> {
  let links = 0;
  let pages = 0;
  for (const source of index.pagesLinkingInto(from)) {
    // A note being renamed by its title is open and being typed in; its text is the editor's.
    if (source === from) continue;
    try {
      const { text, count } = retargetLinks(source, await files.read(source), (target) => {
        const page = index.resolve(target, source);
        return page !== null && isWithin(page, from) ? movedPath(page, from, to) : null;
      });
      if (!count) continue;
      await files.write(source, text);
      links += count;
      pages++;
    } catch (err) {
      console.error(`Failed to update the links in ${source}:`, err);
    }
  }
  await files.rename(from, to);
  return { links, pages };
}
