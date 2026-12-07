import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/app/state.js";
import { renderApp } from "../src/components/shell.js";

test("dashboard overview leads with the trend then the KPI while preserving analysis tools", () => {
  const state = createStore();
  state.mode = "dashboard";
  const dashboard = renderApp(state);
  assert.match(dashboard, /class="visual-grid overview-grid"/);
  assert.match(dashboard, /overview-feature" data-select-visual="v_week"/);
  assert.match(dashboard, /overview-metric" data-select-visual="v_revenue"/);
  assert.ok(dashboard.indexOf('data-select-visual="v_week"') < dashboard.indexOf('data-select-visual="v_revenue"'));
  assert.match(dashboard, /overview-trend-stripe/);
  assert.doesNotMatch(dashboard, /class="author-rail"|data-visual-resize=/);
  state.mode = "analysis";
  const analysis = renderApp(state);
  assert.doesNotMatch(analysis, /class="visual-grid overview-grid"/);
  assert.match(analysis, /class="author-rail"/);
  assert.match(analysis, /data-visual-resize=/);
  assert.ok(analysis.indexOf('data-select-visual="v_revenue"') < analysis.indexOf('data-select-visual="v_week"'));
});

test("an authored size keeps the saved order and dimensions in Dashboard view", () => {
  const state = createStore();
  state.mode = "dashboard";
  state.sheets[0].visuals[0].layoutSpan = "full";
  state.sheets[0].visuals[0].layoutHeight = 480;
  const html = renderApp(state);
  assert.doesNotMatch(html, /class="visual-grid overview-grid"/);
  assert.match(html, /visual-full-width visual-custom-height" data-select-visual="v_revenue" style="--visual-height:480px;/);
  assert.ok(html.indexOf('data-select-visual="v_revenue"') < html.indexOf('data-select-visual="v_week"'));
});
