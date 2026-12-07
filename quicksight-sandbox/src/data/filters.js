export const MAX_FILTERS = 25;

export function applyFilters(dataset, rows, filters = [], context = {}) {
  const fields = new Map(dataset.fields.map((field) => [field.key, field]));
  return rows.filter((row) => filters.filter((filter) => filter.enabled !== false && inScope(filter, context)).every((filter) => match(row[fields.get(filter.field)?.index], filter, fields.get(filter.field), context.now)));
}

export function match(value, filter, field, now = new Date()) {
  const op = filter.operator;
  const blank = value === null || value === undefined || value === "";
  if (op === "blank") return blank;
  if (op === "not_blank") return !blank;
  if (blank) return false;
  if (field?.type === "number") return numericMatch(Number(value), filter);
  if (field?.type === "date" || field?.type === "datetime") return dateMatch(value, filter, now);
  if (field?.type === "boolean") return op === "true" ? value === true : op === "false" ? value === false : false;
  const left = String(value).toLocaleLowerCase(); const right = String(filter.value ?? "").toLocaleLowerCase(); const values = (filter.values || []).map((item) => String(item).toLocaleLowerCase());
  if (op === "in") return values.includes(left);
  if (op === "not_in") return !values.includes(left);
  if (op === "equals") return left === right;
  if (op === "not_equals") return left !== right;
  if (op === "contains") return left.includes(right);
  if (op === "not_contains") return !left.includes(right);
  if (op === "starts_with") return left.startsWith(right);
  if (op === "ends_with") return left.endsWith(right);
  return true;
}

export function distinctValues(dataset, rows, fieldKey, search = "", limit = 500) {
  const field = dataset.fields.find((item) => item.key === fieldKey); if (!field) return { values: [], total: 0, truncated: false };
  const term = search.toLocaleLowerCase(); const all = [...new Set(rows.map((row) => row[field.index]).filter((value) => value !== null && value !== ""))].filter((value) => String(value).toLocaleLowerCase().includes(term));
  return { values: all.slice(0, limit), total: all.length, truncated: all.length > limit };
}

export function validateFilter(filter, field) {
  if (!field) return "Choose a valid column.";
  if (["in", "not_in"].includes(filter.operator) && !(filter.values || []).length) return "Select at least one value.";
  if (["between", "outside"].includes(filter.operator)) { if ((filter.values || []).some((value) => value === "" || value === undefined)) return "Enter both range values."; if (Number(filter.values[0]) > Number(filter.values[1])) return "Minimum must not exceed maximum."; }
  if (!["blank", "not_blank", "true", "false", "relative"].includes(filter.operator) && !["in", "not_in", "between", "outside"].includes(filter.operator) && String(filter.value ?? "").trim() === "") return "Enter a filter value.";
  return "";
}

function inScope(filter, context) { return filter.scope === "dataset" || !filter.scope || (filter.scope === "sheet" && (!filter.sheetId || filter.sheetId === context.sheetId)) || (filter.scope === "visual" && filter.visualId === context.visualId); }
function numericMatch(value, filter) { const target = Number(filter.value); if (filter.operator === "equals") return value === target; if (filter.operator === "not_equals") return value !== target; if (filter.operator === "gt") return value > target; if (filter.operator === "gte") return value >= target; if (filter.operator === "lt") return value < target; if (filter.operator === "lte") return value <= target; if (filter.operator === "between") return value >= Number(filter.values[0]) && value <= Number(filter.values[1]); if (filter.operator === "outside") return value < Number(filter.values[0]) || value > Number(filter.values[1]); return true; }
function dateMatch(value, filter, now) { const time = new Date(value).getTime(); if (!Number.isFinite(time)) return false; if (filter.operator === "before") return time < new Date(filter.value).getTime(); if (filter.operator === "after") return time > new Date(filter.value).getTime(); if (filter.operator === "on") return dayKey(value) === dayKey(filter.value); if (filter.operator === "between") return time >= new Date(filter.values[0]).getTime() && time <= endOfDay(filter.values[1]); if (filter.operator === "relative") { const [start, end] = relativeRange(filter.relative, Number(filter.amount || 1), now); return time >= start && time <= end; } return true; }
function dayKey(value) { return new Date(value).toISOString().slice(0, 10); }
function endOfDay(value) { const date = new Date(value); date.setHours(23, 59, 59, 999); return date.getTime(); }
function relativeRange(period, amount, now) {
  const end = new Date(now); const start = new Date(now);
  if (period === "today") start.setHours(0, 0, 0, 0);
  else if (period === "yesterday") { start.setDate(start.getDate() - 1); start.setHours(0, 0, 0, 0); end.setDate(end.getDate() - 1); end.setHours(23, 59, 59, 999); }
  else if (period === "last_days") { start.setDate(start.getDate() - Math.max(1, amount) + 1); start.setHours(0, 0, 0, 0); }
  else if (period === "this_week") { const day = start.getDay() || 7; start.setDate(start.getDate() - day + 1); start.setHours(0, 0, 0, 0); }
  else if (period === "previous_week") { const day = start.getDay() || 7; start.setDate(start.getDate() - day - 6); start.setHours(0, 0, 0, 0); end.setTime(start.getTime()); end.setDate(end.getDate() + 6); end.setHours(23, 59, 59, 999); }
  else if (period === "this_month") { start.setDate(1); start.setHours(0, 0, 0, 0); }
  else if (period === "previous_month") { start.setMonth(start.getMonth() - 1, 1); start.setHours(0, 0, 0, 0); end.setDate(0); end.setHours(23, 59, 59, 999); }
  else if (period === "this_quarter") { start.setMonth(Math.floor(start.getMonth() / 3) * 3, 1); start.setHours(0, 0, 0, 0); }
  else if (period === "previous_quarter") { const month = Math.floor(start.getMonth() / 3) * 3; start.setMonth(month - 3, 1); start.setHours(0, 0, 0, 0); end.setMonth(month, 0); end.setHours(23, 59, 59, 999); }
  else if (period === "this_year") { start.setMonth(0, 1); start.setHours(0, 0, 0, 0); }
  else if (period === "previous_year") { start.setFullYear(start.getFullYear() - 1, 0, 1); start.setHours(0, 0, 0, 0); end.setFullYear(end.getFullYear() - 1, 11, 31); end.setHours(23, 59, 59, 999); }
  return [start.getTime(), end.getTime()];
}
