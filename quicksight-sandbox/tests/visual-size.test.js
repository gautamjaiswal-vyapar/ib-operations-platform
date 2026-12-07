import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/app/state.js";
import { renderApp } from "../src/components/shell.js";
import { moveVisual, nearestVisualWidth, placeVisuals, stepVisualHeight, visualHeight } from "../src/app/visual-size.js";
import { validateDefinition } from "../server/hosting-data.js";

test("visual height supports legacy automatic sizing, bounded steps, and exact values", () => {
  assert.equal(visualHeight(undefined), null);
  assert.equal(visualHeight(""), null);
  assert.equal(visualHeight("invalid"), null);
  assert.equal(visualHeight("441"), 441);
  assert.equal(stepVisualHeight({}, -1), 280);
  assert.equal(stepVisualHeight({}, 1), 440);
  assert.equal(stepVisualHeight({ layoutHeight: 690 }, 1), 720);
  assert.equal(stepVisualHeight({ layoutHeight: 300 }, -1), 280);
});

test("resize controls are available to authors and saved dimensions also render for viewers", () => {
  const state = createStore();
  const card = state.sheets[0].visuals[0];
  card.layoutHeight = 480;
  card.layoutSpan = "full";
  const html = renderApp(state);
  assert.match(html, /name="layoutHeight"[^>]*value="480"/);
  assert.match(html, /class="visual-card selected visual-full-width visual-custom-height"[^>]*--visual-height:480px/);
  assert.match(html, /data-visual-resize="larger"/);
  const saved = validateDefinition(state).sheets[0].visuals[0];
  assert.equal(saved.layoutHeight, 480);
  assert.equal(saved.layoutSpan, "full");
  state.mode = "dashboard";
  state.hosted = { readOnly: true, title: "Viewer canvas" };
  const view = renderApp(state);
  assert.match(view, /--visual-height:480px/);
  assert.doesNotMatch(view, /data-visual-resize=|data-visual-grip|name="layoutHeight"/);
  card.layoutHeight = 900;
  assert.throws(() => validateDefinition(state), /Invalid visual height/);
});

test("grid snaps by width and places aligned cards without overlap or changing their order", () => {
  const items = [
    { id: "a", layoutSpan: "third" },
    { id: "b", layoutSpan: "quarter", layoutAlign: "right" },
    { id: "c", layoutSpan: "two-thirds", layoutAlign: "center" },
    { id: "d", layoutSpan: "quarter", layoutAlign: "left" },
    { id: "e", layoutSpan: "full" }
  ];
  assert.deepEqual(placeVisuals(items), [
    { row: 1, column: 1, span: 4 }, { row: 1, column: 10, span: 3 },
    { row: 2, column: 3, span: 8 }, { row: 3, column: 1, span: 3 },
    { row: 4, column: 1, span: 12 }
  ]);
  assert.equal(nearestVisualWidth(7.8), "two-thirds");
  assert.equal(nearestVisualWidth(30), "full");
  assert.equal(moveVisual(items, "e", 2), true);
  assert.equal(moveVisual(items, "e", 8), false);
  assert.deepEqual(items.map((item) => item.id), ["a", "e", "b", "c", "d"]);
});

test("manual order, alignment and stretch persist and appear on a published view", () => {
  const state = createStore();
  const sheet = state.sheets[0];
  sheet.layoutMode = "manual";
  moveVisual(sheet.visuals, "v_mix", 1);
  Object.assign(sheet.visuals[0], { layoutSpan: "third", layoutAlign: "right", layoutStretch: true });
  const saved = validateDefinition(state);
  assert.equal(saved.sheets[0].layoutMode, "manual");
  assert.equal(saved.sheets[0].visuals[0].layoutAlign, "right");
  assert.equal(saved.sheets[0].visuals[0].layoutStretch, true);
  state.mode = "dashboard";
  const html = renderApp(state);
  assert.doesNotMatch(html, /class="visual-grid overview-grid"/);
  assert.match(html, /visual-stretch" data-select-visual="v_mix" style="--visual-col:9;--visual-span:4;--visual-row:1"/);
  assert.ok(html.indexOf('data-select-visual="v_mix"') < html.indexOf('data-select-visual="v_week"'));
});
