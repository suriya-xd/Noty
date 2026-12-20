/**
 * A note's title is its file name, shown as an editable inline title above the text (see
 * editor/inlineTitle.ts). This maps a typed title to a legal file name.
 */

const MAX_NAME_LENGTH = 120;

/**
 * The file name (without extension) a title maps to. Characters a file name can't hold, or that
 * would break `[[wikilinks]]`, are dropped. Returns "" when nothing usable is left.
 */
export function fileNameFromTitle(title: string): string {
  return title
    .replace(/[\\/:*?"<>|[\]#^\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|[. ]+$/g, "")
    .slice(0, MAX_NAME_LENGTH)
    .trim();
}
