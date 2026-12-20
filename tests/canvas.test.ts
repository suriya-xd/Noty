import {
  calculateCanvasNodeFontSize,
  clampZoom,
  computeBezierPath,
  getAutoSides,
  getNodeSidePoint,
  getTextNodeFontSize,
  getZoomToFitViewport,
  isNodeInsideGroup,
  scaleRectAboutCenter,
  screenToWorld,
  zoomTowardPoint,
} from "../src/canvas/math";
import { CanvasHistory } from "../src/canvas/history";
import { parseCanvas, serializeCanvas } from "../src/canvas/parser";
import { eq } from "./check";

console.log("\nthe file format (JSON Canvas 1.0)");
{
  const file = {
    version: "1.0",
    customCanvasMeta: { author: "ObsidianUser" },
    nodes: [
      { id: "t", type: "text", x: 100, y: 150, width: 300, height: 200, color: "1", text: "## Hi", customNodeProp: "kept" },
      { id: "f", type: "file", file: "Welcome.md", subpath: "# Overview", x: 500, y: 150, width: 320, height: 240, color: "#10b981" },
      { id: "l", type: "link", url: "https://jsoncanvas.org", x: 900, y: 150, width: 280, height: 140 },
      { id: "g", type: "group", label: "Backend", background: "bg.jpg", backgroundStyle: "cover", x: 50, y: 50, width: 1200, height: 500 },
    ],
    edges: [
      { id: "e", fromNode: "t", fromSide: "right", toNode: "f", toSide: "left", fromEnd: "none", toEnd: "arrow", color: "2", label: "references", customEdgeMeta: true },
    ],
  };
  eq("opening and saving keeps everything, known to us or not", JSON.parse(serializeCanvas(parseCanvas(JSON.stringify(file))!)), file);
  eq("a new, empty file is an empty board", parseCanvas(""), { nodes: [], edges: [] });
  eq("a damaged file isn't taken for an empty board", [parseCanvas('{"nodes": ['), parseCanvas("[]"), parseCanvas("null")], [null, null, null]);
}

console.log("\nundo and redo");
{
  const board = (x: number) => ({ nodes: [{ id: "t", type: "text" as const, x, y: 0, width: 200, height: 100, text: "" }], edges: [] });
  const history = new CanvasHistory();
  eq("nothing to undo at first", [history.undo(board(0)), history.canUndo], [null, false]);
  history.push(board(0));
  history.push(board(1));
  eq("undo goes back a change at a time", [history.undo(board(2)), history.undo(board(1)), history.undo(board(0))], [board(1), board(0), null]);
  eq("redo goes forward again", [history.redo(board(0)), history.redo(board(1)), history.redo(board(2))], [board(1), board(2), null]);
  history.undo(board(2));
  history.push(board(1));
  eq("a new change drops what was undone", history.redo(board(5)), null);
}

console.log("\nthe view");
{
  const view = { panX: 200, panY: 100, zoom: 2 };
  const pointer = { x: 400, y: 300 };
  eq("a point on screen is a point on the board", screenToWorld(pointer, view), { x: 100, y: 100 });
  eq("zooming keeps the point under the pointer in place", screenToWorld(pointer, zoomTowardPoint(view, pointer, 3)), { x: 100, y: 100 });
  eq("zoom has limits", [clampZoom(0.01), clampZoom(10)], [0.1, 4]);

  const nodes = [
    { id: "1", type: "text" as const, x: 100, y: 100, width: 200, height: 100, text: "" },
    { id: "2", type: "text" as const, x: 800, y: 500, width: 200, height: 100, text: "" },
  ];
  const fit = getZoomToFitViewport(nodes, 1200, 800);
  const [from, to] = [screenToWorld({ x: 0, y: 0 }, fit), screenToWorld({ x: 1200, y: 800 }, fit)];
  eq("zoom to fit shows every card", from.x <= 100 && from.y <= 100 && to.x >= 1000 && to.y >= 600, true);
}

console.log("\nconnections and groups");
{
  const a = { x: 0, y: 0, width: 200, height: 100 };
  const b = { x: 500, y: 0, width: 200, height: 100 };
  eq("the middle of a side", [getNodeSidePoint(a, "top"), getNodeSidePoint(a, "right")], [{ x: 100, y: 0 }, { x: 200, y: 50 }]);
  eq("cards next to each other join on facing sides", getAutoSides(a, b), { fromSide: "right", toSide: "left" });
  eq("a label sits halfway along its line", computeBezierPath({ x: 200, y: 50 }, "right", { x: 500, y: 50 }, "left").midpoint, { x: 350, y: 50 });
  const group = { x: 50, y: 50, width: 600, height: 400 };
  eq("inside a group", isNodeInsideGroup({ x: 100, y: 100, width: 200, height: 100 }, group), true);
  eq("outside a group", isNodeInsideGroup({ x: 700, y: 100, width: 200, height: 100 }, group), false);
}

console.log("\ntext size");
{
  const sizes = [[50, 40], [160, 100], [320, 200], [600, 400], [1000, 700]].map(([w, h]) => calculateCanvasNodeFontSize(w, h));
  eq("grows with the card", sizes, [...sizes].sort((a, b) => a - b));
  eq("stays readable on tiny cards", sizes[0], 11);
  eq("stops growing on huge cards", calculateCanvasNodeFontSize(1600, 1100) <= 36, true);
  eq("a flat, wide card is limited by its height", calculateCanvasNodeFontSize(900, 60) <= 15, true);
  eq("a narrow, tall card is limited by its width", calculateCanvasNodeFontSize(100, 900) <= 14, true);
  const title = (width: number, height: number) => getTextNodeFontSize({ width, height, text: "# MIND" });
  eq("a short title grows with its card", title(180, 120) < title(320, 200) && title(320, 200) < title(600, 400), true);
  eq("a chosen size is kept", getTextNodeFontSize({ width: 300, height: 200, text: "a", fontSize: 24 }), 24);
}

console.log("\npinching a card");
{
  const card = { x: 100, y: 100, width: 400, height: 200 };
  eq("out grows about the centre", scaleRectAboutCenter(card, 1.5), { x: 0, y: 50, width: 600, height: 300 });
  eq("in shrinks about the centre", scaleRectAboutCenter(card, 0.5), { x: 200, y: 150, width: 200, height: 100 });
  eq("in stops at the minimum size, in proportion", scaleRectAboutCenter(card, 0.01), { x: 240, y: 170, width: 120, height: 60 });
  eq("a card under the minimum does not shrink further", scaleRectAboutCenter({ x: 0, y: 0, width: 100, height: 50 }, 0.5), { x: 0, y: 0, width: 100, height: 50 });
}
