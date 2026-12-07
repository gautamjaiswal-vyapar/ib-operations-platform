import test from "node:test";
import assert from "node:assert/strict";
import { createStore, visual } from "../src/app/state.js";
import { attachDataset, datasetView, rebindVisual, selectDefaultDataset } from "../src/app/visual-datasets.js";
import { renderApp } from "../src/components/shell.js";
import { parseCsv } from "../src/data/dataset.js";
import { requireVisualDatasets, validateDefinition, validateSnapshotBundle } from "../server/hosting-data.js";

const revenue = parseCsv("Region,Revenue\nWest,120\nNorth,30\n", "Sales.csv");
const inventory = parseCsv("Warehouse,Units\nDepot,5\n", "Inventory.csv");

function fixture() {
  const state = createStore();
  state.datasets = { revenue, inventory };
  state.datasetId = "revenue";
  state.sheets[0].visuals = [
    { ...visual("rev", "kpi", "Revenue", "", "field_1"), datasetId: "revenue" },
    { ...visual("stock", "kpi", "Inventory", "", "field_1"), datasetId: "inventory" }
  ];
  state.selectedVisualId = "stock";
  return state;
}

test("cards, filters and field wells resolve independently even when column keys collide", () => {
  const state = fixture();
  state.filters = [{ id: "region", field: "field_0", operator: "equals", value: "West", datasetId: "revenue" }];
  const html = renderApp(state);
  assert.match(html, /<strong>120<\/strong>/);
  assert.match(html, /<strong>5<\/strong>/);
  assert.match(html, /Sales · 1 rows/);
  assert.match(html, /Inventory · 1 rows/);
  assert.match(html, /name="visualDataset"[^]*?<option value="inventory" selected>/);
  assert.match(html, /name="visualDataset"[^]*?>Units<\/option>/);
  state.drillFilter = { field: "field_0", operator: "equals", value: "North", datasetId: "revenue", scope: "sheet" };
  assert.equal(datasetView(state, state.sheets[0], "inventory").rows.length, 1);
  assert.equal(datasetView(state, state.sheets[0], "revenue").rows.length, 0);
});

test("changing the default preserves old visuals and calculations are confined to their source", () => {
  const state = fixture();
  delete state.sheets[0].visuals[0].datasetId;
  state.calculations = [{ id: "double", name: "Double revenue", expression: "{Revenue} * 2" }];
  selectDefaultDataset(state, "inventory");
  assert.equal(state.sheets[0].visuals[0].datasetId, "revenue");
  assert.equal(state.calculations[0].datasetId, "revenue");
  assert.equal(datasetView(state, state.sheets[0], "inventory").dataset.fields.length, 2);
  assert.equal(datasetView(state, state.sheets[0], "revenue").dataset.rows[0].at(-1), 240);
});

test("rebind preserves matching columns by label and type rather than by position", () => {
  const config = { dimension: "field_0", measure: "field_1", drillFields: ["field_0"], drillPath: [{ value: "West" }] };
  const alternate = parseCsv("Stock,Region\n3,West\n");
  rebindVisual(config, revenue, alternate, "new");
  assert.equal(config.dimension, "field_1");
  assert.equal(config.measure, "");
  assert.deepEqual(config.drillFields, ["field_1"]);
  assert.deepEqual(config.drillPath, []);
});

test("a missing source prompts reconnection and the same CSV name restores bindings by label", () => {
  const state = fixture();
  state.datasetCatalog.inventory = { name: inventory.name, kind: "csv", fields: inventory.fields };
  delete state.datasets.inventory;
  assert.match(renderApp(state), /Reconnect Inventory in Sources/);
  const restored = attachDataset(state, parseCsv("Units,Warehouse\n8,Depot\n", "Inventory.csv"), "new");
  assert.equal(restored.id, "inventory");
  assert.equal(restored.dataset.fields[0].key, "field_1");
  assert.match(renderApp(state), /<strong>8<\/strong>/);
});

test("hosting validation retains both sources and rejects missing visual bindings", () => {
  const state = fixture();
  const definition = validateDefinition(state);
  const bundle = validateSnapshotBundle({ defaultDatasetId: "revenue", datasets: state.datasets });
  assert.deepEqual(Object.keys(bundle.datasets), ["revenue", "inventory"]);
  assert.equal(definition.sheets[0].visuals[1].datasetId, "inventory");
  assert.doesNotThrow(() => requireVisualDatasets(definition, bundle));
  assert.throws(() => requireVisualDatasets(definition, { ...bundle, datasets: { revenue } }), /Reconnect every visual/);
});
