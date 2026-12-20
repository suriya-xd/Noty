import type { CanvasData, CanvasEdge, CanvasNode } from "./types";

/** A card's or connection's id. */
export const newId = (kind: "node" | "edge") => `${kind}_${Math.random().toString(36).slice(2, 10)}`;

/**
 * Reads a JSON Canvas 1.0 file, keeping fields it doesn't know. A new, blank file is an empty
 * board; null when the file isn't a canvas, which must not be saved over.
 */
export function parseCanvas(raw: string): CanvasData | null {
  if (!raw.trim()) return { nodes: [], edges: [] };

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;

  const rootResult: CanvasData = {
    ...parsed,
    nodes: [],
    edges: [],
  };

  if (Array.isArray(parsed.nodes)) {
    const validatedNodes: CanvasNode[] = [];
    for (const item of parsed.nodes) {
      if (typeof item !== "object" || item === null) continue;
      const rawNode = item as Record<string, unknown>;

      const id = typeof rawNode.id === "string" && rawNode.id.trim()
        ? rawNode.id.trim()
        : newId("node");

      const type = (rawNode.type === "file" || rawNode.type === "link" || rawNode.type === "group")
        ? rawNode.type
        : "text";

      const x = typeof rawNode.x === "number" && !isNaN(rawNode.x) ? rawNode.x : 0;
      const y = typeof rawNode.y === "number" && !isNaN(rawNode.y) ? rawNode.y : 0;
      const width = typeof rawNode.width === "number" && rawNode.width > 0 ? rawNode.width : 250;
      const height = typeof rawNode.height === "number" && rawNode.height > 0 ? rawNode.height : 160;

      const nodeBase = {
        ...rawNode,
        id,
        type,
        x,
        y,
        width,
        height,
      };

      if (type === "text") {
        validatedNodes.push({
          ...nodeBase,
          type: "text",
          text: typeof rawNode.text === "string" ? rawNode.text : "",
        });
      } else if (type === "file") {
        validatedNodes.push({
          ...nodeBase,
          type: "file",
          file: typeof rawNode.file === "string" ? rawNode.file : "",
          subpath: typeof rawNode.subpath === "string" ? rawNode.subpath : undefined,
        });
      } else if (type === "link") {
        validatedNodes.push({
          ...nodeBase,
          type: "link",
          url: typeof rawNode.url === "string" ? rawNode.url : "",
        });
      } else if (type === "group") {
        validatedNodes.push({
          ...nodeBase,
          type: "group",
          label: typeof rawNode.label === "string" ? rawNode.label : undefined,
          background: typeof rawNode.background === "string" ? rawNode.background : undefined,
          backgroundStyle: (rawNode.backgroundStyle === "ratio" || rawNode.backgroundStyle === "repeat")
            ? rawNode.backgroundStyle
            : "cover",
        });
      }
    }
    rootResult.nodes = validatedNodes;
  }

  if (Array.isArray(parsed.edges)) {
    const validatedEdges: CanvasEdge[] = [];
    for (const item of parsed.edges) {
      if (typeof item !== "object" || item === null) continue;
      const rawEdge = item as Record<string, unknown>;

      const id = typeof rawEdge.id === "string" && rawEdge.id.trim()
        ? rawEdge.id.trim()
        : newId("edge");

      const fromNode = typeof rawEdge.fromNode === "string" ? rawEdge.fromNode : "";
      const toNode = typeof rawEdge.toNode === "string" ? rawEdge.toNode : "";

      if (!fromNode || !toNode) continue;

      const validSides = new Set(["top", "right", "bottom", "left"]);
      const fromSide = (typeof rawEdge.fromSide === "string" && validSides.has(rawEdge.fromSide))
        ? (rawEdge.fromSide as CanvasEdge["fromSide"])
        : undefined;

      const toSide = (typeof rawEdge.toSide === "string" && validSides.has(rawEdge.toSide))
        ? (rawEdge.toSide as CanvasEdge["toSide"])
        : undefined;

      const fromEnd = (rawEdge.fromEnd === "arrow" || rawEdge.fromEnd === "none")
        ? rawEdge.fromEnd
        : undefined;

      const toEnd = (rawEdge.toEnd === "arrow" || rawEdge.toEnd === "none")
        ? rawEdge.toEnd
        : "arrow";

      validatedEdges.push({
        ...rawEdge,
        id,
        fromNode,
        fromSide,
        fromEnd,
        toNode,
        toSide,
        toEnd,
        label: typeof rawEdge.label === "string" ? rawEdge.label : undefined,
      });
    }
    rootResult.edges = validatedEdges;
  }

  return rootResult;
}

export function serializeCanvas(data: CanvasData): string {
  return JSON.stringify(data, null, 2);
}
