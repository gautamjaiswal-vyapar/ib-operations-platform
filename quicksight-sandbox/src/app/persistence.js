export const STORAGE_KEY = "lensroom.analysis.v2";
export const SCHEMA_VERSION = 2;

export function saveDefinition(state) {
  const definition = { version: SCHEMA_VERSION, mode: state.mode, activeSheetId: state.activeSheetId, sheets: state.sheets, filters: state.filters, parameters: state.parameters, calculations: state.calculations };
  definition.defaultDatasetId = state.datasetId;
  definition.datasetCatalog = state.datasetCatalog;
  if (!state.hosted) localStorage.setItem(STORAGE_KEY, JSON.stringify(definition));
  return definition;
}

export function loadDefinition() {
  try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY)); return migrateDefinition(value); } catch { return null; }
}

export function migrateDefinition(value) {
  if (!value || typeof value !== "object") return null;
  if (value.version === SCHEMA_VERSION) return value;
  if (!value.version || value.version === 1) return { version: SCHEMA_VERSION, mode: value.mode || "analysis", activeSheetId: value.activeSheetId || value.sheets?.[0]?.id, sheets: value.sheets || [], filters: value.filters || [], parameters: value.parameters || [], calculations: value.calculations || [] };
  throw new Error(`Unsupported analysis version: ${value.version}.`);
}

export function exportDefinition(state) { return JSON.stringify(saveDefinition(state), null, 2); }
export function importDefinition(text) { const parsed = migrateDefinition(JSON.parse(text)); if (!parsed?.sheets?.length) throw new Error("The definition needs at least one sheet."); return parsed; }
export function clearDefinition() { localStorage.removeItem(STORAGE_KEY); }
