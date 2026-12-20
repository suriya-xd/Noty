import { findFences } from "../codeFences";
import { folderOf, isCanvas, isNote, joinPath, linkNameOf, nameOf } from "../paths";

/**
 * The links written in a page: `[[Target#Heading|Alias]]` in a note, as Obsidian writes them, and
 * the notes placed on a canvas. Links inside code are text.
 */
export interface PageLink {
  /** As written: "Plan", "Work/Plan" or "Board.canvas". linkIndex finds the page it means. */
  target: string;
  header?: string;
  alias?: string;
  /** 1-based; undefined on a canvas. */
  line?: number;
  /** The text around it. */
  context: string;
}

/** `[[target#header|alias]]`, capturing the three. */
export const WIKILINK = String.raw`\[\[([^[\]#|\r\n]+?)(?:#([^[\]|\r\n]+?))?(?:\|([^[\]\r\n]+?))?\]\]`;
const INLINE_CODE_OR_LINK = new RegExp("`[^`\\n]*?`|" + WIKILINK, "g");

type WrittenLink = Pick<PageLink, "target" | "header" | "alias">;

/** Replaces each link in Markdown text with what `write` returns for it. */
function replaceLinks(markdown: string, write: (link: WrittenLink, raw: string, at: number) => string): string {
  const lines = markdown.split("\n");
  const starts = [0];
  for (const line of lines) starts.push(starts[starts.length - 1] + line.length + 1);
  const fences = findFences(lines).map(({ from, to }) => ({ start: starts[from], end: starts[to + 1] }));
  return markdown.replace(INLINE_CODE_OR_LINK, (raw, target?: string, header?: string, alias?: string, at = 0) =>
    target === undefined || fences.some(({ start, end }) => at >= start && at < end)
      ? raw
      : write({ target: target.trim(), header: header?.trim(), alias: alias?.trim() }, raw, at)
  );
}

/** What a link reads as. */
export const linkLabel = ({ target, header, alias }: WrittenLink): string => alias || (header ? `${target} > ${header}` : target);

function linksInMarkdown(markdown: string): PageLink[] {
  const links: PageLink[] = [];
  let line = 1;
  let counted = 0;
  replaceLinks(markdown, (link, raw, at) => {
    for (; counted < at; counted++) if (markdown[counted] === "\n") line++;
    const end = markdown.indexOf("\n", at);
    const context = markdown.slice(markdown.lastIndexOf("\n", at) + 1, end < 0 ? undefined : end).trim();
    links.push({ ...link, line, context });
    return raw;
  });
  return links;
}

type CanvasNode = { type?: unknown; file?: unknown; text?: unknown };

/** A canvas file's nodes, for reading and changing in place; none when it can't be read. */
function openCanvas(json: string): { canvas: unknown; nodes: CanvasNode[] } {
  try {
    const canvas = JSON.parse(json);
    return { canvas, nodes: Array.isArray(canvas?.nodes) ? canvas.nodes : [] };
  } catch {
    return { canvas: null, nodes: [] };
  }
}

export function linksIn(path: string, text: string): PageLink[] {
  if (!isCanvas(path)) return linksInMarkdown(text);
  return openCanvas(text).nodes.flatMap((node): PageLink[] => {
    if (node.type === "file" && typeof node.file === "string" && node.file.trim()) {
      return [{ target: node.file, context: `On the canvas: ${node.file}` }];
    }
    if (node.type !== "text" || typeof node.text !== "string") return [];
    return linksInMarkdown(node.text).map((link) => ({ ...link, line: undefined }));
  });
}

/**
 * Points links somewhere else: `moved` gives the new path of the page a target means, or null to
 * leave the link alone. Headings and aliases stay as written.
 */
export function retargetLinks(
  path: string,
  text: string,
  moved: (target: string) => string | null
): { text: string; count: number } {
  let count = 0;
  const inMarkdown = (markdown: string) =>
    replaceLinks(markdown, ({ target }, raw) => {
      const to = moved(target);
      if (to === null) return raw;
      const name = isNote(target) ? nameOf(to) : linkNameOf(to);
      const written = target.includes("/") ? joinPath(folderOf(to), name) : name;
      if (written === target) return raw;
      count++;
      return raw.replace(target, () => written);
    });

  if (!isCanvas(path)) return { text: inMarkdown(text), count };
  const { canvas, nodes } = openCanvas(text);
  for (const node of nodes) {
    if (node.type === "text" && typeof node.text === "string") node.text = inMarkdown(node.text);
    const to = node.type === "file" && typeof node.file === "string" ? moved(node.file) : null;
    if (to !== null && to !== node.file) {
      node.file = to;
      count++;
    }
  }
  return { text: count ? JSON.stringify(canvas, null, 2) : text, count };
}

/**
 * Turns links into ones a Markdown renderer knows: `[Alias](wikilink:Target?header=Heading)`.
 * MarkdownViewer draws those.
 */
export const linksToMarkdown = (markdown: string): string =>
  replaceLinks(markdown, (link) => {
    const query = link.header ? `?${new URLSearchParams({ header: link.header })}` : "";
    return `[${linkLabel(link)}](wikilink:${encodeURIComponent(link.target)}${query})`;
  });
