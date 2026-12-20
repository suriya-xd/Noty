import { CanvasNode, CanvasSide, Point, Rect, ViewportState } from "./types";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4.0;
const GRID_SIZE = 16;

export function screenToWorld(screenPoint: Point, viewport: ViewportState): Point {
  return {
    x: (screenPoint.x - viewport.panX) / viewport.zoom,
    y: (screenPoint.y - viewport.panY) / viewport.zoom,
  };
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function zoomTowardPoint(
  currentViewport: ViewportState,
  screenPoint: Point,
  nextZoom: number
): ViewportState {
  const targetZoom = clampZoom(nextZoom);
  if (targetZoom === currentViewport.zoom) return currentViewport;

  const worldUnderCursor = screenToWorld(screenPoint, currentViewport);

  const panX = screenPoint.x - worldUnderCursor.x * targetZoom;
  const panY = screenPoint.y - worldUnderCursor.y * targetZoom;

  return {
    panX,
    panY,
    zoom: targetZoom,
  };
}

export function snapToGrid(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

export function getNodeSidePoint(
  node: { x: number; y: number; width: number; height: number },
  side: CanvasSide
): Point {
  switch (side) {
    case "top":
      return { x: node.x + node.width / 2, y: node.y };
    case "bottom":
      return { x: node.x + node.width / 2, y: node.y + node.height };
    case "left":
      return { x: node.x, y: node.y + node.height / 2 };
    case "right":
      return { x: node.x + node.width, y: node.y + node.height / 2 };
  }
}

/** The sides a connection leaves and enters by when the file doesn't say. */
export function getAutoSides(
  fromNode: { x: number; y: number; width: number; height: number },
  toNode: { x: number; y: number; width: number; height: number }
): { fromSide: CanvasSide; toSide: CanvasSide } {
  const fromCenter = { x: fromNode.x + fromNode.width / 2, y: fromNode.y + fromNode.height / 2 };
  const toCenter = { x: toNode.x + toNode.width / 2, y: toNode.y + toNode.height / 2 };

  const dx = toCenter.x - fromCenter.x;
  const dy = toCenter.y - fromCenter.y;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx > 0
      ? { fromSide: "right", toSide: "left" }
      : { fromSide: "left", toSide: "right" };
  } else {
    return dy > 0
      ? { fromSide: "bottom", toSide: "top" }
      : { fromSide: "top", toSide: "bottom" };
  }
}

interface BezierCurve {
  start: Point;
  c1: Point;
  c2: Point;
  end: Point;
  midpoint: Point;
  pathString: string;
}

export function computeBezierPath(
  start: Point,
  fromSide: CanvasSide,
  end: Point,
  toSide: CanvasSide
): BezierCurve {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);

  const curvature = Math.max(30, Math.min(220, distance * 0.45));

  const getSideOffset = (side: CanvasSide, len: number): Point => {
    switch (side) {
      case "top":
        return { x: 0, y: -len };
      case "bottom":
        return { x: 0, y: len };
      case "left":
        return { x: -len, y: 0 };
      case "right":
        return { x: len, y: 0 };
    }
  };

  const off1 = getSideOffset(fromSide, curvature);
  const off2 = getSideOffset(toSide, curvature);

  const c1: Point = { x: start.x + off1.x, y: start.y + off1.y };
  const c2: Point = { x: end.x + off2.x, y: end.y + off2.y };

  // Exact midpoint of cubic Bezier at t = 0.5:
  // B(0.5) = 0.125 * start + 0.375 * c1 + 0.375 * c2 + 0.125 * end
  const midpoint: Point = {
    x: 0.125 * start.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * end.x,
    y: 0.125 * start.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * end.y,
  };

  const pathString = `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`;

  return {
    start,
    c1,
    c2,
    end,
    midpoint,
    pathString,
  };
}

function getBoundingBox(nodes: CanvasNode[]): Rect | null {
  if (nodes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.width > maxX) maxX = n.x + n.width;
    if (n.y + n.height > maxY) maxY = n.y + n.height;
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function getZoomToFitViewport(
  nodes: CanvasNode[],
  viewportWidth: number,
  viewportHeight: number,
  padding = 80
): ViewportState {
  const box = getBoundingBox(nodes);
  if (!box || viewportWidth <= 0 || viewportHeight <= 0) {
    return { panX: 0, panY: 0, zoom: 1 };
  }

  const availableWidth = Math.max(100, viewportWidth - padding * 2);
  const availableHeight = Math.max(100, viewportHeight - padding * 2);

  const zoomX = availableWidth / Math.max(50, box.width);
  const zoomY = availableHeight / Math.max(50, box.height);

  const targetZoom = clampZoom(Math.min(zoomX, zoomY, 1.5));

  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;

  const panX = viewportWidth / 2 - centerX * targetZoom;
  const panY = viewportHeight / 2 - centerY * targetZoom;

  return {
    panX,
    panY,
    zoom: targetZoom,
  };
}

/** Whether any of a card is on screen, or close enough to be soon. */
export function isNodeInViewport(
  node: { x: number; y: number; width: number; height: number },
  viewport: ViewportState,
  screenWidth: number,
  screenHeight: number
): boolean {
  const margin = 250;
  const topLeft = screenToWorld({ x: -margin, y: -margin }, viewport);
  const bottomRight = screenToWorld({ x: screenWidth + margin, y: screenHeight + margin }, viewport);

  return (
    node.x + node.width >= topLeft.x &&
    node.x <= bottomRight.x &&
    node.y + node.height >= topLeft.y &&
    node.y <= bottomRight.y
  );
}

export function isPointInRect(point: Point, rect: Rect): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

export function isNodeInsideGroup(node: Rect, group: Rect): boolean {
  return (
    node.x >= group.x &&
    node.y >= group.y &&
    node.x + node.width <= group.x + group.width &&
    node.y + node.height <= group.y + group.height
  );
}

/** Text size of a note card: grows with the card, more slowly than its area. */
export function calculateCanvasNodeFontSize(
  width: number,
  height: number
): number {
  const safeW = Math.max(80, width || 300);
  const safeH = Math.max(50, height || 200);

  const metric = Math.sqrt(safeW * safeH);

  // A 300 x 200 card has 16px text.
  const baselineMetric = 245;
  const baselineFontSize = 16;
  const unconstrained = baselineFontSize * Math.pow(metric / baselineMetric, 0.45);

  const maxByHeight = Math.max(11, (safeH - 36) * 0.38);
  const maxByWidth = Math.max(11, safeW * 0.12);

  const clamped = Math.min(unconstrained, maxByHeight, maxByWidth);

  return Math.round(Math.min(36, Math.max(11, clamped)));
}

/**
 * The text size a text card without a stored one gets: a few words fill the card like a title, longer
 * text is sized to fit.
 */
function calculateCanvasTextNodeFontSize(
  width: number,
  height: number,
  text?: string
): number {
  const safeW = Math.max(80, width || 260);
  const safeH = Math.max(50, height || 160);

  const availW = Math.max(60, safeW - 24);
  const availH = Math.max(30, safeH - 24);
  const visualMetric = Math.sqrt(availW * availH);

  const cleanText = (text || "").trim();
  const charCount = cleanText.length;
  const lines = cleanText ? cleanText.split("\n").filter((l) => l.trim().length > 0) : [];
  const lineCount = Math.max(1, lines.length);

  if (charCount === 0) {
    const size = 16 * Math.pow(visualMetric / 180, 0.45);
    return Math.round(Math.min(24, Math.max(12, size)));
  }

  // A title or a few words.
  if (charCount <= 30 && lineCount <= 2) {
    const maxLineLen = Math.max(...lines.map((l) => l.replace(/^#+\s*/, "").length), 1);
    const widthFit = (availW * 0.82) / Math.max(maxLineLen * 0.6, 2.5);
    const heightFit = (availH * 0.45) / lineCount;
    const dimensionFit = 24 * Math.pow(visualMetric / 180, 0.62);

    const calculated = Math.min(widthFit, heightFit, dimensionFit);
    return Math.round(Math.min(56, Math.max(14, calculated)));
  }

  // A short note.
  if (charCount <= 100 && lineCount <= 4) {
    const maxLineLen = Math.max(...lines.map((l) => l.length), 1);
    const widthFit = (availW * 0.85) / Math.max(maxLineLen * 0.55, 5);
    const heightFit = (availH * 0.72) / (lineCount * 1.35);
    const dimensionFit = 20 * Math.pow(visualMetric / 180, 0.52);

    const calculated = Math.min(widthFit, heightFit, dimensionFit);
    return Math.round(Math.min(42, Math.max(13, calculated)));
  }

  const dimensionFit = 16 * Math.pow(visualMetric / 180, 0.45);
  const estLines = Math.max(lineCount, Math.ceil(charCount / Math.max(10, availW / 9)));
  const heightFit = (availH * 0.85) / Math.max(1, estLines * 1.3);

  const calculated = Math.min(dimensionFit, Math.max(11, heightFit));
  return Math.round(Math.min(32, Math.max(11, calculated)));
}

/** Smallest size a card can be resized to. */
export const MIN_NODE_WIDTH = 120;
export const MIN_NODE_HEIGHT = 60;

/**
 * Scales a card about its centre, keeping its proportions, as a pinch gesture does. The scale is
 * held at the point where either side would drop below its minimum, so a card can't be pinched
 * out of shape.
 */
export function scaleRectAboutCenter(rect: Rect, scale: number): Rect {
  const floor = Math.max(MIN_NODE_WIDTH / rect.width, MIN_NODE_HEIGHT / rect.height);
  // A card already under the minimum can only grow.
  const s = Math.max(scale, Math.min(floor, 1));
  const width = rect.width * s;
  const height = rect.height * s;
  return {
    x: rect.x + (rect.width - width) / 2,
    y: rect.y + (rect.height - height) / 2,
    width,
    height,
  };
}

/** Font size for new text cards. */
export const TEXT_NODE_DEFAULT_FONT_SIZE = 16;
const TEXT_NODE_MIN_FONT_SIZE = 6;
const TEXT_NODE_MAX_FONT_SIZE = 400;

/** A text card's font size: its stored size, or (older cards) one computed once from its shape. */
export function getTextNodeFontSize(node: {
  width: number;
  height: number;
  text?: string;
  fontSize?: unknown;
}): number {
  if (typeof node.fontSize === "number" && node.fontSize > 0) return node.fontSize;
  return calculateCanvasTextNodeFontSize(node.width, node.height, node.text);
}

/** Clamps a scaled text-card font size and rounds it to 0.1px. */
export function clampTextNodeFontSize(size: number): number {
  const clamped = Math.min(TEXT_NODE_MAX_FONT_SIZE, Math.max(TEXT_NODE_MIN_FONT_SIZE, size));
  return Math.round(clamped * 10) / 10;
}

/**
 * Scales a card from a corner handle, keeping its proportions and pinning the opposite corner.
 * Returns the new rect and the scale applied (for scaling the card's font by the same amount).
 * The scale stops where the card would go below its minimum size or the font below its minimum.
 */
export function scaleRectFromCorner(
  rect: Rect,
  handle: "nw" | "ne" | "sw" | "se",
  dx: number,
  dy: number,
  fontSize?: number
): { rect: Rect; scale: number } {
  const sx = (handle.includes("e") ? rect.width + dx : rect.width - dx) / rect.width;
  const sy = (handle.includes("s") ? rect.height + dy : rect.height - dy) / rect.height;
  // Follow whichever direction the pointer moved further.
  let scale = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
  const floor = Math.max(
    MIN_NODE_WIDTH / rect.width,
    MIN_NODE_HEIGHT / rect.height,
    fontSize ? TEXT_NODE_MIN_FONT_SIZE / fontSize : 0
  );
  scale = Math.max(scale, Math.min(floor, 1));
  if (fontSize) scale = Math.min(scale, TEXT_NODE_MAX_FONT_SIZE / fontSize);

  const width = rect.width * scale;
  const height = rect.height * scale;
  return {
    rect: {
      x: handle.includes("w") ? rect.x + rect.width - width : rect.x,
      y: handle.includes("n") ? rect.y + rect.height - height : rect.y,
      width,
      height,
    },
    scale,
  };
}

// Space a text card's border (1px each side) and padding (12px each side) take around its text.
const TEXT_CARD_CHROME = 26;

/**
 * The card height a text card needs to show all of its text at a given card width, measured from
 * the rendered card (a hidden copy of its text laid out at that width). Null when the card isn't
 * showing its rendered text (e.g. it is being edited, or is empty).
 */
export function measureTextCardHeight(nodeId: string, cardWidth: number): number | null {
  const el = document.querySelector<HTMLElement>(
    `#canvas-node-${CSS.escape(nodeId)} [data-canvas-text-measure]`
  );
  if (!el?.parentElement) return null;
  const clone = el.cloneNode(true) as HTMLElement;
  Object.assign(clone.style, {
    position: "absolute",
    visibility: "hidden",
    pointerEvents: "none",
    left: "0",
    top: "0",
    height: "auto",
    display: "flow-root", // include the first/last block's margins in the height
    width: `${Math.max(1, cardWidth - TEXT_CARD_CHROME)}px`,
  });
  el.parentElement.appendChild(clone);
  // offsetHeight is layout size, unaffected by the canvas zoom transform.
  const height = clone.offsetHeight;
  clone.remove();
  return Math.ceil(height) + TEXT_CARD_CHROME;
}
