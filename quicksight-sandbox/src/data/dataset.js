export const MAX_ROWS = 100000;
export const MAX_COLUMNS = 100;

export function parseCsv(text, name = "Imported dataset") {
  const matrix = parseMatrix(text);
  if (matrix.length < 2) throw new Error("The CSV needs a header and at least one data row.");
  if (matrix[0].length > MAX_COLUMNS) throw new Error(`The CSV has more than ${MAX_COLUMNS} columns.`);
  const labels = uniqueHeaders(matrix[0]);
  const rawRows = matrix.slice(1, MAX_ROWS + 1).map((row) => labels.map((_, index) => row[index] ?? ""));
  const fields = labels.map((label, index) => inferField(label, index, rawRows));
  const rows = rawRows.map((row) => row.map((value, index) => coerce(value, fields[index].type)));
  return createDataset({ name: name.replace(/\.csv$/i, ""), rows, fields, source: { type: "csv", fileName: name }, truncated: matrix.length - 1 > MAX_ROWS });
}

export function datasetFromRecords(records, name = "Dataset result", source = { type: "api" }) {
  if (!Array.isArray(records) || records.length === 0) throw new Error("The query returned no rows.");
  const labels = [...new Set(records.flatMap((record) => Object.keys(record)))];
  if (labels.length > MAX_COLUMNS) throw new Error(`The query returned more than ${MAX_COLUMNS} columns.`);
  const rawRows = records.slice(0, MAX_ROWS).map((record) => labels.map((label) => normalizeRecordValue(Object.hasOwn(record, label) ? record[label] : null)));
  const fields = labels.map((label, index) => inferField(label, index, rawRows));
  const rows = rawRows.map((row) => row.map((value, index) => coerce(value, fields[index].type)));
  return createDataset({ name, rows, fields, source, truncated: records.length > MAX_ROWS });
}

export function createDataset({ name, rows, fields, source = { type: "sample" }, truncated = false }) {
  return { name, rows, fields, source, truncated, updated: new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date()), timezone: "Asia/Kolkata" };
}

export function compareSchema(current, next) {
  const nextLabels = new Map(next.fields.map((field) => [field.label.toLocaleLowerCase(), field]));
  const missing = current.fields.filter((field) => !nextLabels.has(field.label.toLocaleLowerCase())).map((field) => field.label);
  const changed = current.fields.flatMap((field) => { const match = nextLabels.get(field.label.toLocaleLowerCase()); return match && match.type !== field.type ? [{ field: field.label, from: field.type, to: match.type }] : []; });
  return { compatible: missing.length === 0 && changed.length === 0, missing, changed };
}

export function alignSnapshot(current, next) {
  const comparison = compareSchema(current, next);
  if (!comparison.compatible) return comparison;
  const previous = new Map(current.fields.map((field) => [field.label.toLowerCase(), field.key]));
  const used = new Set(previous.values());
  const fields = next.fields.map((field) => {
    let key = previous.get(field.label.toLowerCase());
    if (!key) {
      key = field.key;
      while (used.has(key)) key += "_new";
      used.add(key);
    }
    return { ...field, key };
  });
  return { ...comparison, dataset: { ...next, fields } };
}

function parseMatrix(text) {
  const matrix = []; let row = [], cell = "", quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') { cell += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) { if (char === "\r" && text[index + 1] === "\n") index += 1; row.push(cell); cell = ""; if (row.some((value) => value !== "")) matrix.push(row); row = []; }
    else cell += char;
  }
  if (quoted) throw new Error("The CSV contains an unclosed quoted value.");
  if (cell || row.length) { row.push(cell); matrix.push(row); }
  return matrix;
}

function uniqueHeaders(headers) {
  const seen = new Map();
  return headers.map((header, index) => {
    const base = String(header || "").trim() || `Column ${index + 1}`;
    const count = (seen.get(base.toLocaleLowerCase()) || 0) + 1; seen.set(base.toLocaleLowerCase(), count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function inferField(label, index, rows) {
  const samples = rows.slice(0, 1000).map((row) => row[index]).filter((value) => value !== "" && value !== null && value !== undefined);
  let type = "text";
  if (samples.length && samples.every((value) => /^(true|false)$/i.test(String(value)))) type = "boolean";
  else if (samples.length && samples.every((value) => Number.isFinite(Number(String(value).replaceAll(",", ""))))) type = "number";
  else if (samples.length && samples.every((value) => !Number.isNaN(Date.parse(String(value))) && /[-/:T]/.test(String(value)))) type = samples.some((value) => /T|\d:\d/.test(String(value))) ? "datetime" : "date";
  return { key: `field_${index}`, label, type, index, role: type === "number" ? "measure" : "dimension", format: type === "number" ? "number" : type };
}

function coerce(value, type) {
  if (value === null || value === undefined) return null;
  if (value === "") return "";
  if (type === "number") return Number(String(value).replaceAll(",", ""));
  if (type === "boolean") return String(value).toLocaleLowerCase() === "true";
  if (type === "date" || type === "datetime") return new Date(value).toISOString();
  return String(value);
}

function normalizeRecordValue(value) {
  if (value === null || value === undefined) return null;
  if (["number", "string", "boolean"].includes(typeof value)) return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "object" && "value" in value) return value.value;
  return JSON.stringify(value);
}
