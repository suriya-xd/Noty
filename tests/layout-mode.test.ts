import assert from "node:assert/strict";
import { pickLayout } from "../src/platform/layoutMode";

assert.equal(pickLayout({ width: 1280, screenShort: 800, coarse: true }), "tablet", "tablet landscape");
assert.equal(pickLayout({ width: 800, screenShort: 800, coarse: true }), "tablet", "tablet portrait");
assert.equal(pickLayout({ width: 500, screenShort: 800, coarse: true }), "phone", "tablet in narrow split-screen");
assert.equal(pickLayout({ width: 400, screenShort: 400, coarse: true }), "phone", "phone portrait");
assert.equal(pickLayout({ width: 880, screenShort: 400, coarse: true }), "phone", "phone landscape");
assert.equal(pickLayout({ width: 1280, screenShort: 800, coarse: false }), "desktop", "desktop with a mouse");
assert.equal(pickLayout({ width: 700, screenShort: 800, coarse: false }), "phone", "narrow desktop window");
assert.equal(pickLayout({ width: 900, screenShort: 550, coarse: true }), "desktop", "in-between touch screen unchanged");
console.log("layout mode: ok");
