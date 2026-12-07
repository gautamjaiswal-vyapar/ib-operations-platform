import test from "node:test";
import assert from "node:assert/strict";
import { createStore, visual } from "../src/app/state.js";
import { renderApp } from "../src/components/shell.js";
import { aggregateSankey } from "../src/data/aggregation.js";
import { parseCsv } from "../src/data/dataset.js";
import { validateVisual } from "../src/data/visuals.js";

const dataset = parseCsv("partner_team,partner_cohort_type,volume_bucket,total_licenses\nWest,New,Low,5\n");
const [team, cohort, bucket, licenses] = dataset.fields.map((field) => field.key);

test("Sankey stage order is independent of CSV column order and requires unique fields", () => {
  const config = { type: "sankey", sankeyFields: [cohort, team, bucket], measure: licenses, aggregation: "sum" };
  assert.equal(validateVisual(config, dataset), "");
  assert.deepEqual(aggregateSankey(dataset, dataset.rows, config).links.map(({ source, target }) => [source, target]),
    [["New", "West"], ["West", "Low"]]);
  assert.match(validateVisual({ ...config, sankeyFields: [team, team] }, dataset), /different column/);
});

test("Sankey editor exposes two stage dropdowns and an add-stage action for a new visual", () => {
  const state = createStore();
  state.datasets.input = dataset;
  state.datasetId = "input";
  state.modal = { type: "visual", draft: visual("test", "sankey", "License distribution", team, licenses) };
  const html = renderApp(state);
  assert.match(html, /Stage 1<select name="sankeyFields" aria-describedby="sankey-help-dialog" >/);
  assert.match(html, /Stage 2<select name="sankeyFields" aria-describedby="sankey-help-dialog" >/);
  assert.match(html, /Stage 3<select name="sankeyFields" aria-describedby="sankey-help-dialog" disabled>/);
  assert.match(html, /data-add-sankey-stage >＋ Add stage/);
  assert.doesNotMatch(html, /name="sankeyFields" multiple/);
});
