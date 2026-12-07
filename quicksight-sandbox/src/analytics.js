const numeric = (value) => typeof value === "number" && Number.isFinite(value);

export function filterRows(dataset, filters = []) {
  if (!filters.length) return dataset.rows;
  const byKey = new Map(dataset.fields.map((field) => [field.key, field]));
  return dataset.rows.filter((row) => filters.every((filter) => {
    const field = byKey.get(filter.field);
    if (!field || filter.value === "") return true;
    const cell = row[field.index];
    const left = String(cell ?? "").toLocaleLowerCase();
    const right = String(filter.value).toLocaleLowerCase();
    const selected = (filter.values || []).map((value) => String(value).toLocaleLowerCase());
    if (filter.operator === "in") return selected.includes(left);
    if (filter.operator === "not_in") return !selected.includes(left);
    if (filter.operator === "equals") return left === right;
    if (filter.operator === "not_equals") return left !== right;
    if (filter.operator === "contains") return left.includes(right);
    if (filter.operator === "gt") return Number(cell) > Number(filter.value);
    if (filter.operator === "gte") return Number(cell) >= Number(filter.value);
    if (filter.operator === "lt") return Number(cell) < Number(filter.value);
    if (filter.operator === "lte") return Number(cell) <= Number(filter.value);
    if (filter.operator === "between") return Number(cell) >= Number(filter.values?.[0]) && Number(cell) <= Number(filter.values?.[1]);
    return true;
  }));
}

export function datasetFromRecords(records, name = "BigQuery result") {
  if (!Array.isArray(records) || records.length === 0) throw new Error("The query returned no rows.");
  const headers = [...new Set(records.flatMap((record) => Object.keys(record)))];
  if (headers.length > 100) throw new Error("The query returned more than 100 columns.");
  const rows = records.slice(0, 100000).map((record) => headers.map((header) => normalizeRecordValue(record[header])));
  const fields = headers.map((label, index) => {
    const samples = rows.slice(0, 500).map((row) => row[index]).filter((value) => value !== null && value !== "");
    const isNumber = samples.length > 0 && samples.every((value) => typeof value === "number" && Number.isFinite(value));
    return { key: `field_${index}`, label, type: isNumber ? "measure" : "dimension", index, format: "number" };
  });
  return { name, description: "BigQuery query result", updated: new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date()), rows, fields, truncated: records.length > 100000 };
}

function normalizeRecordValue(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "string") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "object" && "value" in value) return value.value;
  return JSON.stringify(value);
}

export function aggregate(dataset, rows, dimensionKey, measureKey, aggregation = "sum") {
  const dimension = dataset.fields.find((field) => field.key === dimensionKey);
  const measure = dataset.fields.find((field) => field.key === measureKey);
  if (!dimension || !measure) return [];
  const groups = new Map();
  rows.forEach((row) => {
    const label = String(row[dimension.index] ?? "Unknown");
    const group = groups.get(label) || [];
    group.push(Number(row[measure.index]));
    groups.set(label, group);
  });
  return [...groups].map(([label, values]) => {
    const valid = values.filter(Number.isFinite);
    let value = valid.reduce((sum, item) => sum + item, 0);
    if (aggregation === "avg") value = valid.length ? value / valid.length : 0;
    if (aggregation === "count") value = values.length;
    if (aggregation === "min") value = valid.length ? Math.min(...valid) : 0;
    if (aggregation === "max") value = valid.length ? Math.max(...valid) : 0;
    return { label, value, count: values.length };
  });
}

export function summarize(dataset, rows, measureKey, aggregation = "sum") {
  const measure = dataset.fields.find((field) => field.key === measureKey);
  if (!measure) return 0;
  const values = rows.map((row) => row[measure.index]).filter(numeric);
  if (aggregation === "count") return rows.length;
  if (!values.length) return 0;
  if (aggregation === "avg") return values.reduce((a, b) => a + b, 0) / values.length;
  if (aggregation === "min") return Math.min(...values);
  if (aggregation === "max") return Math.max(...values);
  return values.reduce((a, b) => a + b, 0);
}

export function formatValue(value, format = "number") {
  if (format === "currency") return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
  if (format === "percent") return new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 1 }).format(value);
  return new Intl.NumberFormat("en-IN", { notation: Math.abs(value) >= 1000000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

export function parseCsv(text, name = "Imported dataset") {
  const matrix = [];
  let row = [], cell = "", quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') { cell += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell.trim()); cell = "";
      if (row.some((value) => value !== "")) matrix.push(row);
      row = [];
    } else cell += char;
  }
  if (quoted) throw new Error("The CSV contains an unclosed quoted value.");
  if (cell || row.length) { row.push(cell.trim()); matrix.push(row); }
  if (matrix.length < 2) throw new Error("The CSV needs a header and at least one data row.");
  if (matrix[0].length > 100) throw new Error("The CSV has more than 100 columns.");
  const headers = matrix[0].map((value, index) => value || `Column ${index + 1}`);
  const rawRows = matrix.slice(1, 100001).map((values) => headers.map((_, index) => values[index] ?? ""));
  const fields = headers.map((label, index) => {
    const samples = rawRows.slice(0, 500).map((values) => values[index]).filter((value) => value !== "");
    const isNumber = samples.length > 0 && samples.every((value) => Number.isFinite(Number(String(value).replaceAll(",", ""))));
    return { key: `field_${index}`, label, type: isNumber ? "measure" : "dimension", index, format: "number" };
  });
  const rows = rawRows.map((values) => values.map((value, index) => fields[index].type === "measure" ? Number(String(value).replaceAll(",", "")) : value));
  return { name: name.replace(/\.csv$/i, ""), description: "Imported CSV dataset", updated: new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date()), rows, fields, truncated: matrix.length - 1 > 100000 };
}
