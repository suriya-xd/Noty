import { RangeSetBuilder, Facet } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { vaultIndex } from "../utils/wikilinks/vaultIndex";
import { resolveImageUrl } from "../services/noeticBridge";
import { findLinksInLine } from "./editorCommands";
import { isTableLine } from "./markdownTables";

export interface LivePreviewConfig {
  vaultPath: string;
  onPreviewImage?: (src: string, alt?: string, title?: string) => void;
  /**
   * Never show Markdown markers ("#", "**", "*", ">", list bullets), not even on the line being
   * edited. Used by canvas cards, which show formatted text only.
   */
  alwaysHideMarkers?: boolean;
}

export const livePreviewConfigFacet = Facet.define<LivePreviewConfig, LivePreviewConfig>({
  combine: (values) => values[values.length - 1] || { vaultPath: "" },
});

// Interactive Checkbox Widget
class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean, readonly pos: number) {
    super();
  }

  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "cm-md-checkbox-wrap";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = this.checked;
    input.className = "cm-md-checkbox";

    input.onmousedown = (e) => {
      e.stopPropagation();
    };

    input.onclick = (e) => {
      e.stopPropagation();
      const nextChar = this.checked ? " " : "x";
      view.dispatch({
        changes: { from: this.pos, to: this.pos + 1, insert: nextChar },
      });
    };

    wrap.appendChild(input);
    return wrap;
  }

  ignoreEvent() {
    return false;
  }
}

// Visual Horizontal Rule Widget
// "•" shown in place of a "- ", "* " or "+ " list marker
class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-md-bullet";
    span.textContent = "• ";
    return span;
  }
}

class HrWidget extends WidgetType {
  toDOM(): HTMLElement {
    const hr = document.createElement("div");
    hr.className = "cm-md-hr-widget";
    return hr;
  }
}

// Image sizes are stored in the Markdown itself, Obsidian-style: `![alt|320](path)` or
// `![[image.png|320]]`, so a resized image looks the same on every device.
const MIN_IMAGE_WIDTH = 80;

/** Splits a trailing `|<width>` (or `|<width>x<height>`) off an image label. */
function splitImageSize(label: string): { label: string; width: number | null } {
  const m = /^(.*?)(?:^|\|)\s*(\d{2,4})(?:x\d{1,4})?\s*$/.exec(label);
  if (!m) return { label: label.trim(), width: null };
  return { label: m[1].trim(), width: Number(m[2]) };
}

/** Rewrites the image Markdown that starts at or around `pos` so it carries `width`. */
function writeImageWidth(view: EditorView, pos: number, width: number): void {
  const line = view.state.doc.lineAt(pos);
  const offset = pos - line.from;
  const patterns: { re: RegExp; build: (m: RegExpExecArray) => string }[] = [
    {
      re: /!\[\[([^[\]#|\r\n]+?)(?:\|([^[\]\r\n]+?))?\]\]/g,
      build: (m) => {
        const label = m[2] ? splitImageSize(m[2]).label : "";
        return `![[${m[1]}${label ? `|${label}` : ""}|${width}]]`;
      },
    },
    {
      re: /!\[([^\]]*?)\]\(([^)\r\n]+?)\)/g,
      build: (m) => {
        const label = splitImageSize(m[1]).label;
        return `![${label}|${width}](${m[2]})`;
      },
    },
  ];
  for (const { re, build } of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(line.text)) !== null) {
      if (offset >= m.index && offset <= m.index + m[0].length) {
        view.dispatch({
          changes: { from: line.from + m.index, to: line.from + m.index + m[0].length, insert: build(m) },
          userEvent: "input.resize-image",
        });
        return;
      }
    }
  }
}

// Interactive Live Preview Image Card Widget
class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly width: number | null,
    readonly onPreview?: (src: string, alt?: string) => void
  ) {
    super();
  }

  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt && other.width === this.width;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-image-card my-3 block select-none max-w-full";

    const inner = document.createElement("div");
    inner.className =
      "relative inline-block max-w-full rounded-xl overflow-hidden border border-rule-2 bg-leaf hover:border-purple-500/60 shadow-lg hover:shadow-purple-500/10 transition-colors cursor-pointer group";

    const img = document.createElement("img");
    img.src = this.src;
    img.alt = this.alt;
    img.draggable = false;
    img.className = "max-w-full object-contain rounded-xl block bg-page/60";
    img.loading = "lazy";
    const applyWidth = (w: number | null) => {
      if (w) {
        img.style.width = `${w}px`;
        img.style.maxHeight = "none";
      } else {
        img.style.width = "";
        img.style.maxHeight = "460px";
      }
    };
    applyWidth(this.width);

    // Overlay on hover
    const overlay = document.createElement("div");
    overlay.className =
      "absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none";
    overlay.innerHTML = `
      <span class="px-3 py-1.5 bg-leaf/90 border border-purple-500/40 rounded-lg shadow-xl backdrop-blur-md flex items-center gap-1.5 text-purple-200 text-xs font-medium">
        <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-purple-400"><path d="M15 3h6v6"></path><path d="M9 21H3v-6"></path><path d="M21 3l-7 7"></path><path d="M3 21l7-7"></path></svg>
        <span>Click to Preview</span>
      </span>
    `;

    // Resize handle (bottom-right corner). Dragging previews the new width live; releasing
    // writes it into the Markdown. Pointer events cover mouse, pen and touch.
    const handle = document.createElement("div");
    handle.className = "cm-md-image-resize";
    handle.title = "Drag to resize. Double-click to reset.";
    handle.setAttribute("role", "slider");
    handle.setAttribute("aria-label", "Resize image");

    const sizeBadge = document.createElement("div");
    sizeBadge.className = "cm-md-image-size";

    let dragging = false;
    let startX = 0;
    let startWidth = 0;
    let nextWidth = 0;

    const clampWidth = (w: number) => {
      const max = wrap.clientWidth || view.contentDOM.clientWidth || 2000;
      return Math.round(Math.max(MIN_IMAGE_WIDTH, Math.min(max, w)));
    };

    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      startX = e.clientX;
      startWidth = img.getBoundingClientRect().width;
      nextWidth = Math.round(startWidth);
      handle.setPointerCapture(e.pointerId);
      inner.classList.add("cm-md-image-resizing");
    });
    handle.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      e.preventDefault();
      nextWidth = clampWidth(startWidth + (e.clientX - startX));
      applyWidth(nextWidth);
      sizeBadge.textContent = `${nextWidth}px`;
    });
    const finish = (e: PointerEvent, commit: boolean) => {
      if (!dragging) return;
      dragging = false;
      inner.classList.remove("cm-md-image-resizing");
      if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      if (commit && Math.abs(nextWidth - startWidth) >= 2) {
        writeImageWidth(view, view.posAtDOM(wrap), nextWidth);
      } else {
        applyWidth(this.width);
      }
    };
    handle.addEventListener("pointerup", (e) => finish(e, true));
    handle.addEventListener("pointercancel", (e) => finish(e, false));
    // The handle sits on top of the image; its clicks must not open the preview.
    handle.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    handle.addEventListener("dblclick", (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Back to natural size: drop the stored width.
      const pos = view.posAtDOM(wrap);
      const line = view.state.doc.lineAt(pos);
      const cleaned = line.text
        .replace(/(!\[\[[^[\]\r\n]*?)\|\s*\d{2,4}(?:x\d{1,4})?\s*(\]\])/g, "$1$2")
        .replace(/(!\[[^\]]*?)\|\s*\d{2,4}(?:x\d{1,4})?\s*(\]\()/g, "$1$2");
      if (cleaned !== line.text) {
        view.dispatch({ changes: { from: line.from, to: line.to, insert: cleaned } });
      }
    });

    inner.appendChild(img);
    inner.appendChild(overlay);
    inner.appendChild(sizeBadge);
    inner.appendChild(handle);

    inner.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.onPreview) {
        this.onPreview(this.src, this.alt);
      }
    };

    wrap.appendChild(inner);

    if (this.alt) {
      const caption = document.createElement("div");
      caption.className = "text-center text-[11px] text-zinc-400 mt-1.5 font-mono italic";
      caption.textContent = this.alt;
      wrap.appendChild(caption);
    }

    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

// Line Decorations
const h1Line = Decoration.line({ class: "cm-md-line cm-md-h1" });
const h2Line = Decoration.line({ class: "cm-md-line cm-md-h2" });
const h3Line = Decoration.line({ class: "cm-md-line cm-md-h3" });
const h4Line = Decoration.line({ class: "cm-md-line cm-md-h4" });
const h5Line = Decoration.line({ class: "cm-md-line cm-md-h5" });
const h6Line = Decoration.line({ class: "cm-md-line cm-md-h6" });
const quoteLine = Decoration.line({ class: "cm-md-line cm-md-quote" });
const taskDoneLine = Decoration.line({ class: "cm-md-line cm-md-task-done" });
const codeBlockLine = Decoration.line({ class: "cm-md-line cm-md-codeblock" });

// Mark / Replace Decorations
const hideDeco = Decoration.replace({});
const markerActive = Decoration.mark({ class: "cm-md-marker-active" });
const boldDeco = Decoration.mark({ class: "cm-md-bold" });
const italicDeco = Decoration.mark({ class: "cm-md-italic" });
const inlineCodeDeco = Decoration.mark({ class: "cm-md-inline-code" });
const strikeDeco = Decoration.mark({ class: "cm-md-strikethrough" });
/** A link's Markdown while the cursor is inside it (being edited). */
const linkSourceDeco = Decoration.mark({ class: "cm-md-link-source" });
/** A web link shown as a hyperlink; clicking it opens `data-href` (see Editor.tsx). */
const linkDeco = (url: string, clickable = true) =>
  Decoration.mark({
    class: "cm-md-link",
    attributes: clickable ? { "data-href": url, title: url } : { title: url },
  });

interface InlineSpan {
  from: number;
  to: number;
  deco: Decoration;
}

function collectInlineSpans(
  text: string,
  lineFrom: number,
  isCursorOnLine: boolean,
  selection: EditorView["state"]["selection"],
  vaultPath: string,
  onPreviewImage?: (src: string, alt?: string) => void
): InlineSpan[] {
  const spans: InlineSpan[] = [];
  const occupied = new Array(text.length).fill(false);

  // 1. Obsidian Image Embeds: ![[image.png]] or ![[image.png|Alt Text]]
  const obsidianImgRegex = /!\[\[([^[\]#|\r\n]+?)(?:\|([^[\]\r\n]+?))?\]\]/g;
  let oim: RegExpExecArray | null;
  while ((oim = obsidianImgRegex.exec(text)) !== null) {
    const start = oim.index;
    const end = start + oim[0].length;
    let hasClash = false;
    for (let i = start; i < end; i++) {
      if (occupied[i]) {
        hasClash = true;
        break;
      }
    }
    if (hasClash) continue;
    for (let i = start; i < end; i++) occupied[i] = true;

    const rawTarget = oim[1].trim();
    const sized = splitImageSize(oim[2] ?? "");
    const alt = sized.label || rawTarget.split("/").pop() || "";
    const resolved = resolveImageUrl(rawTarget, vaultPath);

    const isCursorInside = selection.ranges.some(
      (r) => r.from <= lineFrom + end && r.to >= lineFrom + start
    );

    if (!isCursorInside) {
      spans.push({
        from: lineFrom + start,
        to: lineFrom + end,
        deco: Decoration.replace({
          widget: new ImageWidget(resolved, alt, sized.width, onPreviewImage),
        }),
      });
    }
  }

  // 2. Standard Markdown Images: ![alt](url_or_path)
  const mdImgRegex = /!\[([^\]]*?)\]\(([^)\r\n]+?)\)/g;
  let mim: RegExpExecArray | null;
  while ((mim = mdImgRegex.exec(text)) !== null) {
    const start = mim.index;
    const end = start + mim[0].length;
    let hasClash = false;
    for (let i = start; i < end; i++) {
      if (occupied[i]) {
        hasClash = true;
        break;
      }
    }
    if (hasClash) continue;
    for (let i = start; i < end; i++) occupied[i] = true;

    const sized = splitImageSize(mim[1]);
    const alt = sized.label;
    const rawSrc = mim[2].trim();
    const resolved = resolveImageUrl(rawSrc, vaultPath);

    const isCursorInside = selection.ranges.some(
      (r) => r.from <= lineFrom + end && r.to >= lineFrom + start
    );

    if (!isCursorInside) {
      spans.push({
        from: lineFrom + start,
        to: lineFrom + end,
        deco: Decoration.replace({
          widget: new ImageWidget(resolved, alt, sized.width, onPreviewImage),
        }),
      });
    }
  }

  // 3. Wikilinks (processed after images to avoid matching ![[ as [[)
  const wikilinkRegex = /(?<!\!)\[\[([^[\]#|\r\n]+?)(?:#([^[\]|\r\n]+?))?(?:\|([^[\]\r\n]+?))?\]\]/g;
  let wm: RegExpExecArray | null;
  while ((wm = wikilinkRegex.exec(text)) !== null) {
    const start = wm.index;
    const end = start + wm[0].length;
    let hasClash = false;
    for (let i = start; i < end; i++) {
      if (occupied[i]) {
        hasClash = true;
        break;
      }
    }
    if (hasClash) continue;
    for (let i = start; i < end; i++) occupied[i] = true;

    const target = wm[1].trim();
    const header = wm[2]?.trim();
    const alias = wm[3]?.trim();
    const isResolved = Boolean(vaultIndex.resolve(target));

    const deco = Decoration.mark({
      class: isResolved
        ? "cm-md-wikilink text-sky-400 underline underline-offset-2 decoration-sky-500/40 font-medium cursor-pointer hover:text-sky-300"
        : "cm-md-wikilink-unresolved text-zinc-400 border-b border-dashed border-zinc-500/80 font-medium cursor-pointer hover:text-amber-300",
      attributes: {
        "data-wikilink-target": target,
        ...(header ? { "data-wikilink-header": header } : {}),
        title: isResolved
          ? `Click to open ${target}${header ? ` > ${header}` : ""}`
          : `Click to create ${target}`,
      },
    });

    if (alias) {
      spans.push({ from: lineFrom + start, to: lineFrom + start + 2, deco: hideDeco });
      const pipePos = wm[0].indexOf("|");
      spans.push({ from: lineFrom + start + 2, to: lineFrom + start + pipePos + 1, deco: hideDeco });
      spans.push({ from: lineFrom + start + pipePos + 1, to: lineFrom + end - 2, deco });
      spans.push({ from: lineFrom + end - 2, to: lineFrom + end, deco: hideDeco });
    } else {
      spans.push({ from: lineFrom + start, to: lineFrom + start + 2, deco: hideDeco });
      spans.push({ from: lineFrom + start + 2, to: lineFrom + end - 2, deco });
      spans.push({ from: lineFrom + end - 2, to: lineFrom + end, deco: hideDeco });
    }
  }

  // 3b. Web links: `[text](url)`, `<url>` and bare addresses look and act like hyperlinks. The
  // Markdown around a link's text is hidden until the cursor is inside the link.
  const codeSpans = [...text.matchAll(/`[^`\n]+`/g)].map((m) => [m.index!, m.index! + m[0].length]);
  for (const link of findLinksInLine(text)) {
    const start = link.from;
    const end = link.to;
    // Addresses inside `inline code` stay code.
    if (codeSpans.some(([a, b]) => start < b && end > a)) continue;
    let hasClash = false;
    for (let i = start; i < end; i++) {
      if (occupied[i]) {
        hasClash = true;
        break;
      }
    }
    if (hasClash) continue;
    for (let i = start; i < end; i++) occupied[i] = true;

    const deco = linkDeco(link.url);
    const isCursorInside = selection.ranges.some(
      (r) => r.from <= lineFrom + end && r.to >= lineFrom + start
    );
    const raw = text.slice(start, end);

    if (raw.startsWith("[")) {
      const labelEnd = raw.search(/(?<!\\)\]\(/);
      if (isCursorInside || labelEnd <= 1) {
        spans.push({ from: lineFrom + start, to: lineFrom + end, deco: linkSourceDeco });
        continue;
      }
      spans.push({ from: lineFrom + start, to: lineFrom + start + 1, deco: hideDeco });
      spans.push({ from: lineFrom + start + 1, to: lineFrom + start + labelEnd, deco });
      spans.push({ from: lineFrom + start + labelEnd, to: lineFrom + end, deco: hideDeco });
    } else if (raw.startsWith("<") && !isCursorInside) {
      spans.push({ from: lineFrom + start, to: lineFrom + start + 1, deco: hideDeco });
      spans.push({ from: lineFrom + start + 1, to: lineFrom + end - 1, deco });
      spans.push({ from: lineFrom + end - 1, to: lineFrom + end, deco: hideDeco });
    } else {
      // A bare address is its own text, so while the cursor is in it a click must place the
      // cursor (to edit it) rather than open it.
      spans.push({ from: lineFrom + start, to: lineFrom + end, deco: isCursorInside ? linkDeco(link.url, false) : deco });
    }
  }

  // 4. Inline text formatting (bold, italic, code, strike) only when cursor is NOT on the line
  if (!isCursorOnLine) {
    const findMatches = (
      regex: RegExp,
      markerLen: number,
      contentDeco: Decoration
    ) => {
      let m: RegExpExecArray | null;
      regex.lastIndex = 0;
      while ((m = regex.exec(text)) !== null) {
        const start = m.index;
        const end = start + m[0].length;

        let hasClash = false;
        for (let i = start; i < end; i++) {
          if (occupied[i]) {
            hasClash = true;
            break;
          }
        }
        if (hasClash) continue;

        for (let i = start; i < end; i++) occupied[i] = true;

        const innerLen = m[1].length;
        // Hide opening marker
        spans.push({
          from: lineFrom + start,
          to: lineFrom + start + markerLen,
          deco: hideDeco,
        });
        // Style formatted content
        spans.push({
          from: lineFrom + start + markerLen,
          to: lineFrom + start + markerLen + innerLen,
          deco: contentDeco,
        });
        // Hide closing marker
        spans.push({
          from: lineFrom + end - markerLen,
          to: lineFrom + end,
          deco: hideDeco,
        });
      }
    };

    // Inline code (highest priority)
    findMatches(/`([^`\n]+)`/g, 1, inlineCodeDeco);
    // Bold (**text**)
    findMatches(/\*\*([^*\n]+)\*\*/g, 2, boldDeco);
    // Strikethrough (~~text~~)
    findMatches(/~~([^~\n]+)~~/g, 2, strikeDeco);
    // Italic (*text*)
    findMatches(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, 1, italicDeco);
  }

  spans.sort((a, b) => a.from - b.from);
  return spans;
}

function buildLivePreviewDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  const selection = view.state.selection;
  const config = view.state.facet(livePreviewConfigFacet);

  let insideCodeBlock = false;

  for (const { from, to } of view.visibleRanges) {
    let pos = from;

    while (pos <= to) {
      const line = doc.lineAt(pos);
      const text = line.text;
      const isCursorOnLine =
        !config.alwaysHideMarkers &&
        selection.ranges.some((r) => r.from <= line.to && r.to >= line.from);

      // 1. Code fence check (```)
      if (/^```/.test(text.trim())) {
        insideCodeBlock = !insideCodeBlock;
        builder.add(line.from, line.from, codeBlockLine);
        pos = line.to + 1;
        continue;
      }

      if (insideCodeBlock) {
        builder.add(line.from, line.from, codeBlockLine);
        pos = line.to + 1;
        continue;
      }

      // Tables are drawn by markdownTables.ts; their source is left as typed.
      if (isTableLine(view.state, line.number)) {
        pos = line.to + 1;
        continue;
      }

      // 2. Headings (# Heading)
      const headingMatch = text.match(/^(#{1,6})\s(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const hashEnd = line.from + level + 1; // includes trailing space

        switch (level) {
          case 1:
            builder.add(line.from, line.from, h1Line);
            break;
          case 2:
            builder.add(line.from, line.from, h2Line);
            break;
          case 3:
            builder.add(line.from, line.from, h3Line);
            break;
          case 4:
            builder.add(line.from, line.from, h4Line);
            break;
          case 5:
            builder.add(line.from, line.from, h5Line);
            break;
          case 6:
            builder.add(line.from, line.from, h6Line);
            break;
        }

        // Hide "# " completely when cursor is not on this line!
        if (isCursorOnLine) {
          builder.add(line.from, hashEnd, markerActive);
        } else {
          builder.add(line.from, hashEnd, hideDeco);
        }

        pos = line.to + 1;
        continue;
      }

      // 3. Blockquotes (> Quote)
      if (/^>\s?(.*)$/.test(text)) {
        builder.add(line.from, line.from, quoteLine);
        const markerEnd = text.startsWith("> ") ? line.from + 2 : line.from + 1;

        // Hide "> " completely when cursor is not on this line!
        if (isCursorOnLine) {
          builder.add(line.from, markerEnd, markerActive);
        } else {
          builder.add(line.from, markerEnd, hideDeco);
        }

        pos = line.to + 1;
        continue;
      }

      // 4. Task lists (- [ ] or - [x])
      const taskMatch = text.match(/^(\s*[-*+]\s+)\[([ xX])\]/);
      if (taskMatch) {
        const prefixLen = taskMatch[1].length;
        const bracketFrom = line.from + prefixLen;
        const bracketTo = bracketFrom + 3;
        const isChecked = taskMatch[2].toLowerCase() === "x";

        if (isChecked) {
          builder.add(line.from, line.from, taskDoneLine);
        }

        const isCursorInsideCheckbox = selection.ranges.some(
          (r) => r.from <= bracketTo && r.to >= bracketFrom
        );

        if (!isCursorInsideCheckbox) {
          builder.add(
            bracketFrom,
            bracketTo,
            Decoration.replace({
              widget: new CheckboxWidget(isChecked, bracketFrom + 1),
            })
          );
        }

        pos = line.to + 1;
        continue;
      }

      // 5. Horizontal rules (---, ***, ___)
      if (/^(---|---|\*\*\*|___)\s*$/.test(text)) {
        if (!isCursorOnLine) {
          builder.add(
            line.from,
            line.to,
            Decoration.replace({
              widget: new HrWidget(),
            })
          );
        }
        pos = line.to + 1;
        continue;
      }

      // 6. Bulleted lists: shown as "•" when markers are always hidden
      const bulletMatch = config.alwaysHideMarkers ? text.match(/^(\s*)([-*+])\s/) : null;
      let inlineOffset = 0;
      if (bulletMatch) {
        const markerFrom = line.from + bulletMatch[1].length;
        builder.add(markerFrom, markerFrom + 2, Decoration.replace({ widget: new BulletWidget() }));
        inlineOffset = bulletMatch[0].length;
      }

      // 7. Inline Formatting & Images (after any bullet, so ranges stay in order)
      if (text.length > inlineOffset) {
        const inlineSpans = collectInlineSpans(
          text.slice(inlineOffset),
          line.from + inlineOffset,
          isCursorOnLine,
          selection,
          config.vaultPath,
          config.onPreviewImage
        );
        for (const span of inlineSpans) {
          builder.add(span.from, span.to, span.deco);
        }
      }

      pos = line.to + 1;
    }
  }

  return builder.finish();
}

export const obsidianLivePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildLivePreviewDecorations(view);
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged
      ) {
        this.decorations = buildLivePreviewDecorations(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  }
);

// Obsidian Live Preview Theme Styles
export const obsidianTheme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "15px",
    backgroundColor: "var(--color-page)",
    color: "var(--color-ink)",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"',
  },
  ".cm-scroller": {
    fontFamily: "inherit",
    overflow: "auto",
    padding: "0",
  },
  ".cm-content": {
    maxWidth: "860px",
    margin: "0 auto",
    padding: "32px 32px 120px 32px",
    lineHeight: "1.75",
    caretColor: "var(--md-accent, #38bdf8)",
  },
  ".cm-line": {
    padding: "2px 0",
    wordBreak: "break-word",
  },
  ".cm-gutters": {
    display: "none", // Clean distraction-free document layout
  },
  ".cm-activeLine": {
    backgroundColor: "transparent",
  },
  "&.cm-focused .cm-cursor": {
    borderLeftColor: "var(--md-accent, #38bdf8)",
    borderLeftWidth: "2px",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "rgba(56, 189, 248, 0.25) !important",
  },

  // Headings.
  // Spacing around heading lines is PADDING, never margin: CodeMirror measures line boxes to place
  // the cursor, and vertical margins on a line are invisible to it. With margins, arrow keys and
  // clicks landed on the wrong line (Arrow Up from the last line could jump to the first heading).
  // The underline is drawn as a background so it can sit above the bottom padding.
  ".cm-md-h1": {
    fontSize: "2.1rem !important",
    fontWeight: "800 !important",
    color: "var(--md-strong, #ffffff) !important",
    letterSpacing: "-0.025em !important",
    lineHeight: "1.3 !important",
    paddingTop: "28px !important",
    paddingBottom: "22px !important",
    backgroundImage: "linear-gradient(var(--color-rule-2), var(--color-rule-2)) !important",
    backgroundSize: "100% 1px !important",
    backgroundPosition: "0 calc(100% - 14px) !important",
    backgroundRepeat: "no-repeat !important",
  },
  ".cm-md-h2": {
    fontSize: "1.6rem !important",
    fontWeight: "700 !important",
    color: "var(--md-h2, #7dd3fc) !important",
    letterSpacing: "-0.02em !important",
    lineHeight: "1.35 !important",
    paddingTop: "24px !important",
    paddingBottom: "18px !important",
    backgroundImage: "linear-gradient(rgba(48, 54, 61, 0.5), rgba(48, 54, 61, 0.5)) !important",
    backgroundSize: "100% 1px !important",
    backgroundPosition: "0 calc(100% - 12px) !important",
    backgroundRepeat: "no-repeat !important",
  },
  ".cm-md-h3": {
    fontSize: "1.3rem !important",
    fontWeight: "600 !important",
    color: "var(--md-h3, #a5b4fc) !important",
    letterSpacing: "-0.015em !important",
    lineHeight: "1.4 !important",
    paddingTop: "20px !important",
    paddingBottom: "8px !important",
  },
  ".cm-md-h4": {
    fontSize: "1.12rem !important",
    fontWeight: "600 !important",
    color: "var(--md-h4, #c4b5fd) !important",
    paddingTop: "16px !important",
    paddingBottom: "6px !important",
  },
  ".cm-md-h5": {
    fontSize: "1.0rem !important",
    fontWeight: "600 !important",
    color: "var(--md-text-2, #e2e8f0) !important",
    paddingTop: "14px !important",
    paddingBottom: "4px !important",
  },
  ".cm-md-h6": {
    fontSize: "0.85rem !important",
    fontWeight: "600 !important",
    color: "var(--md-dim, #94a3b8) !important",
    textTransform: "uppercase !important",
    letterSpacing: "0.06em !important",
    paddingTop: "12px !important",
    paddingBottom: "4px !important",
  },

  // Syntax Marker Active Pill (shown only while editing on that line)
  ".cm-md-marker-active": {
    color: "var(--md-accent, #38bdf8) !important",
    opacity: "1 !important",
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important',
    fontSize: "0.88em !important",
    fontWeight: "600 !important",
    backgroundColor: "rgba(56, 189, 248, 0.15) !important",
    padding: "1px 5px !important",
    borderRadius: "4px !important",
    marginRight: "6px !important",
  },

  // Inline formatting classes
  ".cm-md-bold": {
    fontWeight: "700 !important",
    color: "var(--md-strong, #ffffff) !important",
  },
  ".cm-md-italic": {
    fontStyle: "italic !important",
    color: "var(--md-text-2, #e2e8f0) !important",
  },
  ".cm-md-strikethrough": {
    textDecoration: "line-through !important",
    color: "var(--md-dim, #94a3b8) !important",
  },
  ".cm-md-inline-code": {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important',
    fontSize: "0.9em !important",
    backgroundColor: "rgba(22, 27, 34, 0.9) !important",
    border: "1px solid var(--color-rule-2) !important",
    color: "var(--md-accent-2, #7dd3fc) !important",
    padding: "1.5px 5px !important",
    borderRadius: "5px !important",
  },

  // Blockquotes
  ".cm-md-quote": {
    borderLeft: "3px solid var(--md-accent, #38bdf8) !important",
    backgroundColor: "rgba(56, 189, 248, 0.04) !important",
    paddingLeft: "14px !important",
    fontStyle: "italic !important",
    color: "var(--md-quote, #cbd5e1) !important",
    borderRadius: "0 6px 6px 0 !important",
  },

  // Task List
  ".cm-md-checkbox-wrap": {
    display: "inline-flex !important",
    alignItems: "center !important",
    justifyContent: "center !important",
    marginRight: "6px !important",
    verticalAlign: "middle !important",
  },
  ".cm-md-checkbox": {
    appearance: "none !important",
    width: "16px !important",
    height: "16px !important",
    border: "1.5px solid var(--color-faint) !important",
    borderRadius: "4px !important",
    backgroundColor: "var(--color-leaf) !important",
    cursor: "pointer !important",
    position: "relative !important",
    margin: "0 !important",
    transition: "all 0.15s ease !important",
    "&:checked": {
      backgroundColor: "var(--md-check, #0284c7) !important",
      borderColor: "var(--md-accent, #38bdf8) !important",
      "&::after": {
        content: '"" !important',
        position: "absolute !important",
        left: "4.5px !important",
        top: "1.5px !important",
        width: "4px !important",
        height: "8px !important",
        border: "solid white !important",
        borderWidth: "0 2px 2px 0 !important",
        transform: "rotate(45deg) !important",
      },
    },
    "&:hover": {
      borderColor: "var(--md-accent, #38bdf8) !important",
      boxShadow: "0 0 8px rgba(56, 189, 248, 0.3) !important",
    },
  },
  ".cm-md-task-done": {
    color: "var(--color-soft) !important",
    textDecoration: "line-through !important",
    textDecorationColor: "var(--md-dimmer, #64748b) !important",
  },

  // Horizontal Rule
  ".cm-md-hr-widget": {
    height: "1px !important",
    backgroundColor: "var(--color-rule-2) !important",
    margin: "24px 0 !important",
    width: "100% !important",
  },

  // Code Block lines
  ".cm-md-codeblock": {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important',
    fontSize: "13.5px !important",
    backgroundColor: "var(--color-leaf) !important",
    paddingLeft: "16px !important",
    paddingRight: "16px !important",
    lineHeight: "1.6 !important",
    color: "var(--md-accent-2, #7dd3fc) !important",
  },

  // Wikilinks
  ".cm-md-wikilink": {
    cursor: "pointer !important",
    color: "var(--md-accent, #38bdf8) !important",
    textDecoration: "underline !important",
    textUnderlineOffset: "3px !important",
    "&:hover": {
      color: "var(--md-accent-2, #7dd3fc) !important",
      textDecorationColor: "var(--md-accent-2, #7dd3fc) !important",
    },
  },
  ".cm-md-wikilink-unresolved": {
    cursor: "pointer !important",
    color: "var(--md-dim, #94a3b8) !important",
    borderBottom: "1px dashed var(--md-dimmer, #64748b) !important",
    "&:hover": {
      color: "var(--color-amber-300) !important",
      borderColor: "var(--color-amber-500) !important",
    },
  },

  // Web links: styled like a web page's hyperlinks, a little apart from note links.
  ".cm-md-link": {
    cursor: "pointer",
    color: "var(--md-link, #58a6ff) !important",
    textDecoration: "underline !important",
    textDecorationColor: "rgba(88, 166, 255, 0.45) !important",
    textUnderlineOffset: "3px !important",
    textDecorationThickness: "1px !important",
    overflowWrap: "anywhere",
    "&:hover": {
      color: "var(--md-link-hover, #79c0ff) !important",
      textDecorationColor: "var(--md-link-hover, #79c0ff) !important",
    },
  },
  ".cm-md-link-source": {
    color: "var(--color-soft)",
    overflowWrap: "anywhere",
  },

  // Live Preview Image Cards
  ".cm-md-image-card": {
    display: "block !important",
    maxWidth: "100% !important",
    margin: "16px 0 !important",
  },
  ".cm-md-image-card img": {
    borderRadius: "12px !important",
    maxWidth: "100% !important",
    boxShadow: "0 4px 20px rgba(0, 0, 0, 0.4) !important",
  },
});

