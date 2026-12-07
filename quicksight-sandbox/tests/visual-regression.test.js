import test from "node:test";
import assert from "node:assert/strict";
import { createStore, visual } from "../src/app/state.js";
import { renderApp } from "../src/components/shell.js";
import { aggregate, aggregateSankey, aggregateSeries } from "../src/data/aggregation.js";
import { datasetFromRecords } from "../src/data/dataset.js";
import { layoutSankey } from "../src/data/sankey-layout.js";
import { VISUAL_TYPES } from "../src/data/visuals.js";

const dataset = datasetFromRecords([
  { Group: "A", Segment: "East", Outcome: "Won", Value: 10, X: 2, Lat: 12, Lon: 77 },
  { Group: "A", Segment: "East", Outcome: "Lost", Value: 20, X: 5, Lat: 12, Lon: 77 },
  { Group: "B", Segment: "East", Outcome: "Won", Value: 30, X: 25, Lat: 18, Lon: 72 },
  { Group: "B", Segment: "West", Outcome: "Lost", Value: 40, X: 30, Lat: 18, Lon: 72 }
]);
const [group, segment, outcome, value, x, lat, lon] = dataset.fields.map((field) => field.key);
function config(type, settings = {}) {
  return {
    ...visual("regression", type, "Verification chart", type === "scatter" ? x : group, value),
    sankeyFields: [group, segment, outcome], colorField: segment, latitudeField: lat, longitudeField: lon,
    topN: 0, sort: "source", ...settings
  };
}
function draw(settings, data = dataset, filters = []) {
  const state = createStore();
  state.datasets.work = data;
  state.datasetId = "work";
  state.mode = "dashboard";
  state.sheets[0].visuals = [settings];
  state.filters = filters;
  return renderApp(state).split('<div class="visual-body">')[1].split("<footer>")[0];
}

const markers = {
  kpi: 'class="kpi"', bar: 'class="bar-row"', column: 'class="column-track"',
  stacked: 'class="column-track"', line: 'class="line-mark"', area: 'class="area-mark"',
  donut: 'class="donut"', scatter: 'class="scatter-chart"', map: 'class="coordinate-map"',
  sankey: 'class="sankey-ribbon"', table: '<table>', pivot: '>Records</th>'
};
for (const [type] of VISUAL_TYPES) {
  test(`${type} renders valid data, empty results and incompatible configurations`, () => {
    const settings = config(type);
    const html = draw(settings);
    assert.ok(html.includes(markers[type]), html);
    assert.doesNotMatch(html, /visual-error|(?:NaN|Infinity)(?:px|%|[,"])/);
    assert.match(draw(settings, dataset, [{ field: group, operator: "equals", value: "Missing" }]), /No matching rows/);
    assert.match(draw({ ...settings, measure: "unbound" }), /visual-error/);
  });
}

test("Sankey widths conserve weight across stages and allocate disjoint slots", () => {
  const flow = aggregateSankey(dataset, dataset.rows, config("sankey"));
  const { columns, ribbons } = layoutSankey(flow.stages, flow.links);
  assert.equal(flow.total, 100);
  for (const stage of [0, 1]) assert.equal(flow.links.filter((link) => link.stage === stage).reduce((sum, link) => sum + link.value, 0), 100);
  assert.deepEqual(columns[1].map((node) => [node.name, node.incoming, node.outgoing, node.value]), [
    ["East", 60, 60, 60], ["West", 40, 40, 40]
  ]);
  const east = columns[1][0];
  const outbound = ribbons.filter((link) => link.sourceNode === east);
  assert.equal(outbound[0].y1 + outbound[0].band, outbound[1].y1);
  assert.ok(Math.abs(outbound.reduce((sum, link) => sum + link.band, 0) - east.height) < 1e-9);
  const [first, last] = [ribbons[0], ribbons.at(-1)];
  assert.ok(Math.abs(first.band / first.value - last.band / last.value) < 1e-9);
});

test("Sankey exposes stage names, optional node values, and exact link breakdown", () => {
  const html = draw(config("sankey"));
  assert.match(html, /sankey-stage-title[^>]*><title>Segment/);
  assert.match(html, /sankey-node-value[^>]*>60</);
  assert.match(html, /<td>East<\/td><td>Won<\/td><td>40<\/td>/);
  assert.match(html, /66\.7%/);
  assert.doesNotMatch(draw(config("sankey", { showLabels: false })), /sankey-node-value/);
});

test("zero, tiny, invalid and dense Sankey data have explicit behavior", () => {
  const datasetWith = (weight) => ({ ...dataset, rows: dataset.rows.map((row) => row.map((cell, index) => index === 3 ? weight : cell)) });
  assert.match(draw(config("sankey"), datasetWith(0)), /No positive flow/);
  assert.match(draw(config("sankey"), datasetWith(-1)), /non-negative/);
  assert.match(draw(config("sankey", { aggregation: "avg" })), /Sum or Count/);
  assert.doesNotMatch(draw(config("sankey"), datasetWith(1e-310)), /NaN|Infinity/);
  const dense = { ...dataset, rows: Array.from({ length: 41 }, (_, index) => [String(index), "East", "Won", 1, 1, 1, 1]) };
  assert.match(draw(config("sankey"), dense), /too dense/);
});

test("Sankey processes 100,000 records without changing between-stage totals", () => {
  const rows = Array.from({ length: 100_000 }, (_, index) => dataset.rows[index % dataset.rows.length]);
  const flow = aggregateSankey(dataset, rows, config("sankey", { aggregation: "count", measure: "" }));
  assert.equal(flow.total, rows.length);
  for (const boundary of [0, 1]) {
    assert.equal(flow.links.filter((link) => link.stage === boundary).reduce((sum, link) => sum + link.value, 0), rows.length);
  }
  assert.ok(layoutSankey(flow.stages, flow.links).ribbons.every((link) => Number.isFinite(link.band) && link.band > 0));
});

test("Cartesian charts retain negative direction and scatter uses actual X distances", () => {
  const signed = { ...dataset, rows: [["A", "East", "Won", -10, 2, 12, 77],
    ["B", "East", "Won", 0, 5, 12, 77], ["C", "East", "Won", 10, 25, 12, 77]] };
  for (const type of ["bar", "column", "stacked"]) assert.match(draw(config(type), signed), /class="negative"/);
  assert.match(draw(config("donut"), signed), /non-negative/);
  for (const type of ["line", "area", "scatter"]) {
    const html = draw(config(type), signed);
    const points = [...html.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)].map((match) => match.slice(1).map(Number));
    assert.ok(points[0][1] > points[1][1] && points[1][1] > points[2][1], html);
    if (type === "scatter") assert.ok(points[2][0] - points[1][0] > 5 * (points[1][0] - points[0][0]));
  }
  assert.equal(aggregateSeries(dataset, dataset.rows, config("stacked", { measure: "", aggregation: "count" }))[0].series[0].value, 2);
  assert.deepEqual(aggregate(signed, signed.rows, config("line", { topN: 2, topMode: "bottom" })).map((item) => item.label), ["A", "B"]);
});
