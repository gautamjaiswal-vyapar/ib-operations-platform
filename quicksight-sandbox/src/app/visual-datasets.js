import { materializeCalculatedFields } from "../data/calculations.js";
import { applyFilters } from "../data/filters.js";
import { alignSnapshot } from "../data/dataset.js";

export function selectDefaultDataset(state, nextId) {
  const current = state.datasetId;
  if (current === nextId) return;
  for (const sheet of state.sheets) {
    for (const visual of sheet.visuals) visual.datasetId ??= current;
    for (const filter of sheet.filters ?? []) filter.datasetId ??= current;
  }
  for (const filter of state.filters) filter.datasetId ??= current;
  for (const calculation of state.calculations) calculation.datasetId ??= current;
  state.datasetId = nextId;
  state.drillFilter = null;
}

export function datasetView(state, sheet, id) {
  const source = Object.hasOwn(state.datasets, id) ? state.datasets[id] : null;
  if (!source) return null;
  const calculations = state.calculations.filter((item) => (item.datasetId ?? state.datasetId) === id);
  const dataset = calculations.length ? materializeCalculatedFields(source, calculations, state.parameters) : source;
  const filters = [...state.filters, ...(sheet.filters ?? []), ...(state.drillFilter ? [state.drillFilter] : [])]
    .filter((filter) => (filter.datasetId ?? state.datasetId) === id);
  const rows = filters.length ? applyFilters(dataset, dataset.rows, filters, { sheetId: sheet.id }) : dataset.rows;
  return { dataset, rows, id };
}

export function rebindVisual(visual, previous, next, id) {
  const byLabel = new Map(next.fields.map((field) => [field.label, field]));
  const keys = new Map((previous?.fields ?? []).map((field) => {
    const candidate = byLabel.get(field.label);
    return [field.key, candidate?.type === field.type ? candidate.key : ""];
  }));
  for (const key of ["dimension", "measure", "colorField", "latitudeField", "longitudeField"]) {
    visual[key] = keys.get(visual[key]) || "";
  }
  for (const key of ["groupFields", "measureFields", "sankeyFields", "drillFields", "tooltipFields"]) {
    if (Array.isArray(visual[key])) visual[key] = visual[key].map((value) => keys.get(value)).filter(Boolean);
  }
  visual.datasetId = id;
  visual.drillPath = [];
  visual.drillLevel = 0;
  visual.filters = [];
}

export function rememberDataset(state, id, dataset) {
  state.datasetCatalog ??= {};
  state.datasetCatalog[id] = {
    name: dataset.name,
    kind: dataset.source?.type,
    fields: dataset.fields.map(({ key, type, label }) => ({ key, type, label }))
  };
}

export function attachDataset(state, next, newId) {
  const kind = next.source?.type;
  const saved = Object.entries(state.datasetCatalog ?? {}).find(([, item]) => item.name === next.name && item.kind === kind);
  const id = saved?.[0] ?? newId;
  const prior = state.datasets[id] ?? saved?.[1];
  if (prior) {
    const comparison = alignSnapshot(prior, next);
    if (!comparison.compatible) return comparison;
    next = comparison.dataset;
  }
  selectDefaultDataset(state, id);
  state.datasets[id] = next;
  rememberDataset(state, id, next);
  return { compatible: true, id, dataset: next };
}
