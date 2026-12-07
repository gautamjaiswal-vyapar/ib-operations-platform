import { isDeepStrictEqual } from "node:util";
import { MAX_COLUMNS, MAX_ROWS } from "../src/data/dataset.js";
import { visualHeight, VISUAL_ALIGNMENTS, VISUAL_WIDTHS } from "../src/app/visual-size.js";

export function requireValue(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { statusCode: status });
}

const fieldType = new Set(["text", "number", "boolean", "date", "datetime"]);
const id = /^[a-zA-Z0-9_.-]{1,120}$/;
const allowed = {
  sheet: "id name visuals filters layoutMode",
  visual: "id type title subtitle datasetId dimension measure aggregation colorField latitudeField longitudeField sankeyFields drillFields tooltipFields groupFields measureFields sort topN topMode numberFormat showLegend showLabels conditional layoutSpan layoutHeight layoutAlign layoutStretch filters",
  filter: "id field operator value values scope enabled sheetId visualId datasetId relative amount",
  parameter: "id name type value",
  calculation: "id name expression enabled datasetId",
  field: "key label type role format index"
};

const scalar = (value) => value === null || typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value)) ||
  (typeof value === "string" && value.length <= 20000);

function pick(input, kind) {
  requireValue(input && typeof input === "object" && !Array.isArray(input), `Invalid ${kind}.`);
  return Object.fromEntries(allowed[kind].split(" ").filter((key) => Object.hasOwn(input, key)).map((key) => [key, input[key]]));
}

function list(input, kind, limit, transform) {
  requireValue(Array.isArray(input) && input.length <= limit, `Invalid ${kind} list.`);
  const items = input.map(transform);
  requireValue(new Set(items.map((item) => item.id || item.key)).size === items.length, `Duplicate ${kind} IDs.`);
  return items;
}

function entity(input, kind, nested = {}) {
  const output = pick(input, kind);
  requireValue(typeof output.id === "string" && id.test(output.id), `Invalid ${kind} ID.`);
  requireValue(output.datasetId == null || (typeof output.datasetId === "string" && id.test(output.datasetId)), `Invalid ${kind} dataset ID.`);
  for (const [key, value] of Object.entries(output)) {
    if (Object.hasOwn(nested, key)) output[key] = nested[key](value);
    else requireValue(scalar(value) || (Array.isArray(value) && value.length <= 200 && value.every(scalar)), `Invalid ${kind} field ${key}.`);
  }
  return output;
}

const filters = (value) => list(value, "filter", 25, (item) => entity(item, "filter"));
export function validateDefinition(input) {
  requireValue(input?.version === 2, "Expected a version 2 Lensroom definition.");
  const sheets = list(input.sheets, "sheet", 100, (item) => entity(item, "sheet", {
    filters,
    visuals: (items) => list(items, "visual", 100, (visual) => entity(visual, "visual", { filters }))
  }));
  requireValue(sheets.length && sheets.every((sheet) => typeof sheet.name === "string" && Array.isArray(sheet.visuals)), "Add a named sheet with a visuals list.");
  for (const sheet of sheets) {
    sheet.filters ??= [];
    for (const visual of sheet.visuals) {
      requireValue(typeof visual.title === "string" && typeof visual.type === "string" && id.test(visual.type), "Each visual needs a title and chart type.");
      requireValue(visual.topN == null || (Number.isInteger(visual.topN) && visual.topN >= 0 && visual.topN <= 100), "Top N must be between 0 and 100.");
      requireValue(visual.layoutSpan == null || VISUAL_WIDTHS.some(([key]) => key === visual.layoutSpan), "Invalid visual width.");
      requireValue(visual.layoutAlign == null || VISUAL_ALIGNMENTS.some(([key]) => key === visual.layoutAlign), "Invalid visual alignment.");
      requireValue(visual.layoutStretch == null || typeof visual.layoutStretch === "boolean", "Invalid visual stretch.");
      requireValue(visual.layoutHeight == null || (Number.isInteger(visual.layoutHeight) && visualHeight(visual.layoutHeight) === visual.layoutHeight), "Invalid visual height.");
      for (const key of ["dimension", "measure", "colorField", "latitudeField", "longitudeField"]) {
        requireValue(!visual[key] || (typeof visual[key] === "string" && id.test(visual[key])), "Visual field bindings must be valid field IDs.");
      }
      for (const key of ["sankeyFields", "drillFields", "tooltipFields", "groupFields", "measureFields"]) {
        requireValue(visual[key] == null || (Array.isArray(visual[key]) && visual[key].every((item) => typeof item === "string" && id.test(item))), "Invalid visual field list.");
      }
    }
  }
  return {
    version: 2, mode: "analysis",
    activeSheetId: sheets.some((sheet) => sheet.id === input.activeSheetId) ? input.activeSheetId : sheets[0].id,
    sheets, filters: filters(input.filters ?? []),
    parameters: list(input.parameters ?? [], "parameter", 100, (item) => {
      const parameter = entity(item, "parameter");
      requireValue(["text", "number", "date", "multi"].includes(parameter.type), "Invalid parameter type.");
      return parameter;
    }),
    calculations: list(input.calculations ?? [], "calculation", 100, (item) => entity(item, "calculation"))
  };
}

export function validateSnapshot(input) {
  requireValue(typeof input?.name === "string" && input.name.length <= 200, "A snapshot needs a dataset name.");
  const fields = list(input.fields, "column", MAX_COLUMNS, (item) => {
    const field = pick(item, "field");
    requireValue(typeof field.key === "string" && id.test(field.key) &&
      typeof field.label === "string" && field.label.length <= 200 && fieldType.has(field.type), "Invalid dataset column.");
    return { key: field.key, label: field.label, type: field.type,
      role: field.type === "number" ? "measure" : "dimension",
      format: ["currency", "percent"].includes(field.format) ? field.format : field.type };
  }).map((field, index) => ({ ...field, index }));
  requireValue(fields.length && new Set(fields.map((field) => field.label.toLowerCase())).size === fields.length, "Dataset columns need unique labels.");
  requireValue(Array.isArray(input.rows) && input.rows.length <= MAX_ROWS &&
    input.rows.every((row) => Array.isArray(row) && row.length === fields.length && row.every(scalar)), "Invalid snapshot rows.");
  return { name: input.name, fields, rows: input.rows, source: { type: "hosted" } };
}

export function validateSnapshotBundle(input) {
  if (!Object.hasOwn(input ?? {}, "datasets")) return validateSnapshot(input);
  requireValue(input.datasets && typeof input.datasets === "object" && !Array.isArray(input.datasets), "Invalid dataset bundle.");
  const entries = Object.entries(input.datasets);
  requireValue(entries.length > 0 && entries.length <= 100, "A revision accepts 1–100 datasets.");
  requireValue(typeof input.defaultDatasetId === "string" && Object.hasOwn(input.datasets, input.defaultDatasetId), "Choose a default dataset.");
  const datasets = Object.fromEntries(entries.map(([key, dataset]) => {
    requireValue(id.test(key), "Invalid dataset ID.");
    return [key, validateSnapshot(dataset)];
  }));
  return { defaultDatasetId: input.defaultDatasetId, datasets };
}

export function requireVisualDatasets(definition, snapshot) {
  const available = snapshot.datasets ?? { hosted: snapshot };
  for (const sheet of definition.sheets) for (const visual of sheet.visuals) {
    requireValue(visual.datasetId == null || Object.hasOwn(available, visual.datasetId),
      "Reconnect every visual’s dataset before saving this revision.");
  }
}

const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const keyed = (value) => Array.isArray(value) && value.every((item) => plain(item) && typeof item.id === "string");
const keys = (...values) => [...new Set(values.flatMap((value) => Object.keys(value ?? {})))];
const property = (value, key) => Object.hasOwn(value, key) ? value[key] : undefined;

export function diffDefinitions(before, after, path = "") {
  if (isDeepStrictEqual(before, after)) return [];
  if (plain(before) && plain(after)) {
    return keys(before, after).flatMap((key) => diffDefinitions(property(before, key), property(after, key), `${path}/${key}`));
  }
  if (keyed(before) && keyed(after)) {
    const order = diffDefinitions(before.map((item) => item.id), after.map((item) => item.id), `${path}/order`);
    const index = (value) => Object.fromEntries(value.map((item) => [item.id, item]));
    return [...order, ...diffDefinitions(index(before), index(after), path)];
  }
  return [{ path, before, after }];
}

export function mergeDefinitions(base, ours, theirs, resolutions = {}) {
  const conflicts = [];
  function merge(a, b, c, path) {
    if (isDeepStrictEqual(b, c) || isDeepStrictEqual(a, c)) return b;
    if (isDeepStrictEqual(a, b)) return c;
    if ([a, b, c].every(plain)) {
      return Object.fromEntries(keys(a, b, c).map((key) => [key, merge(property(a, key), property(b, key), property(c, key), `${path}/${key}`)])
        .filter(([, value]) => value !== undefined));
    }
    if ([a, b, c].every(keyed)) {
      const order = merge(a.map((item) => item.id), b.map((item) => item.id), c.map((item) => item.id), `${path}/order`);
      const ids = [...new Set([...order, ...b.map((item) => item.id), ...c.map((item) => item.id)])];
      return ids.map((id) => merge(a.find((item) => item.id === id), b.find((item) => item.id === id),
        c.find((item) => item.id === id), `${path}/${id}`)).filter((value) => value !== undefined);
    }
    const choice = Object.hasOwn(resolutions, path) ? resolutions[path] : null;
    if (choice === "ours") return b;
    if (choice === "theirs") return c;
    conflicts.push({ path, base: a, ours: b, theirs: c });
    return b;
  }
  return { definition: merge(base, ours, theirs, ""), conflicts };
}
