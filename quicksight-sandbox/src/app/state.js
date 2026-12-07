import { datasets as seeds } from "../data.js";
import { loadDefinition } from "./persistence.js";

let serial = Date.now();
export const uid = (prefix) => `${prefix}_${++serial}`;

export function createStore() {
  const datasets = Object.fromEntries(Object.entries(structuredClone(seeds)).map(([key, dataset]) => [key, normalizeSeed(dataset)]));
  const saved = typeof localStorage !== "undefined" ? loadDefinition() : null;
  const base = saved || defaultDefinition();
  const datasetId = Object.hasOwn(datasets, base.defaultDatasetId) ? base.defaultDatasetId : "sales";
  return { ...base, datasets, datasetId, datasetCatalog: base.datasetCatalog ?? {}, activeRail: "fields", selectedVisualId: base.sheets[0]?.visuals[0]?.id, modal: null, toast: "", busy: false, sourceError: "", drillFilter: null };
}

export function defaultDefinition() {
  const sheetId = "sheet_overview";
  return { version: 2, mode: "analysis", activeSheetId: sheetId, filters: [], parameters: [], calculations: [], sheets: [{ id: sheetId, name: "Overview", filters: [], visuals: [
    visual("v_revenue", "kpi", "Total revenue", "region", "revenue", "sum"),
    visual("v_region", "bar", "Revenue by region", "region", "revenue", "sum"),
    visual("v_week", "line", "Weekly orders", "week", "orders", "sum"),
    visual("v_mix", "donut", "Order mix", "region", "orders", "sum")
  ] }] };
}

export function visual(id = uid("visual"), type = "bar", title = "New visual", dimension = "region", measure = "revenue", aggregation = "sum") { return { id, type, title, subtitle: "", dimension, measure, aggregation, colorField: "", latitudeField: "", longitudeField: "", sankeyFields: [], drillFields: [], drillLevel: 0, drillPath: [], tooltipFields: [], sort: type === "line" || type === "area" ? "source" : "desc", topN: 12, topMode: "top", numberFormat: "number", showLegend: true, showLabels: true, conditional: "none", filters: [] }; }
export const activeSheet = (state) => state.sheets.find((sheet) => sheet.id === state.activeSheetId) || state.sheets[0];
export const selectedVisual = (state) => activeSheet(state)?.visuals.find((item) => item.id === state.selectedVisualId);

function normalizeSeed(dataset) {
  const fields = dataset.fields.map((field) => ({ ...field, type: field.type === "measure" ? "number" : "text", role: field.type === "measure" ? "measure" : "dimension" }));
  return { ...dataset, fields, source: { type: "sample" }, timezone: "Asia/Kolkata" };
}
