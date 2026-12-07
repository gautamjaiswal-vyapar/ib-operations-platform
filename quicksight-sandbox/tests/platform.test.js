import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, datasetFromRecords, compareSchema } from "../src/data/dataset.js";
import { applyFilters, distinctValues, match, MAX_FILTERS, validateFilter } from "../src/data/filters.js";
import { aggregate, aggregateMap, aggregateSankey, reduce } from "../src/data/aggregation.js";
import { compileExpression, materializeCalculatedFields } from "../src/data/calculations.js";
import { migrateDefinition } from "../src/app/persistence.js";
import { validateVisual } from "../src/data/visuals.js";

const csv = "Name,Revenue,Active,Created\nNorth,100,true,2026-01-02\nSouth,250,false,2026-02-03\nEast,300,true,2026-03-04\n";
const dataset = parseCsv(csv, "metrics.csv");
const field = (name) => dataset.fields.find((item) => item.label === name);

test("supports 25 simultaneous intersecting filters", () => {
  const filters = Array.from({ length: MAX_FILTERS }, (_, index) => ({ id: `f${index}`, field: field("Revenue").key, operator: "gte", value: index < 24 ? 0 : 200, scope: "dataset", enabled: true }));
  const rows = applyFilters(dataset, dataset.rows, filters);
  assert.equal(filters.length, 25);
  assert.deepEqual(rows.map((row) => row[0]), ["South", "East"]);
});

test("supports multi-select include and exclude", () => {
  const include = { field: field("Name").key, operator: "in", values: ["North", "East"] };
  const exclude = { field: field("Name").key, operator: "not_in", values: ["South"] };
  assert.equal(applyFilters(dataset, dataset.rows, [include]).length, 2);
  assert.equal(applyFilters(dataset, dataset.rows, [exclude]).length, 2);
});

test("text operators work", () => {
  const text = { type: "text" };
  assert.equal(match("North region", { operator: "contains", value: "region" }, text), true);
  assert.equal(match("North region", { operator: "not_contains", value: "south" }, text), true);
  assert.equal(match("North region", { operator: "starts_with", value: "north" }, text), true);
  assert.equal(match("North region", { operator: "ends_with", value: "region" }, text), true);
});

test("numeric operators and range validation work", () => {
  const number = { type: "number" };
  assert.equal(match(10, { operator: "between", values: [5, 12] }, number), true);
  assert.equal(match(10, { operator: "outside", values: [11, 20] }, number), true);
  assert.match(validateFilter({ operator: "between", values: [20, 10] }, number), /Minimum/);
});

test("date, relative and boolean operators work", () => {
  assert.equal(match("2026-01-02T00:00:00.000Z", { operator: "on", value: "2026-01-02" }, { type: "date" }), true);
  assert.equal(match("2026-01-02T00:00:00.000Z", { operator: "before", value: "2026-02-01" }, { type: "date" }), true);
  assert.equal(match(true, { operator: "true" }, { type: "boolean" }), true);
  assert.equal(match("2026-11-19", { operator: "relative", relative: "yesterday" }, { type: "date" }, new Date("2026-11-20T12:00:00Z")), true);
});

test("filter scope intersection isolates visual filters", () => {
  const filters = [{ field: field("Name").key, operator: "equals", value: "North", scope: "visual", visualId: "a" }];
  assert.equal(applyFilters(dataset, dataset.rows, filters, { visualId: "a" }).length, 1);
  assert.equal(applyFilters(dataset, dataset.rows, filters, { visualId: "b" }).length, 3);
});

test("distinct value search is bounded and reports totals", () => {
  const result = distinctValues(dataset, dataset.rows, field("Name").key, "o", 1);
  assert.equal(result.total, 2);
  assert.equal(result.values.length, 1);
  assert.equal(result.truncated, true);
});

test("CSV handles multiline quotes, escaped quotes, blank and duplicate headers", () => {
  const parsed = parseCsv('Name,Name,,Amount\n"A\nteam","A ""quoted""",,1\n', "quoted.csv");
  assert.deepEqual(parsed.fields.map((item) => item.label), ["Name", "Name (2)", "Column 3", "Amount"]);
  assert.equal(parsed.rows[0][0], "A\nteam");
  assert.equal(parsed.rows[0][1], 'A "quoted"');
});

test("CSV rejects malformed quotes", () => assert.throws(() => parseCsv('A,B\n1,"open\n'), /unclosed/));

test("schema comparison detects missing and changed columns", () => {
  const next = parseCsv("Name,Revenue,Active\nNorth,text,true\n", "next.csv");
  const result = compareSchema(dataset, next);
  assert.equal(result.compatible, false);
  assert.ok(result.missing.includes("Created"));
  assert.ok(result.changed.some((item) => item.field === "Revenue"));
});

test("BigQuery record normalization preserves nulls and typed values", () => {
  const result = datasetFromRecords([{ region: "North", revenue: 10, missing: null }, { region: "South", revenue: 20, missing: null }]);
  assert.equal(result.rows[0][2], null);
  assert.equal(result.fields[1].type, "number");
});

test("aggregation handles distinct count, nulls and source order", () => {
  assert.equal(reduce([1, 1, 2, null, ""], "distinct"), 2);
  assert.equal(reduce([1, null, 2], "sum"), 3);
  const values = aggregate(dataset, dataset.rows, { dimension: field("Name").key, measure: field("Revenue").key, aggregation: "sum", sort: "source" });
  assert.deepEqual(values.map((item) => item.label), ["North", "South", "East"]);
});

test("safe calculations support conditions, coalesce, concat and dates", () => {
  const fields = [{ key: "revenue", label: "Revenue" }, { key: "date", label: "Date" }];
  assert.equal(compileExpression('ifelse({Revenue} > 100, {Revenue} * 2, 0)', fields)({ Revenue: 150 }), 300);
  assert.equal(compileExpression('concat("FY-", year({Date}))', fields)({ Date: "2026-01-01" }), "FY-2026");
  assert.equal(compileExpression('coalesce({Revenue}, 5)', fields)({ Revenue: null }), 5);
  assert.throws(() => compileExpression('fetch("secret")', fields), /Unsupported function/);
});

test("calculated fields materialize without eval", () => {
  const result = materializeCalculatedFields(dataset, [{ id: "calc", name: "Double revenue", expression: "{Revenue} * 2" }]);
  assert.equal(result.rows[0].at(-1), 200);
  assert.equal(result.fields.at(-1).calculated, true);
});

test("persistence migrates version one definitions", () => {
  const migrated = migrateDefinition({ version: 1, sheets: [{ id: "s", visuals: [] }], filters: [] });
  assert.equal(migrated.version, 2);
  assert.deepEqual(migrated.parameters, []);
});

test("visual validation rejects numeric sum on text fields", () => {
  const error = validateVisual({ type: "bar", dimension: field("Name").key, measure: field("Name").key, aggregation: "sum" }, dataset);
  assert.match(error, /not numeric/);
});

test("coordinate map groups valid decimal coordinates and ignores invalid rows", () => {
  const geo = parseCsv("City,Latitude,Longitude,Revenue\nMumbai,19.076,72.8777,100\nMumbai,19.080,72.8800,50\nBad,95,20,999\n", "geo.csv");
  const key = (label) => geo.fields.find((item) => item.label === label).key;
  const points = aggregateMap(geo, geo.rows, { dimension: key("City"), latitudeField: key("Latitude"), longitudeField: key("Longitude"), measure: key("Revenue"), aggregation: "sum" });
  assert.equal(points.length, 1);
  assert.equal(points[0].label, "Mumbai");
  assert.equal(points[0].value, 150);
  assert.ok(Math.abs(points[0].latitude - 19.078) < 0.001);
});

test("Sankey aggregates adjacent flows across ordered stages", () => {
  const flowData = parseCsv("Channel,Region,Outcome,Revenue\nDigital,West,Won,100\nDigital,West,Won,50\nPartner,East,Lost,25\n", "flow.csv");
  const key = (label) => flowData.fields.find((item) => item.label === label).key;
  const flow = aggregateSankey(flowData, flowData.rows, { sankeyFields: [key("Channel"), key("Region"), key("Outcome")], measure: key("Revenue"), aggregation: "sum" });
  assert.equal(flow.stages.length, 3);
  assert.equal(flow.links.find((link) => link.source === "Digital" && link.target === "West").value, 150);
  assert.equal(flow.links.find((link) => link.source === "West" && link.target === "Won").value, 150);
});

test("map and Sankey validation enforce their data contracts", () => {
  assert.match(validateVisual({ type: "map", dimension: field("Name").key, measure: field("Revenue").key, aggregation: "sum", latitudeField: field("Name").key, longitudeField: field("Revenue").key }, dataset), /numeric latitude/);
  assert.match(validateVisual({ type: "sankey", dimension: field("Name").key, measure: field("Revenue").key, aggregation: "sum", sankeyFields: [field("Name").key] }, dataset), /2–5/);
});
