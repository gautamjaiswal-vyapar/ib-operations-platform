import "./styles.css";
import "./extra.css";
import "./hosting.css";
import "./workspace.css";
import { connectHosting } from "./app/hosting-ui.js";
import { createStore, activeSheet, selectedVisual, uid, visual, defaultDefinition } from "./app/state.js";
import { clearDefinition, exportDefinition, importDefinition, saveDefinition } from "./app/persistence.js";
import { renderApp } from "./components/shell.js";
import { compileExpression } from "./data/calculations.js";
import { alignSnapshot, datasetFromRecords, parseCsv } from "./data/dataset.js";
import { attachDataset, rebindVisual, rememberDataset, selectDefaultDataset } from "./app/visual-datasets.js";
import { distinctValues, MAX_FILTERS, validateFilter } from "./data/filters.js";
import { isTable, validateSankeyStages, validateVisual } from "./data/visuals.js";
import { MAX_VISUAL_HEIGHT, MIN_VISUAL_HEIGHT, moveVisual, nearestVisualWidth, placeVisuals,
  stepVisualHeight, VISUAL_ALIGNMENTS, VISUAL_WIDTHS, visualHeight } from "./app/visual-size.js";

const app = document.querySelector("#app");
const state = createStore();
let requestController = null;
let searchTimer = null;
let resizeDrag = null;

function render(focusSelector = "") {
  app.innerHTML = renderApp(state);
  document.title = `${activeSheet(state).name} | Lensroom`;
  if (state.modal) requestAnimationFrame(() => document.querySelector(focusSelector || ".dialog input, .dialog select, .dialog textarea, .dialog button")?.focus());
  else if (focusSelector) requestAnimationFrame(() => document.querySelector(focusSelector)?.focus());
}

function announce(message) { state.toast = message; render(); window.setTimeout(() => { if (state.toast === message) { state.toast = ""; app.querySelector(".toast").textContent = ""; } }, 2400); }
function persist() { try { if (!state.hosted) saveDefinition(state); } catch { /* storage may be unavailable */ } }

app.addEventListener("pointerdown", (event) => {
  const grip = event.target.closest("[data-visual-grip]");
  if (!grip || state.mode !== "analysis" || resizeDrag || event.button !== 0) return;
  const card = grip.closest("[data-select-visual]");
  const grid = card.closest(".visual-grid");
  const visuals = activeSheet(state).visuals;
  const index = visuals.findIndex((item) => item.id === card.dataset.selectVisual);
  if (index < 0) return;
  const { width, height } = card.getBoundingClientRect();
  const tracks = getComputedStyle(grid).gridTemplateColumns.split(/\s+/).length;
  const gap = Number.parseFloat(getComputedStyle(grid).columnGap) || 0;
  resizeDrag = {
    grip, card, grid, visuals, index, pointer: event.pointerId,
    startX: event.clientX, startY: event.clientY, width, height,
    columnStep: tracks === 12 ? (grid.clientWidth + gap) / tracks : 0,
    gap, changes: null
  };
  grip.setPointerCapture(event.pointerId);
});

app.addEventListener("pointermove", (event) => {
  const drag = resizeDrag;
  if (!drag || drag.pointer !== event.pointerId) return;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.changes && Math.max(drag.columnStep ? Math.abs(dx) : 0, Math.abs(dy)) < 6) return;
  const changes = {};
  if (drag.columnStep && Math.abs(dx) >= 6) {
    changes.layoutSpan = nearestVisualWidth((drag.width + dx + drag.gap) / drag.columnStep);
  }
  if (Math.abs(dy) >= 6) changes.layoutHeight = visualHeight(drag.height + dy);
  drag.changes = changes;
  const preview = drag.visuals.map((visual, index) => index === drag.index ? { ...visual, ...changes } : visual);
  const placements = placeVisuals(preview);
  Array.from(drag.grid.children).forEach((card, index) => {
    const cell = placements[index];
    card.style.setProperty("--visual-col", cell.column);
    card.style.setProperty("--visual-span", cell.span);
    card.style.setProperty("--visual-row", cell.row);
  });
  const height = visualHeight(preview[drag.index].layoutHeight);
  drag.card.classList.add("is-resizing");
  drag.card.classList.toggle("visual-custom-height", height !== null);
  if (height == null) drag.card.style.removeProperty("--visual-height");
  else drag.card.style.setProperty("--visual-height", `${height}px`);
  drag.card.classList.toggle("visual-stretch", Boolean(preview[drag.index].layoutStretch) && changes.layoutHeight == null);
});

function finishResize(commit) {
  const drag = resizeDrag;
  resizeDrag = null;
  if (drag.grip.hasPointerCapture(drag.pointer)) drag.grip.releasePointerCapture(drag.pointer);
  if (!drag.changes) return;
  const visual = drag.visuals[drag.index];
  if (commit && drag.visuals === activeSheet(state).visuals && Object.keys(drag.changes).length) {
    Object.assign(visual, drag.changes);
    if (drag.changes.layoutHeight != null) delete visual.layoutStretch;
    state.selectedVisualId = visual.id;
    persist();
  }
  render(`[data-select-visual="${CSS.escape(visual.id)}"] [data-visual-grip]`);
}

for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  app.addEventListener(type, (event) => {
    if (resizeDrag?.pointer === event.pointerId) finishResize(type === "pointerup");
  });
}

app.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !resizeDrag) return;
  event.preventDefault();
  finishResize(false);
});

app.addEventListener("click", async (event) => {
  const button = event.target.closest("button, [data-select-visual], [data-drill-value]"); if (!button) return;
  if (state.hosted?.readOnly && !button.matches("[data-sheet], [data-drill-value], [data-drill-back], [data-drill-reset], #clear-drill")) return;
  if (button.matches("[data-visual-grip]")) {
    state.selectedVisualId = button.closest("[data-select-visual]").dataset.selectVisual;
    render('.visual-size-wells select[name="layoutSpan"]');
    return;
  }
  if (button.dataset.visualResize) {
    const card = button.closest("[data-select-visual]");
    const current = activeSheet(state).visuals.find((item) => item.id === card?.dataset.selectVisual);
    if (!current) return;
    const direction = button.dataset.visualResize === "larger" ? 1 : -1;
    current.layoutHeight = stepVisualHeight(current, direction);
    state.selectedVisualId = current.id;
    persist();
    const selector = `[data-select-visual="${CSS.escape(current.id)}"]`;
    const focusButton = current.layoutHeight === MIN_VISUAL_HEIGHT ? "larger"
      : current.layoutHeight === MAX_VISUAL_HEIGHT ? "smaller" : button.dataset.visualResize;
    render(`${selector} [data-visual-resize="${focusButton}"]`);
    return;
  }
  if (button.id === "reset-visual-layout") {
    const current = selectedVisual(state);
    delete current.layoutHeight;
    delete current.layoutSpan;
    delete current.layoutAlign;
    delete current.layoutStretch;
    persist();
    render('.visual-size-wells select[name="layoutSpan"]');
    return;
  }
  if (button.matches("[data-add-sankey-stage], [data-remove-sankey-stage], [data-apply-sankey-stages]")) {
    editSankeyStages(button);
    return;
  }
  if (button.matches("[data-all-table-measures]")) {
    const wells = button.closest("[data-table-wells]");
    for (const checkbox of wells.querySelectorAll('input[name="measureFields"][data-numeric]')) checkbox.checked = true;
    if (wells.dataset.tableWells === "properties") {
      saveTableWell(wells, "measureFields");
      render('.properties-panel [data-all-table-measures]');
    }
    return;
  }
  if (button.id === "hosting-menu") { await hosting.open(); return; }
  if (button.dataset.mode) { state.mode = button.dataset.mode; persist(); render(); return; }
  if (button.dataset.sheet) { state.activeSheetId = button.dataset.sheet; state.selectedVisualId = activeSheet(state).visuals[0]?.id; state.drillFilter = null; persist(); render(); return; }
  if (button.dataset.rail) { state.activeRail = button.dataset.rail; render(); return; }
  if (button.dataset.selectVisual && !event.target.closest("button")) { state.selectedVisualId = button.dataset.selectVisual; render(); return; }
  if (button.dataset.drillValue) { handleDrill(button); return; }
  if (button.dataset.drillReset) { const visual = activeSheet(state).visuals.find((item) => item.id === button.dataset.drillReset); visual.drillLevel = 0; visual.drillPath = []; persist(); render(); return; }
  if (button.dataset.drillBack) { const visual = activeSheet(state).visuals.find((item) => item.id === button.dataset.drillBack); visual.drillPath = (visual.drillPath || []).slice(0, -1); visual.drillLevel = Math.max(0, (visual.drillLevel || 0) - 1); persist(); render(); return; }
  if (button.id === "clear-drill") { state.drillFilter = null; render(); return; }
  if (button.id === "source-menu" || button.id === "refresh-chatbot") {
    const source = state.datasets[state.datasetId].source;
    const refresh = button.id === "refresh-chatbot";
    if (state.busy || (refresh && source?.type !== "chatbot")) return;
    state.sourceError = "";
    state.modal = {
      type: "source", tab: "chatbot",
      config: refresh ? { ...source.config } : { provider: "chatgpt" },
      refreshId: refresh ? state.datasetId : null
    };
    render("#chatbot-provider");
    return;
  }
  if (button.dataset.sourceTab) {
    if (state.busy) return;
    const form = document.querySelector("#source-form");
    if (state.modal.tab === "chatbot") state.modal.config = readChatbotForm(form);
    state.modal.tab = button.dataset.sourceTab;
    state.sourceError = "";
    render();
    return;
  }
  if (button.id === "choose-csv") { state.csvMode = "import"; document.querySelector("#csv-input").click(); return; }
  if (button.id === "refresh-csv") { state.csvMode = "refresh"; document.querySelector("#csv-input").click(); return; }
  if (button.id === "definition-menu") { state.modal = { type: "definition" }; render(); return; }
  if (button.id === "add-sheet") { const sheet = { id: uid("sheet"), name: `Sheet ${state.sheets.length + 1}`, filters: [], visuals: [] }; state.sheets.push(sheet); state.activeSheetId = sheet.id; state.selectedVisualId = null; persist(); render(); return; }
  if (button.id === "sheet-menu") { state.modal = { type: "sheet" }; render(); return; }
  if (button.id === "add-visual" || button.dataset.newVisual) { openVisual(button.dataset.newVisual || "bar"); return; }
  if (button.dataset.editVisual) { state.modal = { type: "visual", id: button.dataset.editVisual }; render(); return; }
  if (button.dataset.duplicateVisual) { const source = activeSheet(state).visuals.find((item) => item.id === button.dataset.duplicateVisual); const copy = { ...structuredClone(source), id: uid("visual"), title: `${source.title} copy` }; activeSheet(state).visuals.push(copy); state.selectedVisualId = copy.id; persist(); announce("Visual duplicated"); return; }
  if (button.dataset.removeVisual) { const sheet = activeSheet(state); const removed = sheet.visuals.find((item) => item.id === button.dataset.removeVisual); sheet.visuals = sheet.visuals.filter((item) => item.id !== button.dataset.removeVisual); state.selectedVisualId = sheet.visuals[0]?.id; persist(); announce(`${removed.title} removed`); return; }
  if (button.id === "add-filter") { openFilter(); return; }
  if (button.dataset.editFilter) { openFilter(button.dataset.editFilter); return; }
  if (button.dataset.duplicateFilter) { const found = findFilter(button.dataset.duplicateFilter); if (totalFilters() < MAX_FILTERS) { found.list.push({ ...structuredClone(found.filter), id: uid("filter") }); persist(); announce("Filter duplicated"); } return; }
  if (button.dataset.toggleFilter) { const found = findFilter(button.dataset.toggleFilter); found.filter.enabled = found.filter.enabled === false; persist(); render(); return; }
  if (button.dataset.removeFilter) { const found = findFilter(button.dataset.removeFilter); found.list.splice(found.list.indexOf(found.filter), 1); persist(); announce("Filter removed"); return; }
  if (button.id === "clear-filters") { state.filters = []; activeSheet(state).filters = []; persist(); announce("Filters cleared"); return; }
  if (button.id === "select-visible") {
    preserveFilterForm();
    const draft = state.modal.draft;
    const { dataset, rows } = state.view.forDataset(draft.datasetId);
    const values = distinctValues(dataset, rows, draft.field, draft.search || "", 200).values.map(String);
    draft.values = [...new Set([...(draft.values || []).map(String), ...values])];
    render();
    return;
  }
  if (button.id === "clear-selected-values") { state.modal.draft.values = []; render(); return; }
  if (button.id === "clear-value-search") { state.modal.draft.search = ""; render("#value-search"); return; }
  if (button.id === "add-parameter") { state.modal = { type: "parameter", draft: { name: "New parameter", type: "text", value: "" } }; render(); return; }
  if (button.dataset.editParameter) { state.modal = { type: "parameter", id: button.dataset.editParameter }; render(); return; }
  if (button.id === "add-calculation") { state.modal = { type: "calculation", draft: { name: "New calculation", expression: "" } }; render(); return; }
  if (button.dataset.editCalculation) { state.modal = { type: "calculation", id: button.dataset.editCalculation }; render(); return; }
  if (button.id === "save-definition") { persist(); announce("Analysis saved locally"); return; }
  if (button.id === "export-definition") { download("lensroom-analysis.json", exportDefinition(state), "application/json"); announce("Definition exported"); return; }
  if (button.id === "import-definition") { document.querySelector("#definition-input").click(); return; }
  if (button.id === "reset-analysis") { state.modal = { type: "confirm", title: "Reset analysis", message: "This removes saved sheets, filters, parameters and calculated fields. Imported source rows are not affected.", actionLabel: "Reset analysis", confirmAction: "reset" }; render(); return; }
  if (button.id === "confirm-action") { performConfirmedAction(); return; }
  if (button.matches("[data-close-modal]") || button.classList.contains("dialog-backdrop")) { closeModal(); return; }
});

app.addEventListener("change", (event) => {
  const target = event.target;
  if (state.hosted?.readOnly) return;
  if (target.id === "dataset-select") {
    selectDefaultDataset(state, target.value);
    persist();
    render("#dataset-select");
    return;
  }
  if (target.name === "visualDataset") {
    const current = selectedVisual(state);
    const oldId = current.datasetId ?? state.datasetId;
    const next = state.view.forDataset(target.value);
    if (!next || oldId === target.value) return;
    const previous = state.view.forDataset(oldId)?.dataset ?? state.datasetCatalog?.[oldId];
    rebindVisual(current, previous, next.dataset, target.value);
    persist();
    render('[name="visualDataset"]');
    return;
  }
  if (target.id === "csv-input") { importCsvFile(target.files[0]); target.value = ""; return; }
  if (target.id === "definition-input") { importDefinitionFile(target.files[0]); target.value = ""; return; }
  if (target.closest(".visual-size-wells")) {
    changeVisualLayout(target);
    return;
  }
  const tableWells = target.closest('[data-table-wells="properties"]');
  if (tableWells && target.matches('input[type="checkbox"]')) {
    const scroll = target.closest(".table-well-options").scrollTop;
    saveTableWell(tableWells, target.name);
    render();
    const restored = document.getElementById(target.id);
    restored?.focus({ preventScroll: true });
    if (restored) restored.closest(".table-well-options").scrollTop = scroll;
    return;
  }
  if (target.dataset.visualProp) { const visual = selectedVisual(state); const prop = target.dataset.visualProp; visual[prop] = target.multiple ? [...target.selectedOptions].map((option) => option.value).slice(0, 5) : target.type === "checkbox" ? target.checked : prop === "topN" ? Number(target.value) : target.value; if (prop === "drillFields") { visual.drillLevel = 0; visual.drillPath = []; } persist(); render(); return; }
  if (target.closest("#filter-form")) {
    preserveFilterForm();
    if (target.name === "field") { const field = state.view.forDataset(state.modal.draft.datasetId).dataset.fields.find((item) => item.key === target.value); state.modal.draft.field = field.key; state.modal.draft.operator = defaultOperator(field.type); state.modal.draft.values = []; }
    if (target.name === "operator") { state.modal.draft.operator = target.value; state.modal.draft.values = []; state.modal.draft.value = ""; }
    render();
  }
});

function changeVisualLayout(target) {
  const current = selectedVisual(state);
  const name = target.name;
  if (name === "layoutPosition") {
    const sheet = activeSheet(state);
    if (moveVisual(sheet.visuals, current.id, Number(target.value))) sheet.layoutMode = "manual";
  }
  else if (name === "layoutSpan" && VISUAL_WIDTHS.some(([key]) => key === target.value)) current.layoutSpan = target.value;
  else if (name === "layoutAlign" && VISUAL_ALIGNMENTS.some(([key]) => key === target.value)) {
    if (target.value === "auto") delete current.layoutAlign;
    else current.layoutAlign = target.value;
  } else if (name === "layoutStretch") {
    if (target.checked) current.layoutStretch = true;
    else delete current.layoutStretch;
  } else if (name === "layoutHeight") {
    const height = visualHeight(target.value);
    if (height == null) delete current.layoutHeight;
    else current.layoutHeight = height;
  }
  persist();
  render(`.visual-size-wells [name="${CSS.escape(name)}"]`);
}

app.addEventListener("input", (event) => {
  if (event.target.id !== "value-search") return;
  window.clearTimeout(searchTimer); const value = event.target.value;
  searchTimer = window.setTimeout(() => { preserveFilterForm(); state.modal.draft.search = value; render("#value-search"); const input = document.querySelector("#value-search"); input?.setSelectionRange(value.length, value.length); }, 150);
});

app.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (event.target.id === "visual-form") saveVisualForm(event.target);
  else if (event.target.id === "filter-form") saveFilterForm(event.target);
  else if (event.target.id === "parameter-form") saveParameterForm(event.target);
  else if (event.target.id === "calculation-form") saveCalculationForm(event.target);
  else if (event.target.id === "sheet-form") saveSheetForm(event.target, event.submitter?.value);
  else if (event.target.id === "source-form" && state.modal?.tab === "chatbot") await submitChatbot(event.target);
});

document.addEventListener("keydown", (event) => {
  const dialog = document.querySelector(".dialog"); if (!dialog) return;
  if (event.key === "Escape") { event.preventDefault(); closeModal(); return; }
  if (event.key !== "Tab") return;
  const items = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')]
    .filter((item) => item.getClientRects().length);
  if (!items.length) return;
  if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1).focus(); }
  else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
});

document.addEventListener("keydown", (event) => {
  if (!document.querySelector(".dialog") && (event.key === "Enter" || event.key === " ") && event.target.dataset?.drillValue) { event.preventDefault(); handleDrill(event.target); }
});

function handleDrill(target) {
  const id = target.closest("[data-select-visual]")?.dataset.selectVisual; const visual = activeSheet(state).visuals.find((item) => item.id === id); const hierarchy = visual?.drillFields || [];
  if (visual && hierarchy.length && (visual.drillLevel || 0) < hierarchy.length - 1) { visual.drillPath = [...(visual.drillPath || []), { field: target.dataset.drillField, value: target.dataset.drillValue }]; visual.drillLevel = (visual.drillLevel || 0) + 1; persist(); render(); return; }
  state.drillFilter = { id: "drill", datasetId: visual?.datasetId ?? state.datasetId,
    field: target.dataset.drillField, operator: "equals", value: target.dataset.drillValue, scope: "sheet" }; render();
}

function openVisual(type) { const dataset = state.view.dataset; const dimension = dataset.fields.find((field) => field.role === "dimension")?.key || dataset.fields[0].key; const measure = dataset.fields.find((field) => field.type === "number" && !/^(latitude|longitude|lat|lon|lng)$/i.test(field.key))?.key || dataset.fields.find((field) => field.type === "number")?.key || dataset.fields[0].key; const draft = visual(uid("visual"), type, `New ${type}`, dimension, measure, "sum"); if (type === "map") { draft.latitudeField = dataset.fields.find((field) => /^(latitude|lat)$/i.test(field.key) && field.type === "number")?.key || ""; draft.longitudeField = dataset.fields.find((field) => /^(longitude|lon|lng)$/i.test(field.key) && field.type === "number")?.key || ""; } state.modal = { type: "visual", draft: { ...draft, datasetId: state.datasetId } }; render(); }
function openFilter(id = "") {
  if (!id && totalFilters() >= MAX_FILTERS) return;
  const found = id ? findFilter(id) : null;
  const datasetId = found?.filter ? found.filter.datasetId ?? state.datasetId : selectedVisual(state)?.datasetId ?? state.datasetId;
  const field = state.view.forDataset(datasetId)?.dataset.fields[0];
  if (!found?.filter && !field) return announce("Reconnect the visual’s dataset before adding a filter");
  const draft = found?.filter ? structuredClone(found.filter) : {
    id: uid("filter"), field: field.key, operator: defaultOperator(field.type),
    value: "", values: [], scope: "dataset", enabled: true, search: ""
  };
  state.modal = { type: "filter", id, draft: { ...draft, datasetId } };
  render();
}
function totalFilters() { return state.filters.length + activeSheet(state).filters.length; }
function findFilter(id) { for (const list of [state.filters, activeSheet(state).filters]) { const filter = list.find((item) => item.id === id); if (filter) return { filter, list }; } return {}; }
function preserveFilterForm() { const form = document.querySelector("#filter-form"); if (!form || state.modal?.type !== "filter") return; const data = new FormData(form), draft = state.modal.draft; for (const key of ["field", "scope", "operator", "value", "min", "max", "relative", "amount"]) if (data.has(key)) draft[key] = data.get(key); if (data.has("values")) draft.values = data.getAll("values"); if (data.has("min") || data.has("max")) draft.values = [data.get("min"), data.get("max")]; }
function defaultOperator(type) { return type === "number" ? "gte" : type === "date" || type === "datetime" ? "on" : type === "boolean" ? "true" : "in"; }

function saveTableWell(wells, name) {
  const current = selectedVisual(state);
  current[name] = [...wells.querySelectorAll(`input[name="${name}"]:checked`)].map((element) => element.value);
  persist();
}

function editSankeyStages(button) {
  const wells = button.closest("[data-sankey-stages]");
  const rows = [...wells.querySelectorAll("[data-sankey-stage]")];
  const slots = rows.map((row) => row.querySelector("select"));
  const count = rows.filter((row) => !row.hidden).length;
  if (button.matches("[data-apply-sankey-stages]")) {
    const stages = slots.slice(0, count).map((slot) => slot.value).filter(Boolean);
    const source = state.view.forDataset(selectedVisual(state).datasetId);
    const error = source ? validateSankeyStages(stages, source.dataset) : "Reconnect the visual’s dataset first.";
    if (error) {
      wells.querySelector("[data-sankey-stage-error]").textContent = error;
      return;
    }
    selectedVisual(state).sankeyFields = stages;
    persist();
    render(".properties-panel [data-apply-sankey-stages]");
    return;
  }

  let visible = count;
  let focusIndex = count;
  if (button.matches("[data-add-sankey-stage]")) {
    if (count === rows.length) return;
    visible++;
  } else {
    if (count <= 2) return;
    const index = rows.indexOf(button.closest("[data-sankey-stage]"));
    for (let i = index; i < count - 1; i++) slots[i].value = slots[i + 1].value;
    slots[count - 1].value = "";
    visible--;
    focusIndex = Math.min(index, visible - 1);
  }
  rows.forEach((row, index) => {
    row.hidden = index >= visible;
    slots[index].disabled = row.hidden;
    row.querySelector("[data-remove-sankey-stage]").hidden = visible <= 2;
  });
  wells.querySelector("[data-add-sankey-stage]").disabled = visible === rows.length;
  slots[focusIndex].focus();
}

function saveVisualForm(form) {
  const data = new FormData(form);
  const wasEdit = Boolean(state.modal.id);
  const current = wasEdit ? activeSheet(state).visuals.find((item) => item.id === state.modal.id) : state.modal.draft;
  const type = data.get("type");
  const next = {
    ...current,
    title: String(data.get("title")).trim(), subtitle: String(data.get("subtitle") || "").trim(),
    type, aggregation: data.get("aggregation"),
    ...(isTable(type) ? { groupFields: data.getAll("groupFields"), measureFields: data.getAll("measureFields") } : type === "sankey" ? {
      measure: data.get("measure"),
      sankeyFields: data.getAll("sankeyFields").filter(Boolean)
    } : {
      dimension: data.get("dimension"), measure: data.get("measure"),
      latitudeField: data.get("latitudeField") || current.latitudeField,
      longitudeField: data.get("longitudeField") || current.longitudeField
    })
  };
  const source = state.view.forDataset(next.datasetId);
  const error = !next.title ? "Enter a title." : source ? validateVisual(next, source.dataset) : "Reconnect the visual’s dataset first.";
  if (error) return formError("visual-error", error);
  if (wasEdit) Object.assign(current, next);
  else activeSheet(state).visuals.push(next);
  state.selectedVisualId = next.id;
  persist();
  closeModal();
  announce(wasEdit ? "Visual saved" : "Visual added");
}
function saveFilterForm(form) {
  preserveFilterForm();
  const draft = state.modal.draft;
  const field = state.view.forDataset(draft.datasetId)?.dataset.fields.find((item) => item.key === draft.field);
  if (["between", "outside"].includes(draft.operator)) draft.values = [new FormData(form).get("min"), new FormData(form).get("max")];
  if (draft.operator === "relative") draft.amount = Number(new FormData(form).get("amount") || 1);
  const error = validateFilter(draft, field);
  if (error) return formError("filter-error", error);
  const sheet = activeSheet(state);
  const old = state.modal.id ? findFilter(state.modal.id) : null;
  if (draft.scope === "visual") {
    const visualId = old?.filter?.visualId ?? state.selectedVisualId;
    const visual = sheet.visuals.find((item) => item.id === visualId);
    if (!visual || (visual.datasetId ?? state.datasetId) !== draft.datasetId) return formError("filter-error", "Select a visual that uses this dataset.");
    draft.visualId = visualId;
  } else delete draft.visualId;
  if (old?.filter) old.list.splice(old.list.indexOf(old.filter), 1);
  const list = draft.scope === "dataset" ? state.filters : sheet.filters;
  list.push({ ...draft, sheetId: sheet.id, search: undefined });
  persist();
  closeModal();
  announce("Filter applied");
}
function saveParameterForm(form) { const data = new FormData(form), name = String(data.get("name")).trim(), type = data.get("type"); if (!name) return formError("parameter-error", "Enter a parameter name."); const valueText = String(data.get("value") || ""); const value = type === "multi" ? valueText.split(",").map((item) => item.trim()).filter(Boolean) : type === "number" ? Number(valueText) : valueText; const current = state.modal.id ? state.parameters.find((item) => item.id === state.modal.id) : { id: uid("parameter") }; Object.assign(current, { name, type, value }); if (!state.modal.id) state.parameters.push(current); persist(); closeModal(); announce("Parameter saved"); }
function saveCalculationForm(form) { const data = new FormData(form), name = String(data.get("name")).trim(), expression = String(data.get("expression")).trim(); if (!name || !expression) return formError("calculation-error", "Enter a name and expression."); try { compileExpression(expression, [...(state.view.forDataset(state.calculations.find((item) => item.id === state.modal.id)?.datasetId)?.dataset.fields ?? []), ...state.parameters.map((item) => ({ key: item.name, label: item.name }))]); } catch (error) { return formError("calculation-error", error.message); } const current = state.modal.id ? state.calculations.find((item) => item.id === state.modal.id) : { id: uid("calc"), enabled: true, datasetId: state.datasetId }; Object.assign(current, { name, expression }); if (!state.modal.id) state.calculations.push(current); persist(); closeModal(); announce("Calculated field saved"); }
function saveSheetForm(form, action) { const sheet = activeSheet(state), data = new FormData(form); if (action === "rename") { const name = String(data.get("name")).trim(); if (name) sheet.name = name; persist(); closeModal(); render(); } else if (action === "duplicate") { const copy = structuredClone(sheet); copy.id = uid("sheet"); copy.name = `${sheet.name} copy`; copy.visuals.forEach((item) => { item.id = uid("visual"); }); state.sheets.push(copy); state.activeSheetId = copy.id; persist(); closeModal(); render(); } else if (action === "left" || action === "right") { const index = state.sheets.indexOf(sheet), next = action === "left" ? index - 1 : index + 1; if (next >= 0 && next < state.sheets.length) [state.sheets[index], state.sheets[next]] = [state.sheets[next], state.sheets[index]]; persist(); closeModal(); render(); } else if (action === "remove") { if (state.sheets.length === 1) return formError("", "At least one sheet is required."); state.modal = { type: "confirm", title: "Remove sheet", message: `Remove ${sheet.name} and all of its visuals and filters?`, actionLabel: "Remove sheet", confirmAction: "remove-sheet", sheetId: sheet.id }; render(); } }

function readChatbotForm(form) {
  const values = new FormData(form);
  return {
    ...Object.fromEntries(["provider", "name", "prompt", "sourceText"].map((key) => [key, String(values.get(key) || "").trim()])),
    replace: values.has("replace")
  };
}

async function submitChatbot(form) {
  if (state.busy) return;
  const modal = state.modal;
  const config = readChatbotForm(form);
  const missing = [["name", "Enter a dataset name."], ["prompt", "Describe the dataset to load."]];
  if (config.provider === "chatgpt") missing.push(["sourceText", "Paste the source data to send to ChatGPT."]);
  const invalid = missing.find(([key]) => !config[key]);
  if (invalid) {
    formError("source-error", invalid[1]);
    const field = form.elements[invalid[0]];
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", "source-error");
    field.focus();
    return;
  }

  modal.config = config;
  state.sourceError = "";
  state.busy = true;
  const controller = new AbortController();
  requestController = controller;
  render("#cancel-chatbot");
  try {
    const route = state.hosted?.dashboardId ? `/api/hosting/dashboards/${state.hosted.dashboardId}/chatbot` : "/api/chatbot/query";
    const { rows } = await postJson(route, config, controller.signal);
    if (state.modal !== modal || controller.signal.aborted) return;
    const dataset = datasetFromRecords(rows, config.name, { type: "chatbot", config });
    const refreshId = modal.refreshId || (config.replace ? state.datasetId : null);
    if (refreshId) {
      const current = state.datasets[refreshId];
      const comparison = alignSnapshot(current, dataset);
      if (!comparison.compatible) {
        state.modal = { type: "schema", ...comparison };
        render();
        return;
      }
      state.datasets[refreshId] = { ...comparison.dataset, name: current.name };
      rememberDataset(state, refreshId, state.datasets[refreshId]);
    } else {
      const attachment = attachDataset(state, dataset, uid("chatbot"));
      if (!attachment.compatible) {
        state.modal = { type: "schema", ...attachment };
        render();
        return;
      }
    }
    persist();
    closeModal();
    announce(`${refreshId ? "Refreshed" : "Loaded"} ${rows.length.toLocaleString("en-IN")} rows`);
  } catch (error) {
    if (state.modal === modal && !controller.signal.aborted) {
      state.sourceError = error.message;
    }
  } finally {
    if (requestController === controller) {
      requestController = null;
      state.busy = false;
      render(state.sourceError ? "#source-error" : "");
    }
  }
}

async function importCsvFile(file) {
  if (!file) return;
  if (!file.name.toLocaleLowerCase().endsWith(".csv") && file.type !== "text/csv") return announce("Choose a CSV file");
  if (!file.size) return announce("The CSV is empty");
  if (file.size > 20 * 1024 * 1024) return announce("CSV must be 20 MB or smaller");
  try {
    const next = parseCsv(await file.text(), file.name);
    const refresh = state.csvMode === "refresh";
    let result;
    if (refresh) {
      const id = state.datasetId;
      const current = state.datasets[id];
      result = alignSnapshot(current, next);
      if (result.compatible) {
        state.datasets[id] = { ...result.dataset, name: current.name };
        rememberDataset(state, id, state.datasets[id]);
      }
    } else {
      result = attachDataset(state, next, uid("csv"));
    }
    if (!result.compatible) {
      state.modal = { type: "schema", ...result };
      render();
      return;
    }
    persist();
    closeModal();
    announce(`${refresh ? "CSV refreshed" : "Imported"} · ${next.rows.length.toLocaleString("en-IN")} rows`);
  } catch (error) {
    announce(error.message);
  }
}
async function importDefinitionFile(file) {
  if (!file) return;
  try {
    const definition = importDefinition(await file.text());
    const catalog = { ...state.datasetCatalog, ...definition.datasetCatalog };
    for (const [id, saved] of Object.entries(definition.datasetCatalog ?? {})) {
      const source = Object.values(state.datasets).find((dataset) => dataset.name === saved.name && dataset.source?.type === saved.kind);
      if (!source) continue;
      const aligned = alignSnapshot(saved, source);
      if (aligned.compatible) state.datasets[id] = aligned.dataset;
    }
    Object.assign(state, definition, { datasetCatalog: catalog });
    if (Object.hasOwn(state.datasets, definition.defaultDatasetId)) state.datasetId = definition.defaultDatasetId;
    state.modal = null;
    persist();
    announce("Definition imported");
  } catch (error) {
    announce(error.message);
  }
}
function performConfirmedAction() { const modal = state.modal; if (modal.confirmAction === "reset") { const fresh = defaultDefinition(); Object.assign(state, fresh); if (!state.hosted) clearDefinition(); state.modal = null; render(); announce("Analysis reset"); } else if (modal.confirmAction === "remove-sheet") { state.sheets = state.sheets.filter((item) => item.id !== modal.sheetId); state.activeSheetId = state.sheets[0].id; state.selectedVisualId = state.sheets[0].visuals[0]?.id; state.modal = null; persist(); render(); announce("Sheet removed"); } }
function closeModal() { if (state.modal?.type === "source" && requestController) { requestController.abort(); requestController = null; state.busy = false; } state.modal = null; state.sourceError = ""; render("#workspace"); }
function formError(id, message) { const target = id ? document.querySelector(`#${id}`) : null; if (target) { target.textContent = message; target.closest("form")?.querySelector("input,select,textarea")?.focus(); } else announce(message); }
async function postJson(url, body, signal) { const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal }); const payload = await response.json().catch(() => ({})); if (!response.ok) throw new Error(payload.error || "Request failed."); return payload; }
function download(name, text, type) { const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([text], { type })); link.download = name; link.click(); URL.revokeObjectURL(link.href); }

function loadHosted({ definition, snapshot }, hosted) {
  requestController?.abort();
  requestController = null;
  const datasets = structuredClone(snapshot.datasets ?? { hosted: snapshot });
  const datasetId = snapshot.datasets ? snapshot.defaultDatasetId : "hosted";
  Object.assign(state, structuredClone(definition), {
    hosted, datasets, datasetId, datasetCatalog: {},
    mode: hosted.readOnly ? "dashboard" : "analysis", activeRail: "fields",
    modal: null, busy: false, drillFilter: null, sourceError: "", toast: "",
    selectedVisualId: definition.sheets[0]?.visuals[0]?.id
  });
  for (const [id, dataset] of Object.entries(datasets)) rememberDataset(state, id, dataset);
  render();
}

function resetLocal() {
  requestController?.abort();
  requestController = null;
  Object.assign(state, createStore(), { hosted: null });
  render();
}

const hosting = connectHosting(app, {
  capture() {
    const { version, sheets, filters, parameters, calculations } = state;
    const definition = structuredClone({ version, sheets, filters, parameters, calculations });
    for (const sheet of definition.sheets) for (const visual of sheet.visuals) {
      delete visual.drillLevel;
      delete visual.drillPath;
    }
    const ids = [...new Set(sheets.flatMap((sheet) => sheet.visuals.map((visual) => visual.datasetId ?? state.datasetId)))].sort();
    if (!ids.length) ids.push(state.datasetId);
    const defaultDatasetId = ids.includes(state.datasetId) ? state.datasetId : ids[0];
    const datasets = Object.fromEntries(ids.map((id) => {
      const data = Object.hasOwn(state.datasets, id) ? state.datasets[id] : null;
      return [id, data ? { name: data.name, rows: data.rows, fields: data.fields } : null];
    }));
    return { definition, snapshot: { defaultDatasetId, datasets } };
  },
  load: loadHosted, render, resetLocal,
  unbind() { if (state.hosted) resetLocal(); }
});
hosting.start();
