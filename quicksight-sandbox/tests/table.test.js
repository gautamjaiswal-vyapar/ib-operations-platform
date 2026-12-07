import test from "node:test";
import assert from "node:assert/strict";
import { createStore, visual } from "../src/app/state.js";
import { renderApp } from "../src/components/shell.js";
import { datasetFromRecords } from "../src/data/dataset.js";
import { applyFilters } from "../src/data/filters.js";
import { aggregateTable } from "../src/data/table.js";
import { validateVisual } from "../src/data/visuals.js";
import { validateDefinition } from "../server/hosting-data.js";

const dataset = datasetFromRecords([
  { Region: "North", Week: "W1", Revenue: 120, Orders: 3 },
  { Region: "North", Week: "W2", Revenue: 20, Orders: 1 },
  { Region: "North", Week: "W1", Revenue: 80, Orders: 2 },
  { Region: "South", Week: "W1", Revenue: 40, Orders: 4 }
]);
const [region, week, revenue, orders] = dataset.fields.map((field) => field.key);
const config = {
  ...visual("test_table", "table", "Grouped sales", region, revenue, "sum"),
  groupFields: [region, week], measureFields: [revenue, orders], topN: 0, sort: "source"
};

test("table groups by a tuple and aggregates every selected measure after filtering", () => {
  assert.equal(validateVisual(config, dataset), "");
  const filtered = applyFilters(dataset, dataset.rows, [{ field: region, operator: "equals", value: "North" }]);
  assert.deepEqual(aggregateTable(dataset, filtered, config).rows, [
    { keys: ["North", "W1"], count: 2, values: [200, 5] },
    { keys: ["North", "W2"], count: 1, values: [20, 1] }
  ]);
  assert.deepEqual(aggregateTable(dataset, dataset.rows, { ...config, topN: 1 }).rows[0].values, [200, 5]);
});

test("supports more than five group and measure columns", () => {
  const wide = datasetFromRecords([Object.fromEntries([
    ...Array.from({ length: 8 }, (_, i) => ["Dimension_" + i, "Key"]),
    ...Array.from({ length: 9 }, (_, i) => ["Measure_" + i, i])
  ])]);
  const wideTable = { ...config, groupFields: wide.fields.slice(0, 8).map((field) => field.key),
    measureFields: wide.fields.slice(8).map((field) => field.key) };
  assert.equal(validateVisual(wideTable, wide), "");
  assert.equal(aggregateTable(wide, wide.rows, wideTable).rows[0].values.length, 9);
});

test("legacy pivot still uses its original fields and newer tables render and persist every column", () => {
  const pivot = { ...visual("old", "pivot", "Legacy pivot", region, revenue), sort: "source" };
  assert.deepEqual(aggregateTable(dataset, dataset.rows, pivot).rows[0].values, [220]);
  const state = createStore();
  state.datasets.test = dataset;
  state.datasetId = "test";
  state.sheets[0].visuals = [config, pivot];
  state.selectedVisualId = config.id;
  const html = renderApp(state);
  assert.match(html, /<th scope="col">Region<\/th><th scope="col">Week<\/th>/);
  assert.match(html, /<th scope="col" class="table-measure">Orders<\/th>/);
  assert.match(html, /Select all numeric measures/);
  assert.match(html, /<th scope="col" class="table-measure">Records<\/th>/);
  const stored = validateDefinition(state).sheets[0].visuals[0];
  assert.deepEqual(stored.groupFields, [region, week]);
  assert.deepEqual(stored.measureFields, [revenue, orders]);
});
