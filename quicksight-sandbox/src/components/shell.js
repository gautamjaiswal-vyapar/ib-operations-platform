import { activeSheet, selectedVisual } from "../app/state.js";
import { datasetView } from "../app/visual-datasets.js";
import { aggregate, aggregateMap, aggregateSankey, aggregateSeries, formatValue, summarize } from "../data/aggregation.js";
import { applyFilters, distinctValues, MAX_FILTERS } from "../data/filters.js";
import { VISUAL_TYPES, isTable, tableBindings, validateVisual } from "../data/visuals.js";
import { aggregateTable } from "../data/table.js";
import { layoutSankey } from "../data/sankey-layout.js";
import { DEFAULT_VISUAL_HEIGHT, MAX_VISUAL_HEIGHT, MIN_VISUAL_HEIGHT, placeVisuals, VISUAL_ALIGNMENTS, VISUAL_WIDTHS, visualHeight } from "../app/visual-size.js";

export function renderApp(state) {
  const sheet = activeSheet(state);
  const cache = new Map();
  const forDataset = (id = state.datasetId) => {
    if (!cache.has(id)) cache.set(id, datasetView(state, sheet, id));
    return cache.get(id);
  };
  const { dataset, rows } = forDataset();
  state.view = { dataset, rows, sheet, forDataset };
  const composition = dashboardComposition(state, sheet);
  const placements = composition.feature ? [] : placeVisuals(composition.visuals);
  return `<div class="app-shell ${state.mode}">
    ${topbar(state, dataset)}
    ${state.mode === "analysis" || state.sheets.length > 1 ? sheetTabs(state, sheet) : ""}
    <div class="work-area">
      ${state.mode === "analysis" ? authorRail(state, dataset, sheet) : ""}
      <main class="analysis-canvas" id="workspace" tabindex="-1">
        <div class="overview-heading">
          <h1>${escapeHtml(state.hosted?.readOnly ? state.hosted.title : sheet.name)}</h1>
          <p><strong>${escapeHtml(dataset.name)}</strong><span aria-hidden="true">·</span>${rows.length.toLocaleString("en-IN")} / ${dataset.rows.length.toLocaleString("en-IN")} rows</p>
        </div>
        ${state.drillFilter ? `<div class="drill-banner"><span>Visual selection: ${escapeHtml(state.drillFilter.value)}</span><button onclick="void 0" id="clear-drill">Clear selection</button></div>` : ""}
        <div class="visual-grid ${composition.feature ? "overview-grid" : ""}">${composition.visuals.map((visual, index) =>
          visualCard(state, forDataset(visual.datasetId), sheet, visual, visual === composition.feature ? "feature" : visual === composition.kpi ? "metric" : "", placements[index])
        ).join("")}</div>
        ${sheet.visuals.length ? "" : '<div class="empty-canvas"><b>No visuals on this sheet</b><span>Use Visuals → Add visual.</span></div>'}
      </main>
      ${state.mode === "analysis" ? propertiesPanel(state, dataset) : ""}
    </div>
    <div class="toast" role="status" aria-live="polite" aria-atomic="true">${escapeHtml(state.toast)}</div>
    <input id="csv-input" type="file" accept=".csv,text/csv" hidden />
    <input id="definition-input" type="file" accept=".json,application/json" hidden />
    ${renderModal(state, dataset, sheet, rows)}
  </div>`;
}

function dashboardComposition(state, sheet) {
  const { visuals } = sheet;
  const feature = visuals.find((visual) => ["line", "area"].includes(visual.type));
  const kpi = visuals.find((visual) => visual.type === "kpi");
  const hasSavedSizes = visuals.some((visual) => visual.layoutSpan != null || visualHeight(visual.layoutHeight) !== null || visual.layoutAlign != null || visual.layoutStretch);
  if (state.mode !== "dashboard" || !feature || !kpi || hasSavedSizes || sheet.layoutMode === "manual") return { visuals };
  return { feature, kpi, visuals: [feature, kpi, ...visuals.filter((visual) => visual !== feature && visual !== kpi)] };
}

function topbar(state, dataset) {
  const brand = `<a class="brand" href="${state.hosted?.readOnly ? "/" : "#workspace"}"><span aria-hidden="true">▥</span><b>Lensroom</b></a>`;
  if (state.hosted?.readOnly) return `<header class="topbar topbar-published">${brand}</header>`;
  return `<header class="topbar">${brand}
    <div class="mode-switch" aria-label="View mode">
      <button type="button" onclick="void 0" data-mode="dashboard" aria-pressed="${state.mode === "dashboard"}">Dashboard</button>
      <button type="button" onclick="void 0" data-mode="analysis" aria-pressed="${state.mode === "analysis"}">Analysis</button>
    </div>
    <div class="top-actions">
      <label class="dataset-select">Default dataset<select id="dataset-select">${Object.entries(state.datasets).map(([key, item]) =>
        `<option value="${escapeHtml(key)}" ${key === state.datasetId ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}</select></label>
      ${dataset.source?.type === "chatbot" ? `<button type="button" onclick="void 0" id="refresh-chatbot" ${state.busy ? "disabled" : ""}>${state.busy ? "Refreshing…" : "Refresh chatbot"}</button>` : ""}
      <button type="button" onclick="void 0" id="source-menu">Sources</button>
      <button type="button" onclick="void 0" id="definition-menu">Definition</button>
      <button type="button" onclick="void 0" id="hosting-menu">${state.hosted ? `Workspace · ${escapeHtml(state.hosted.branch)}` : "Workspace"}</button>
    </div>
  </header>`;
}

function sheetTabs(state, sheet) {
  return `<nav class="sheet-tabs" aria-label="Analysis sheets">${state.sheets.map((item) => `<button onclick="void 0" data-sheet="${item.id}" aria-current="${item.id === sheet.id ? "page" : "false"}">${escapeHtml(item.name)}</button>`).join("")}${state.mode === "analysis" ? '<button onclick="void 0" id="add-sheet" class="add-sheet" aria-label="Add sheet">＋</button><button onclick="void 0" id="sheet-menu">Sheet actions</button>' : ""}</nav>`;
}

function authorRail(state, dataset, sheet) {
  const tabs = [["fields", "Fields"], ["visuals", "Visuals"], ["filters", `Filters ${state.filters.length + sheet.filters.length}`], ["parameters", "Parameters"], ["calculations", "Calculated"]];
  return `<aside class="author-rail"><div class="rail-tabs" role="tablist" aria-label="Author tools">${tabs.map(([id, label]) => `<button onclick="void 0" role="tab" data-rail="${id}" aria-selected="${state.activeRail === id}">${label}</button>`).join("")}</div><section class="rail-panel">${railContent(state, dataset, sheet)}</section></aside>`;
}

function railContent(state, dataset, sheet) {
  if (state.activeRail === "fields") return `<header><h2>Fields</h2><button onclick="void 0" id="add-calculation">＋ Calculated</button></header><div class="field-list">${dataset.fields.map((field) => `<div class="field-row"><span class="field-type">${field.type === "number" ? "#" : field.type === "date" || field.type === "datetime" ? "◷" : field.type === "boolean" ? "◩" : "A"}</span><span>${escapeHtml(field.label)}</span><small>${field.calculated ? "calculated" : field.role}</small></div>`).join("")}</div>`;
  if (state.activeRail === "visuals") return `<header><h2>Visuals</h2><button onclick="void 0" id="add-visual">＋ Add</button></header><div class="visual-palette">${VISUAL_TYPES.map(([id, label]) => `<button onclick="void 0" data-new-visual="${id}"><b>${visualGlyph(id)}</b><span>${label}</span></button>`).join("")}</div>`;
  if (state.activeRail === "filters") return `<header><h2>Filter list</h2><button onclick="void 0" id="add-filter" ${state.filters.length + sheet.filters.length >= MAX_FILTERS ? "disabled" : ""}>＋ Add</button></header><p class="panel-meta">${state.filters.length + sheet.filters.length} / ${MAX_FILTERS} active</p><div class="filter-list">${[...state.filters, ...sheet.filters].map((filter, index) => filterItem(state, filter, index)).join("") || '<div class="empty-panel">No filters</div>'}</div><button onclick="void 0" id="clear-filters" class="panel-wide" ${state.filters.length + sheet.filters.length ? "" : "disabled"}>Clear all filters</button>`;
  if (state.activeRail === "parameters") return `<header><h2>Parameters</h2><button onclick="void 0" id="add-parameter">＋ Add</button></header><div class="entity-list">${state.parameters.map((parameter) => `<article><div><b>${escapeHtml(parameter.name)}</b><span>${escapeHtml(parameter.type)} · ${escapeHtml(Array.isArray(parameter.value) ? parameter.value.join(", ") : parameter.value)}</span></div><button onclick="void 0" data-edit-parameter="${parameter.id}">Edit</button></article>`).join("") || '<div class="empty-panel">No parameters</div>'}</div>`;
  return `<header><h2>Calculated fields</h2><button onclick="void 0" id="add-calculation">＋ Add</button></header><div class="entity-list">${state.calculations.map((calculation) => `<article><div><b>${escapeHtml(calculation.name)}</b><span>${escapeHtml(calculation.expression)}</span></div><button onclick="void 0" data-edit-calculation="${calculation.id}">Edit</button></article>`).join("") || '<div class="empty-panel">No calculated fields</div>'}</div>`;
}

function filterItem(state, filter, index) {
  const dataset = state.view.forDataset(filter.datasetId)?.dataset ?? { fields: [], name: state.datasetCatalog?.[filter.datasetId]?.name || "Disconnected dataset" };
  const field = dataset.fields.find((item) => item.key === filter.field); const value = filter.values?.join(", ") || filter.value || filter.relative || "";
  return `<article class="filter-item ${filter.enabled === false ? "disabled" : ""}"><span>${index + 1}</span><div><b>${escapeHtml(field?.label || filter.field)}</b><p>${escapeHtml(filter.operator)} · ${escapeHtml(value)} · ${escapeHtml(filter.scope || "dataset")} · ${escapeHtml(dataset.name)}</p></div><div class="mini-actions"><button onclick="void 0" data-toggle-filter="${filter.id}" aria-label="${filter.enabled === false ? "Enable" : "Disable"} filter">${filter.enabled === false ? "○" : "●"}</button><button onclick="void 0" data-edit-filter="${filter.id}">Edit</button><button onclick="void 0" data-duplicate-filter="${filter.id}">Copy</button><button onclick="void 0" data-remove-filter="${filter.id}" aria-label="Remove filter">×</button></div></article>`;
}

function propertiesPanel(state, dataset) {
  const visual = selectedVisual(state);
  if (!visual) return `<aside class="properties-panel"><div class="empty-panel">Select a visual to configure it.</div></aside>`;
  const datasetId = visual.datasetId ?? state.datasetId;
  dataset = state.view.forDataset(datasetId)?.dataset ?? { fields: [] };
  const options = Object.entries(state.datasets).map(([key, source]) => ({ key, label: source.name }));
  if (!Object.hasOwn(state.datasets, datasetId)) options.unshift({ key: datasetId, label: state.datasetCatalog?.[datasetId]?.name || "Disconnected dataset" });
  const binding = select("Dataset", "visualDataset", datasetId, options);
  const dimensions = dataset.fields; const measures = dataset.fields.filter((field) => field.type === "number");
  const table = isTable(visual.type);
  const wells = table ? tableWells(visual, dataset, "properties") : visual.type === "sankey" ? fieldSelect("Measure", "measure", visual.measure, measures, true) : `${fieldSelect(visual.type === "map" ? "Location label" : "Group / X", "dimension", visual.dimension, dimensions)}${fieldSelect("Value", "measure", visual.measure, measures)}${fieldSelect("Color / group", "colorField", visual.colorField, dimensions, true)}`;
  const specialized = visual.type === "map" ? `${fieldSelect("Latitude", "latitudeField", visual.latitudeField, measures)}${fieldSelect("Longitude", "longitudeField", visual.longitudeField, measures)}<p class="field-help">Decimal degrees: latitude −90…90, longitude −180…180.</p>` : visual.type === "sankey" ? `${sankeyStageWells(visual, dataset, "properties")}` : "";
  return `<aside class="properties-panel"><header><h2>Properties</h2><span>${escapeHtml(visual.type)}</span></header><div class="property-section"><h3>Field wells</h3>${binding}${wells}${specialized}<label>Aggregation<select data-visual-prop="aggregation">${["sum", "avg", "count", "distinct", "min", "max"].map((item) => `<option value="${item}" ${visual.aggregation === item ? "selected" : ""}>${item}</option>`).join("")}</select></label></div><div class="property-section"><h3>Format visual</h3>${visualSizeWells(visual, activeSheet(state).visuals)}<label>${table ? "Sort by first measure" : "Sort"}<select data-visual-prop="sort"><option value="source" ${visual.sort === "source" ? "selected" : ""}>Source order</option><option value="desc" ${visual.sort === "desc" ? "selected" : ""}>Descending</option><option value="asc" ${visual.sort === "asc" ? "selected" : ""}>Ascending</option></select></label><label>${table ? "Top N (0 to disable ranking)" : "Top N"}<input data-visual-prop="topN" type="number" min="${table ? 0 : 1}" max="100" value="${Number(visual.topN ?? 12)}" /></label><label>Number format<select data-visual-prop="numberFormat"><option value="number" ${visual.numberFormat === "number" ? "selected" : ""}>Number</option><option value="currency" ${visual.numberFormat === "currency" ? "selected" : ""}>INR currency</option><option value="percent" ${visual.numberFormat === "percent" ? "selected" : ""}>Percent</option></select></label><label>Conditional formatting<select data-visual-prop="conditional"><option value="none" ${visual.conditional === "none" ? "selected" : ""}>None</option><option value="positive" ${visual.conditional === "positive" ? "selected" : ""}>Positive / negative</option><option value="heat" ${visual.conditional === "heat" ? "selected" : ""}>Heat scale</option></select></label><label class="check-row"><input data-visual-prop="showLegend" type="checkbox" ${visual.showLegend ? "checked" : ""}/> Legend</label><label class="check-row"><input data-visual-prop="showLabels" type="checkbox" ${visual.showLabels ? "checked" : ""}/> Data labels</label></div><div class="property-section"><h3>Interactions</h3>${multiFieldSelect("Drill hierarchy", "drillFields", visual.drillFields, dimensions)}<p class="field-help">Select 2–5 levels. Clicking a mark drills to the next level; the final level filters the sheet.</p></div></aside>`;
}

function visualSizeWells(visual, visuals) {
  const height = visualHeight(visual.layoutHeight);
  const position = visuals.indexOf(visual);
  const hasLayout = height != null || visual.layoutSpan != null || visual.layoutAlign != null || visual.layoutStretch;
  return `<fieldset class="visual-size-wells">
    <legend>Visual layout</legend>
    ${select("Width", "layoutSpan", visual.layoutSpan ?? "single", VISUAL_WIDTHS.map(([key, label]) => ({ key, label })))}
    <label>Height (px)<input name="layoutHeight" type="number" min="${MIN_VISUAL_HEIGHT}" max="${MAX_VISUAL_HEIGHT}" value="${height ?? ""}" placeholder="Auto"></label>
    ${select("Horizontal alignment", "layoutAlign", visual.layoutAlign ?? "auto", VISUAL_ALIGNMENTS.map(([key, label]) => ({ key, label })))}
    ${select("Position on sheet", "layoutPosition", String(position + 1),
      visuals.map((_, index) => ({ key: String(index + 1), label: `${index + 1} of ${visuals.length}` })))}
    <label class="check-row"><input type="checkbox" name="layoutStretch" ${visual.layoutStretch ? "checked" : ""}> Stretch to row height</label>
    <button type="button" onclick="void 0" id="reset-visual-layout" ${hasLayout ? "" : "disabled"}>Reset size and alignment</button>
  </fieldset>`;
}

function visualResizeButtons(visual) {
  const height = visualHeight(visual.layoutHeight) ?? DEFAULT_VISUAL_HEIGHT;
  const title = escapeHtml(visual.title);
  return `<button type="button" onclick="void 0" data-visual-resize="smaller" aria-label="Make ${title} shorter" title="Make visual shorter" ${height <= MIN_VISUAL_HEIGHT ? "disabled" : ""}>−</button>
    <button type="button" onclick="void 0" data-visual-resize="larger" aria-label="Make ${title} taller" title="Make visual taller" ${height >= MAX_VISUAL_HEIGHT ? "disabled" : ""}>+</button>`;
}

function fieldSelect(label, prop, value, fields, optional = false) {
  const placeholder = optional ? '<option value="">None</option>'
    : fields.some((field) => field.key === value) ? "" : '<option value="">Choose a field</option>';
  const options = fields.map((field) =>
    `<option value="${escapeHtml(field.key)}" ${field.key === value ? "selected" : ""}>${escapeHtml(field.label)}</option>`
  ).join("");
  return `<label>${label}<select data-visual-prop="${prop}">${placeholder}${options}</select></label>`;
}
function multiFieldSelect(label, prop, values = [], fields = []) { return `<label>${label}<select data-visual-prop="${prop}" multiple size="${Math.min(5, Math.max(3, fields.length))}">${fields.map((field) => `<option value="${field.key}" ${values.includes(field.key) ? "selected" : ""}>${escapeHtml(field.label)}</option>`).join("")}</select></label>`; }

function visualCard(state, sourceView, sheet, visual, placement, gridCell) {
  const sourceName = state.datasetCatalog?.[visual.datasetId]?.name || "this dataset";
  const { dataset, rows } = sourceView ?? { dataset: { fields: [], name: sourceName }, rows: [] };
  const scoped = [...(sheet.filters || []).filter((filter) => filter.scope === "visual"), ...(visual.filters || [])]
    .filter((filter) => (filter.datasetId ?? visual.datasetId ?? state.datasetId) === (visual.datasetId ?? state.datasetId));
  const pathFilters = (visual.drillPath || []).map((step, index) => ({ id: `drill_${visual.id}_${index}`, field: step.field, operator: "equals", value: step.value, scope: "visual", visualId: visual.id }));
  const visualRows = applyFilters(dataset, rows, [...scoped, ...pathFilters], { sheetId: sheet.id, visualId: visual.id });
  const hierarchy = visual.drillFields || []; const level = Math.min(visual.drillLevel || 0, Math.max(hierarchy.length - 1, 0)); const effective = hierarchy.length ? { ...visual, dimension: hierarchy[level] } : visual;
  const error = sourceView ? validateVisual(effective, dataset) : `Reconnect ${sourceName} in Sources, or choose a dataset in Properties.`;
  const selected = state.selectedVisualId === visual.id;
  const subtitle = isTable(visual.type) ? `${tableBindings(visual).groups.length} group columns · ${tableBindings(visual).measures.length || 1} measures` : `${visual.aggregation} · ${dataset.fields.find((field) => field.key === visual.measure)?.label || "rows"}`;
  const breadcrumb = hierarchy.length ? `<nav class="drill-path" aria-label="Drill path"><button onclick="void 0" data-drill-reset="${visual.id}" ${level === 0 ? "disabled" : ""}>${escapeHtml(dataset.fields.find((field) => field.key === hierarchy[0])?.label || "Level 1")}</button>${(visual.drillPath || []).map((step) => `<span>›</span><button onclick="void 0" data-drill-back="${visual.id}">${escapeHtml(step.value)}</button>`).join("")}<span class="drill-level">Viewing ${escapeHtml(dataset.fields.find((field) => field.key === effective.dimension)?.label || "group")}</span></nav>` : "";
  const height = visualHeight(visual.layoutHeight);
  const layout = `${visual.layoutSpan === "full" ? " visual-full-width" : ""}${height == null ? "" : " visual-custom-height"}${placement ? " overview-" + placement : ""}`;
  const styles = [
    height == null ? "" : `--visual-height:${height}px`,
    gridCell ? `--visual-col:${gridCell.column};--visual-span:${gridCell.span};--visual-row:${gridCell.row}` : ""
  ].filter(Boolean).join(";");
  const settings = placement === "feature" ? { ...effective, overviewFeature: true } : effective;
  return `<article class="visual-card ${selected ? "selected" : ""}${layout}${visual.layoutStretch ? " visual-stretch" : ""}" data-select-visual="${escapeHtml(visual.id)}" ${styles ? `style="${styles}"` : ""}><header><div><h2>${escapeHtml(visual.title)}</h2><p>${escapeHtml(visual.subtitle || subtitle)}</p></div>${state.mode === "analysis" ? `<div class="card-actions">${visualResizeButtons(visual)}<button onclick="void 0" data-duplicate-visual="${visual.id}">Duplicate</button><button onclick="void 0" data-edit-visual="${visual.id}">Edit</button><button onclick="void 0" data-remove-visual="${visual.id}">Remove</button></div>` : ""}</header>${breadcrumb}<div class="visual-body">${error ? `<div class="visual-error">${escapeHtml(error)}</div>` : renderVisual(dataset, visualRows, settings)}</div><footer><span>${escapeHtml(dataset.name)} · ${visualRows.length.toLocaleString("en-IN")} rows</span><span>${escapeHtml(visual.type)}</span>${state.mode === "analysis" ? `<button type="button" onclick="void 0" class="visual-resize-grip" data-visual-grip aria-label="Resize ${escapeHtml(visual.title)}" title="Drag to resize or press Enter for layout settings">⤡</button>` : ""}</footer></article>`;
}

function renderVisual(dataset, rows, visual) {
  if (!rows.length) return '<div class="visual-empty"><b>No matching rows</b><span>Change or clear a filter.</span></div>';
  if (isTable(visual.type)) return tableVisual(aggregateTable(dataset, rows, visual), visual);
  if (visual.type === "stacked") return stackedVisual(dataset, rows, visual);
  if (visual.type === "map") return mapVisual(dataset, rows, visual);
  if (visual.type === "sankey") return sankeyVisual(dataset, rows, visual);
  const measure = dataset.fields.find((field) => field.key === visual.measure);
  if (visual.type === "kpi") {
    const value = summarize(dataset, rows, visual);
    return Number.isFinite(value) ? `<div class="kpi"><strong>${valueLabel(visual, value, measure?.format)}</strong><span>${rows.length.toLocaleString("en-IN")} records</span></div>` :
      '<div class="visual-error">The total exceeds the supported numeric range.</div>';
  }
  const values = aggregate(dataset, rows, visual);
  if (values.some((item) => !Number.isFinite(item.value))) return '<div class="visual-error">The total exceeds the supported numeric range.</div>';
  if (visual.type === "donut") return donutVisual(values, visual);
  if (visual.type === "line" || visual.type === "area") return lineVisual(values, visual, visual.type === "area");
  if (visual.type === "column") return columnVisual(values, visual);
  if (visual.type === "scatter") return scatterVisual(values, visual);
  return barVisual(values, measure, visual);
}

function chartScale(values) {
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  // Normalizing first keeps the range finite even when opposite extremes are large.
  const magnitude = Math.max(1, Math.abs(min), max);
  const low = min / magnitude, span = (max / magnitude - low) || 1;
  return (value) => (value / magnitude - low) / span;
}

function valueLabel(visual, value, fallback) {
  return formatValue(value, ["count", "distinct"].includes(visual.aggregation) ? "number" : visual.numberFormat || fallback);
}

function barVisual(values, measure, visual) {
  const shown = values.slice(0, 20);
  const scale = chartScale(shown.map((item) => item.value));
  const zero = scale(0);
  return `<div class="bars">${shown.map((item) => {
    const mark = scale(item.value), label = valueLabel(visual, item.value, measure?.format);
    return `<button type="button" onclick="void 0" class="bar-row" title="${escapeHtml(item.label + ": " + label)}" data-drill-value="${escapeHtml(item.label)}" data-drill-field="${escapeHtml(visual.dimension)}">
      <span>${escapeHtml(item.label)}</span><i class="signed-track" style="--zero:${zero * 100}%">
      <b class="${item.value < 0 ? "negative" : ""}" style="left:${Math.min(mark, zero) * 100}%;width:${Math.abs(mark - zero) * 100}%"></b></i>
      ${visual.showLabels !== false ? `<em>${escapeHtml(label)}</em>` : ""}</button>`;
  }).join("")}</div>`;
}

function columnVisual(values, visual) {
  return columnsVisual(values.slice(0, 14).map((item) => ({
    label: item.label, series: [{ name: item.label, value: item.value }]
  })), visual);
}

function stackedVisual(dataset, rows, visual) {
  return columnsVisual(aggregateSeries(dataset, rows, visual).slice(0, 12), visual);
}

function columnsVisual(groups, visual) {
  const totals = groups.map((group) => group.series.reduce((sum, item) => {
    sum[item.value < 0 ? 0 : 1] += item.value;
    return sum;
  }, [0, 0]));
  if (totals.flat().some((value) => !Number.isFinite(value))) return '<div class="visual-error">The total exceeds the supported numeric range.</div>';
  const scale = chartScale(totals.flat());
  const colors = palette();
  const seriesNames = [...new Set(groups.flatMap((group) => group.series.map((item) => item.name)))];
  if (visual.type === "stacked" && seriesNames.length > 30) {
    return '<div class="visual-error">This chart has more than 30 color groups. Filter the data or choose a lower-cardinality color field.</div>';
  }
  const colorIndex = new Map(seriesNames.map((name, index) => [name, index]));
  return `<div class="columns">${groups.map((group, groupIndex) => {
    let negative = 0, positive = 0;
    const label = valueLabel(visual, totals[groupIndex][0] + totals[groupIndex][1]);
    const segments = group.series.map((item) => {
      const start = item.value < 0 ? negative : positive;
      const finish = start + item.value;
      if (item.value < 0) negative = finish; else positive = finish;
      const top = (1 - scale(Math.max(start, finish))) * 100;
      const height = Math.abs(scale(finish) - scale(start)) * 100;
      const color = visual.type === "stacked" ? colors[colorIndex.get(item.name) % colors.length] : "";
      return `<i class="${item.value < 0 ? "negative" : ""}" style="top:${top}%;height:${height}%${color ? ";background:" + color : ""}"
        title="${escapeHtml(item.name + ": " + valueLabel(visual, item.value))}"></i>`;
    }).join("");
    return `<button type="button" onclick="void 0" title="${escapeHtml(group.label + ": " + label)}" data-drill-value="${escapeHtml(group.label)}" data-drill-field="${escapeHtml(visual.dimension)}">
      <span class="column-track" style="--zero:${(1 - scale(0)) * 100}%">${segments}</span>
      <span>${escapeHtml(group.label)}</span>${visual.showLabels !== false ? `<span class="column-value">${escapeHtml(label)}</span>` : ""}</button>`;
  }).join("")}</div>${visual.type === "stacked" && visual.showLegend !== false ?
    `<ul class="stack-series-legend" aria-label="Color groups">${seriesNames.map((name, index) =>
      `<li><i style="background:${colors[index % colors.length]}"></i>${escapeHtml(name)}</li>`).join("")}</ul>` : ""}`;
}

function lineVisual(values, visual, area) {
  const shown = values.slice(0, 30);
  const yScale = chartScale(shown.map((item) => item.value));
  const baseline = 222 - yScale(0) * 195;
  const points = shown.map((item, index) => ({ ...item, x: 36 + index * 528 / Math.max(shown.length - 1, 1), y: 222 - yScale(item.value) * 195 }));
  const coordinates = points.map((item) => `${item.x},${item.y}`).join(" ");
  const areaPoints = points.length > 1 ? `${points[0].x},${baseline} ${coordinates} ${points.at(-1).x},${baseline}` : "";
  const pattern = "trend-" + [...String(visual.id)].map((character) => character.codePointAt(0).toString(16)).join("-");
  const texture = visual.overviewFeature && areaPoints
    ? `<defs>
      <linearGradient id="${pattern}-fade" x2="0%" y2="100%"><stop offset="0" stop-color="var(--signal)" stop-opacity=".24"/><stop offset="1" stop-color="var(--signal)" stop-opacity=".035"/></linearGradient>
      <pattern id="${pattern}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
        <line x1="0" y1="0" x2="0" y2="5" class="overview-trend-stripe"/>
      </pattern>
    </defs><polygon points="${areaPoints}" fill="url(#${pattern}-fade)"/><polygon points="${areaPoints}" fill="url(#${pattern})"/>` : "";
  const shape = area && points.length > 1
    ? `<polygon points="${areaPoints}" class="area-mark"/>`
    : `<polyline points="${coordinates}" class="line-mark"/>`;
  const grid = [28, 76, 125, 173, 222].map((y) => `<line class="trend-gridline" x1="36" x2="564" y1="${y}" y2="${y}"/>`).join("");
  const labels = points.filter((_, index) => index % Math.ceil(points.length / 6) === 0 || index === points.length - 1)
    .map((point) => `<text class="trend-axis-label" x="${point.x}" y="240" text-anchor="middle">${escapeHtml(shortLabel(point.label))}</text>`).join("");
  return `<svg class="line-chart" viewBox="0 0 600 245" aria-label="${area ? "Area" : "Line"} chart">
    ${grid}${texture}<line class="chart-baseline" x1="36" y1="${baseline}" x2="564" y2="${baseline}"/>${shape}
    ${labels}${points.map((point) => chartPoint(point, visual)).join("")}</svg>`;
}

function donutVisual(values, visual) {
  if (values.some((item) => item.value < 0)) return '<div class="visual-error">Donut charts require non-negative values. Use a bar chart for signed values.</div>';
  const shown = values.filter((item) => item.value > 0).slice(0, 12);
  if (!shown.length) return '<div class="visual-empty"><b>No positive values</b><span>Adjust the measure or filters.</span></div>';
  const maximum = Math.max(...shown.map((item) => item.value));
  const total = shown.reduce((sum, item) => sum + item.value / maximum, 0);
  let offset = 0;
  const colors = palette();
  const share = (item) => (item.value / maximum) / total;
  const stops = shown.map((item, index) => {
    const start = offset;
    offset += share(item) * 100;
    return `${colors[index]} ${start}% ${offset}%`;
  }).join(",");
  return `<div class="donut-layout"><div class="donut" style="background:conic-gradient(${stops})"><div><b>${shown.length}</b><span>shown groups</span></div></div>
    ${visual.showLegend || visual.showLabels !== false ? `<div class="legend">${shown.map((item, index) =>
      `<button type="button" onclick="void 0" data-drill-value="${escapeHtml(item.label)}" data-drill-field="${escapeHtml(visual.dimension)}">
      <i style="background:${colors[index]}"></i><span>${escapeHtml(item.label)}</span><b>${visual.showLabels === false ? "" : formatValue(share(item), "percent")}</b></button>`
    ).join("")}</div>` : ""}</div>`;
}

function scatterVisual(values, visual) {
  const shown = values.filter((item) => item.label.trim() !== "" && Number.isFinite(Number(item.label))).slice(0, 50);
  if (!shown.length) return '<div class="visual-empty"><b>No numeric X values</b><span>Choose a populated numeric field.</span></div>';
  const xScale = chartScale(shown.map((item) => Number(item.label)));
  const yScale = chartScale(shown.map((item) => item.value));
  const x = (value) => 36 + xScale(value) * 528;
  const y = (value) => 222 - yScale(value) * 195;
  return `<svg class="scatter-chart" viewBox="0 0 600 245" aria-label="Scatter chart">
    <line class="chart-baseline" x1="${x(0)}" x2="${x(0)}" y1="27" y2="222"/>
    <line class="chart-baseline" x1="36" x2="564" y1="${y(0)}" y2="${y(0)}"/>
    ${shown.map((item) => chartPoint({ ...item, x: x(Number(item.label)), y: y(item.value) }, visual)).join("")}</svg>`;
}

function chartPoint(point, visual) {
  const value = valueLabel(visual, point.value);
  const label = escapeHtml(point.label + ": " + value);
  return `<g class="chart-point" tabindex="0" role="button" aria-label="${label}" data-drill-value="${escapeHtml(point.label)}"
    data-drill-field="${escapeHtml(visual.dimension)}"><title>${label}</title>
    <circle cx="${point.x}" cy="${point.y}" r="5"/>
    ${visual.showLabels !== false ? `<text class="chart-value" x="${point.x}" y="${point.y - 9}" text-anchor="middle">${escapeHtml(value)}</text>` : ""}</g>`;
}

function mapVisual(dataset, rows, visual) {
  const points = aggregateMap(dataset, rows, visual);
  if (!points.length) return '<div class="visual-empty"><b>No valid coordinates</b><span>Use decimal latitude and longitude values.</span></div>';
  if (points.some((point) => !Number.isFinite(point.value))) return '<div class="visual-error">The total exceeds the supported numeric range.</div>';
  const shown = points.slice(0, 100);
  const max = Math.max(1, ...shown.map((point) => Math.abs(point.value)));
  const x = (longitude) => 20 + (longitude + 180) / 360 * 560;
  const y = (latitude) => 20 + (90 - latitude) / 180 * 260;
  const grid = [-180, -120, -60, 0, 60, 120, 180].map((lon) =>
    `<line x1="${x(lon)}" y1="20" x2="${x(lon)}" y2="280"/><text x="${x(lon)}" y="295" text-anchor="middle">${lon}°</text>`).join("") +
    [-90, -60, -30, 0, 30, 60, 90].map((lat) =>
      `<line x1="20" y1="${y(lat)}" x2="580" y2="${y(lat)}"/><text x="20" y="${y(lat) - 3}">${lat}°</text>`).join("");
  const marks = shown.map((point) => {
    const description = `${point.label} · ${point.latitude.toFixed(3)}, ${point.longitude.toFixed(3)} · ${valueLabel(visual, point.value)}`;
    const radius = Math.sqrt(Math.abs(point.value) / max) * 14;
    return `<g class="chart-point" tabindex="0" role="button" aria-label="${escapeHtml(description)}" data-drill-value="${escapeHtml(point.label)}" data-drill-field="${escapeHtml(visual.dimension)}">
      <title>${escapeHtml(description)}</title>
      <circle class="map-point ${point.value < 0 ? "map-negative" : ""}" cx="${x(point.longitude)}" cy="${y(point.latitude)}" r="${radius || 2}"/>
      ${visual.showLabels !== false && shown.length <= 12 ? `<text class="chart-value" x="${x(point.longitude)}" y="${Math.max(12, y(point.latitude) - radius - 4)}" text-anchor="middle">${escapeHtml(valueLabel(visual, point.value))}</text>` : ""}
    </g>`;
  }).join("");
  return `<div><svg class="coordinate-map" viewBox="0 0 600 300" role="group" aria-label="Latitude and longitude bubble chart">
    <rect width="600" height="300" rx="12"/><g class="map-grid">${grid}</g>${marks}</svg>
    ${points.length > shown.length ? `<p class="table-note">Showing ${shown.length} of ${points.length} locations. Filter to see other locations.</p>` : ""}</div>`;
}

function sankeyVisual(dataset, rows, visual) {
  const flow = aggregateSankey(dataset, rows, visual);
  if (flow.error) return `<div class="visual-error">${escapeHtml(flow.error)}</div>`;
  if (!flow.links.length) return '<div class="visual-empty"><b>No positive flow</b><span>Check the measure or adjust the filters.</span></div>';
  if (flow.categoryCounts.some((count) => count > 40) || flow.links.length > 800) {
    return '<div class="visual-error">This flow is too dense to read. Filter the data to at most 40 categories per stage and 800 links.</div>';
  }
  const layout = layoutSankey(flow.stages, flow.links);
  const { width, height, ribbons, columns, nodeWidth } = layout;
  const format = (value) => formatValue(value, visual.aggregation === "count" ? "number" : visual.numberFormat);
  const exact = new Intl.NumberFormat("en-IN", { maximumSignificantDigits: 21 });
  const names = palette();
  const pathLabel = (link) => `${link.source} → ${link.target}: ${format(link.value)}`;
  const paths = ribbons.map((link) =>
    `<path class="sankey-ribbon" d="${link.path}" fill="${names[link.sourceNode.index % names.length]}"><title>${escapeHtml(pathLabel(link))}</title></path>`
  ).join("");
  const stageLabels = flow.stages.map((stage, index) =>
    `<text class="sankey-stage-title" x="${16 + index * (width / flow.stages.length)}" y="24"><title>${escapeHtml(stage.label)}</title>${escapeHtml(shortLabel(stage.label))}</text>`
  ).join("");
  const nodes = columns.flatMap((column) => column.map((node) => {
    const stage = flow.stages[node.stage];
    const label = `${node.name} · ${format(node.value)}`;
    const y = node.y + Math.max(8, node.height / 2);
    const blank = node.name === "(blank)";
    return `<g class="sankey-node" ${blank ? "" : `tabindex="0" role="button" data-drill-value="${escapeHtml(node.name)}" data-drill-field="${escapeHtml(stage.key)}"`}
      aria-label="${escapeHtml(stage.label + ": " + label)}">
      <title>${escapeHtml(label)}</title>
      <rect x="${node.x}" y="${node.y}" width="${nodeWidth}" height="${node.height}" style="fill:${names[node.index % names.length]}"/>
      <rect class="sankey-node-hit" x="${node.x - 3}" y="${y - 10}" width="${nodeWidth + 6}" height="20"/>
      <text class="sankey-node-label" x="${node.x + nodeWidth + 6}" y="${y}">${escapeHtml(shortLabel(node.name))}</text>
      ${visual.showLabels !== false ? `<text class="sankey-node-value" x="${node.x + nodeWidth + 6}" y="${y + 13}">${escapeHtml(format(node.value))}</text>` : ""}
      </g>`;
  })).join("");
  const detailRows = ribbons.map((link) =>
    `<tr><td>${escapeHtml(flow.stages[link.stage].label)} → ${escapeHtml(flow.stages[link.stage + 1].label)}</td>
    <td>${escapeHtml(link.source)}</td><td>${escapeHtml(link.target)}</td><td>${escapeHtml(exact.format(link.value))}</td>
    <td>${formatValue(link.value / link.sourceNode.outgoing, "percent")}</td></tr>`
  ).join("");
  return `<div class="sankey-visual">
    <div class="sankey-scroll" tabindex="0" role="region" aria-label="Sankey flow diagram">
      <svg class="sankey-chart" style="--sankey-width:${width}px" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="group" aria-label="Weighted connections between stages">${paths}${stageLabels}${nodes}</svg>
    </div>
    <details class="sankey-details"><summary>Flow values (${ribbons.length})</summary>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Sankey flow values"><table>
        <thead><tr><th scope="col">Stages</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Value</th><th scope="col">Share of source</th></tr></thead>
        <tbody>${detailRows}</tbody></table></div>
    </details></div>`;
}

function shortLabel(value) {
  const characters = [...String(value)];
  return characters.length > 21 ? characters.slice(0, 20).join("") + "…" : characters.join("");
}
function tableVisual({ groupFields, measureFields, rows }, visual) {
  const pivot = visual.type === "pivot";
  const counts = ["count", "distinct"].includes(visual.aggregation);
  const valueFormat = (field) => counts ? "number" : visual.numberFormat && visual.numberFormat !== "number" ? visual.numberFormat : field?.format;
  return `<div class="table-scroll grouped-table" tabindex="0" role="region" aria-label="${escapeHtml(visual.title)} table">
    <table><thead><tr>${groupFields.map((field) => `<th scope="col">${escapeHtml(field.label)}</th>`).join("")}
      ${measureFields.map((field) => `<th scope="col" class="table-measure">${escapeHtml(field?.label || "Row count")}</th>`).join("")}
      ${pivot ? '<th scope="col" class="table-measure">Records</th>' : ""}</tr></thead>
      <tbody>${rows.slice(0, 100).map((row) => `<tr>${row.keys.map((value) => `<td>${escapeHtml(value === null ? "(null)" : value === "" ? "(blank)" : value)}</td>`).join("")}
        ${row.values.map((value, index) => `<td class="table-measure">${formatValue(value, valueFormat(measureFields[index]))}</td>`).join("")}
        ${pivot ? `<td class="table-measure">${formatValue(row.count)}</td>` : ""}</tr>`).join("")}</tbody></table>
    ${rows.length > 100 ? `<p class="table-note">Showing 100 of ${rows.length.toLocaleString("en-IN")} groups</p>` : ""}</div>`;
}

function renderModal(state, dataset, sheet, rows) {
  const modal = state.modal; if (!modal) return "";
  if (modal.type === "source") return modalShell("Data sources", sourceDialog(state, dataset), "source-form");
  if (modal.type === "visual") {
    const visual = modal.id ? sheet.visuals.find((item) => item.id === modal.id) : modal.draft;
    const source = state.view.forDataset(visual.datasetId);
    return modalShell(modal.id ? "Edit visual" : "Add visual", source ? visualDialog(state, source.dataset, modal) :
      '<p class="form-help">Reconnect the source in Sources or choose another dataset in Properties.</p>', source ? "visual-form" : "");
  }
  if (modal.type === "filter") {
    const source = state.view.forDataset(modal.draft.datasetId);
    return modalShell(modal.id ? "Edit filter" : `Add filter ${state.filters.length + sheet.filters.length + 1} of ${MAX_FILTERS}`,
      source ? `<p class="field-help">Dataset · ${escapeHtml(source.dataset.name)}</p>${filterDialog(state, source.dataset, source.rows, modal)}` :
        '<p class="form-help">Reconnect this filter’s dataset in Sources.</p>', source ? "filter-form" : "");
  }
  if (modal.type === "parameter") return modalShell(modal.id ? "Edit parameter" : "Add parameter", parameterDialog(state, modal), "parameter-form");
  if (modal.type === "calculation") return modalShell(modal.id ? "Edit calculated field" : "Add calculated field", calculationDialog(state, modal), "calculation-form");
  if (modal.type === "sheet") return modalShell("Sheet actions", sheetDialog(sheet), "sheet-form");
  if (modal.type === "definition") return modalShell("Analysis definition", definitionDialog(), "definition-form");
  if (modal.type === "confirm") return modalShell(modal.title, `<p class="confirm-copy">${escapeHtml(modal.message)}</p><div class="dialog-actions"><button onclick="void 0" type="button" data-close-modal>Cancel</button><button onclick="void 0" type="button" id="confirm-action" class="danger">${escapeHtml(modal.actionLabel)}</button></div>`);
  if (modal.type === "schema") return modalShell("Schema change needs repair", `<div class="schema-warning"><p>The refreshed source does not match the current schema.</p>${modal.missing?.length ? `<b>Missing columns</b><ul>${modal.missing.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : ""}${modal.changed?.length ? `<b>Changed types</b><ul>${modal.changed.map((item) => `<li>${escapeHtml(item.field)}: ${item.from} → ${item.to}</li>`).join("")}</ul>` : ""}<div class="dialog-actions"><button onclick="void 0" type="button" data-close-modal>Keep current data</button></div></div>`);
  return "";
}

function modalShell(title, body, formId = "") { const content = formId ? `<form id="${formId}" novalidate>${body}</form>` : body; return `<div class="dialog-backdrop" data-close-modal><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><header><h2 id="dialog-title">${escapeHtml(title)}</h2><button onclick="void 0" type="button" data-close-modal aria-label="Close dialog">×</button></header>${content}</section></div>`; }
function sourceDialog(state, dataset) {
  const { config, refreshId, tab } = state.modal;
  const chatbot = `
    <p class="connector-note">ChatGPT is the default. Custom API uses your server-configured chatbot. The selected provider receives the request and any source data you paste.</p>
    <fieldset ${state.busy ? "disabled" : ""}>
      <legend>${refreshId ? "Refresh chatbot dataset" : "Chatbot dataset"}</legend>
      <div class="form-grid">
        <label>Provider<select id="chatbot-provider" name="provider">
          <option value="chatgpt" ${config.provider === "chatgpt" ? "selected" : ""}>ChatGPT</option>
          <option value="custom" ${config.provider === "custom" ? "selected" : ""}>Custom chatbot API</option>
        </select></label>
        ${input("Dataset name", "name", config.name || "Chatbot dataset")}
      </div>
      <label>Dataset request<textarea class="resize-none" name="prompt" rows="4" placeholder="Return one row per region and week with region, week, revenue and orders.">${escapeHtml(config.prompt || "")}</textarea></label>
      <label>Source data<textarea class="resize-none" name="sourceText" rows="6" aria-describedby="chatbot-source-help" placeholder="Paste CSV, JSON or source notes.">${escapeHtml(config.sourceText || "")}</textarea></label>
      <p class="field-help" id="chatbot-source-help">Required for ChatGPT. Optional if your custom chatbot can retrieve the data itself.</p>
      ${state.hosted && !refreshId ? `<label class="check-row"><input name="replace" type="checkbox" ${config.replace ? "checked" : ""}> Refresh the current dataset and keep its field bindings</label>` : ""}
    </fieldset>
    <div class="form-error" id="source-error" tabindex="-1" role="status">${escapeHtml(state.sourceError)}</div>
    <div class="dialog-actions">
      <button onclick="void 0" type="button" id="cancel-chatbot" data-close-modal>Cancel</button>
      <button type="submit" class="primary" ${state.busy ? "disabled" : ""}>${state.busy ? "Waiting for chatbot…" : refreshId ? "Run and refresh" : "Run and load"}</button>
    </div>`;
  const csv = `<div class="upload-zone"><b>CSV import and refresh</b><p>Up to 20 MB, 100 columns and 100,000 browser-loaded rows.</p><button onclick="void 0" type="button" id="choose-csv">Choose CSV</button>${state.hosted || dataset.source?.type === "csv" ? '<button onclick="void 0" type="button" id="refresh-csv">Refresh dataset from CSV</button>' : ""}</div><div class="dialog-actions"><button onclick="void 0" type="button" data-close-modal>Close</button></div>`;
  return `<div class="source-tabs">${[["chatbot", "Chatbot"], ["csv", "CSV"]].map(([id, label]) =>
    `<button onclick="void 0" type="button" data-source-tab="${id}" aria-pressed="${tab === id}" ${state.busy ? "disabled" : ""}>${label}</button>`
  ).join("")}</div>${tab === "chatbot" ? chatbot : csv}`;
}
function visualDialog(state, dataset, modal) {
  const current = modal.id ? activeSheet(state).visuals.find((item) => item.id === modal.id) : modal.draft;
  const numeric = dataset.fields.filter((field) => field.type === "number");
  return `${input("Title", "title", current.title)}${input("Subtitle", "subtitle", current.subtitle)}
    <fieldset><legend>Visual type</legend><div class="type-picker">${VISUAL_TYPES.map(([id, label]) =>
      `<label><input type="radio" name="type" value="${id}" ${current.type === id ? "checked" : ""}/><span><b>${visualGlyph(id)}</b>${label}</span></label>`).join("")}</div></fieldset>
    <div class="table-dialog-wells">${tableWells(current, dataset, "dialog")}</div>
    <div class="chart-dialog-wells">
      <div class="sankey-dialog-wells">${sankeyStageWells(current, dataset, "dialog")}</div>
      <div class="form-grid">
        <div class="chart-group-well">${select("Group / location label", "dimension", current.dimension, dataset.fields)}</div>
        ${select("Measure", "measure", current.measure, dataset.fields)}
        <div class="map-dialog-well">${select("Map latitude", "latitudeField", current.latitudeField, numeric)}</div>
        <div class="map-dialog-well">${select("Map longitude", "longitudeField", current.longitudeField, numeric)}</div>
      </div>
    </div>
    ${select("Aggregation", "aggregation", current.aggregation, ["sum", "avg", "count", "distinct", "min", "max"].map((value) => ({ key: value, label: value })))}
    <div class="form-error" id="visual-error" role="status"></div><div class="dialog-actions"><button onclick="void 0" type="button" data-close-modal>Cancel</button><button type="submit" class="primary">${modal.id ? "Save visual" : "Add visual"}</button></div>`;
}

function sankeyStageWells(visual, dataset, context) {
  const stages = visual.sankeyFields || [];
  const visible = Math.max(2, stages.length);
  const maxStages = Math.min(5, Math.max(2, dataset.fields.length));
  const rows = Array.from({ length: maxStages }, (_, index) => {
    const options = dataset.fields.map((field) =>
      `<option value="${escapeHtml(field.key)}" ${field.key === stages[index] ? "selected" : ""}>${escapeHtml(field.label)}</option>`
    ).join("");
    return `<div class="sankey-stage-row" data-sankey-stage ${index >= visible ? "hidden" : ""}>
      <label>Stage ${index + 1}<select name="sankeyFields" aria-describedby="sankey-help-${context}" ${index >= visible ? "disabled" : ""}>
        <option value="">Choose a column</option>${options}
      </select></label>
      <button type="button" onclick="void 0" data-remove-sankey-stage aria-label="Remove stage ${index + 1}" ${visible <= 2 ? "hidden" : ""}>Remove</button>
    </div>`;
  }).join("");
  return `<fieldset class="sankey-stage-wells" data-sankey-stages>
    <legend>Sankey stages</legend>
    <p id="sankey-help-${context}" class="field-help">Choose 2–5 different columns. The flow follows the stage numbers.</p>
    ${rows}
    <div class="sankey-stage-actions">
      <button type="button" onclick="void 0" data-add-sankey-stage ${visible >= maxStages ? "disabled" : ""}>＋ Add stage</button>
      ${context === "properties" ? '<button type="button" onclick="void 0" data-apply-sankey-stages>Apply stages</button>' : ""}
    </div>
    ${context === "properties" ? '<p class="form-error" data-sankey-stage-error role="status"></p>' : ""}
  </fieldset>`;
}

function tableWells(visual, dataset, context) {
  const { groups, measures } = tableBindings(visual);
  function well(label, name, selected) {
    const chosen = new Set(selected);
    const fields = dataset.fields.map((field, index) => {
      const key = escapeHtml(field.key);
      return `<label class="check-row"><input id="table-${context}-${name}-${index}" type="checkbox" name="${name}" value="${key}"
        ${chosen.has(field.key) ? "checked" : ""} ${field.type === "number" ? "data-numeric" : ""}/>
        <span>${escapeHtml(field.label)}</span></label>`;
    }).join("");
    const all = name === "measureFields" && dataset.fields.some((field) => field.type === "number")
      ? '<button type="button" onclick="void 0" data-all-table-measures>Select all numeric measures</button>' : "";
    return `<fieldset class="table-well"><legend>${label}</legend>${all}<div class="table-well-options">${fields}</div></fieldset>`;
  }
  return `<div class="table-wells" data-table-wells="${context}">
    ${well("Group by", "groupFields", groups)}
    ${well("Measures", "measureFields", measures)}
    <p class="field-help">Choose columns in dataset order. For text measures, use Count or Distinct count.</p>
    </div>`;
}
function filterDialog(state, dataset, rows, modal) { const draft = modal.draft; const field = dataset.fields.find((item) => item.key === draft.field) || dataset.fields[0]; const operators = operatorsFor(field.type); const distinct = distinctValues(dataset, rows, field.key, draft.search || "", 200); const multi = ["in", "not_in"].includes(draft.operator); return `<div class="form-grid">${select("Column", "field", field.key, dataset.fields)}${select("Scope", "scope", draft.scope || "dataset", [{ key: "dataset", label: "Dataset" }, { key: "sheet", label: "Sheet" }, { key: "visual", label: "Selected visual" }])}${select("Condition", "operator", draft.operator, operators.map(([key, label]) => ({ key, label })))}</div>${multi ? `<div class="value-picker"><label>Search values<div class="search-wrap"><input id="value-search" type="search" value="${escapeHtml(draft.search || "")}"/><button onclick="void 0" type="button" id="clear-value-search" ${draft.search ? "" : "disabled"}>Clear</button></div></label><div class="value-picker-meta"><span>${distinct.total} matching values${distinct.truncated ? " · first 200 shown" : ""}</span><button onclick="void 0" type="button" id="select-visible">Select visible</button><button onclick="void 0" type="button" id="clear-selected-values">Clear</button></div><div class="value-options">${distinct.values.map((value) => `<label><input type="checkbox" name="values" value="${escapeHtml(value)}" ${(draft.values || []).map(String).includes(String(value)) ? "checked" : ""}/><span>${escapeHtml(value)}</span></label>`).join("")}</div><p>${draft.values?.length || 0} selected</p></div>` : filterValueControl(field, draft)}<div class="form-error" id="filter-error"></div><div class="dialog-actions"><button onclick="void 0" type="button" data-close-modal>Cancel</button><button onclick="void 0" type="submit" class="primary">Apply filter</button></div>`; }
function parameterDialog(state, modal) { const current = modal.id ? state.parameters.find((item) => item.id === modal.id) : modal.draft; return `<div class="form-grid">${input("Name", "name", current.name)}${select("Type", "type", current.type, ["text", "number", "date", "multi"].map((value) => ({ key: value, label: value })))}${input("Value", "value", Array.isArray(current.value) ? current.value.join(",") : current.value)}</div><div class="form-error" id="parameter-error"></div><div class="dialog-actions"><button onclick="void 0" type="button" data-close-modal>Cancel</button><button onclick="void 0" type="submit" class="primary">Save parameter</button></div>`; }
function calculationDialog(state, modal) { const current = modal.id ? state.calculations.find((item) => item.id === modal.id) : modal.draft; return `${input("Name", "name", current.name)}<label>Expression<textarea name="expression" rows="6" placeholder="ifelse({Revenue} > 100000, {Revenue} * 1.1, {Revenue})">${escapeHtml(current.expression || "")}</textarea></label><p class="form-help">Use {Field name}, arithmetic, comparisons, ifelse, coalesce, concat, year, month and day.</p><div class="form-error" id="calculation-error"></div><div class="dialog-actions"><button onclick="void 0" type="button" data-close-modal>Cancel</button><button onclick="void 0" type="submit" class="primary">Save calculated field</button></div>`; }
function sheetDialog(sheet) { return `${input("Sheet name", "name", sheet.name)}<div class="sheet-actions"><button onclick="void 0" type="submit" name="action" value="rename">Rename</button><button onclick="void 0" type="submit" name="action" value="duplicate">Duplicate</button><button onclick="void 0" type="submit" name="action" value="left">Move left</button><button onclick="void 0" type="submit" name="action" value="right">Move right</button><button onclick="void 0" type="submit" name="action" value="remove" class="danger">Remove sheet</button></div>`; }
function definitionDialog() { return `<div class="definition-actions"><button onclick="void 0" type="button" id="save-definition">Save locally</button><button onclick="void 0" type="button" id="export-definition">Export JSON</button><button onclick="void 0" type="button" id="import-definition">Import JSON</button><button onclick="void 0" type="button" id="reset-analysis" class="danger">Reset analysis</button></div><p class="form-help">Definitions exclude imported rows and cloud credentials.</p><div class="dialog-actions"><button onclick="void 0" type="button" data-close-modal>Close</button></div>`; }
function filterValueControl(field, draft) { if (["blank", "not_blank", "true", "false"].includes(draft.operator)) return ""; if (["between", "outside"].includes(draft.operator)) return `<div class="form-grid">${input("Minimum / start", "min", draft.values?.[0], field.type === "number" ? "number" : "date")}${input("Maximum / end", "max", draft.values?.[1], field.type === "number" ? "number" : "date")}</div>`; if (draft.operator === "relative") return `<div class="form-grid">${select("Period", "relative", draft.relative || "last_days", [{ key: "today", label: "Today" }, { key: "yesterday", label: "Yesterday" }, { key: "last_days", label: "Last N days" }, { key: "this_week", label: "This week" }, { key: "previous_week", label: "Previous week" }, { key: "this_month", label: "This month" }, { key: "previous_month", label: "Previous month" }, { key: "this_quarter", label: "This quarter" }, { key: "previous_quarter", label: "Previous quarter" }, { key: "this_year", label: "This year" }, { key: "previous_year", label: "Previous year" }])}${input("N", "amount", draft.amount || 7, "number")}</div>`; return input("Value", "value", draft.value, field.type === "number" ? "number" : field.type === "date" || field.type === "datetime" ? "date" : "text"); }

function operatorsFor(type) { if (type === "number") return [["equals", "Equals"], ["not_equals", "Not equal"], ["gt", "Greater than"], ["gte", "Greater or equal"], ["lt", "Less than"], ["lte", "Less or equal"], ["between", "Between"], ["outside", "Outside range"], ["blank", "Is blank"], ["not_blank", "Is not blank"]]; if (type === "date" || type === "datetime") return [["on", "On"], ["before", "Before"], ["after", "After"], ["between", "Between"], ["relative", "Relative period"], ["blank", "Is blank"], ["not_blank", "Is not blank"]]; if (type === "boolean") return [["true", "True"], ["false", "False"], ["blank", "Is blank"]]; return [["in", "Is any of"], ["not_in", "Is not any of"], ["equals", "Equals"], ["not_equals", "Does not equal"], ["contains", "Contains"], ["not_contains", "Does not contain"], ["starts_with", "Starts with"], ["ends_with", "Ends with"], ["blank", "Is blank"], ["not_blank", "Is not blank"]]; }
function input(label, name, value = "", type = "text") { return `<label>${label}<input name="${name}" type="${type}" value="${escapeHtml(value ?? "")}"/></label>`; }
function select(label, name, value, options) { return `<label>${label}<select name="${name}">${options.map((option) => `<option value="${escapeHtml(option.key)}" ${option.key === value ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}</select></label>`; }
function visualGlyph(type) { return ({ kpi: "123", bar: "▥", column: "▥", stacked: "▤", line: "⌁", area: "◿", donut: "◔", scatter: "∴", map: "◎", sankey: "⇥", table: "▦", pivot: "⊞" })[type] || "□"; }
function palette() { return ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)", "var(--series-6)"]; }
export function escapeHtml(value) { return String(value ?? "").replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[char])); }
