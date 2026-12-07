export const AGGREGATIONS = ["sum", "avg", "count", "distinct", "min", "max"];

export function aggregate(dataset, rows, visual) {
  const dimension = dataset.fields.find((field) => field.key === visual.dimension);
  const measure = dataset.fields.find((field) => field.key === visual.measure);
  if (!dimension || (!measure && visual.aggregation !== "count")) return [];
  const groups = new Map();
  rows.forEach((row) => { const label = String(row[dimension.index] ?? "(blank)"); const values = groups.get(label) || []; values.push(measure ? row[measure.index] : 1); groups.set(label, values); });
  let result = [...groups].map(([label, values]) => ({ label, value: reduce(values, visual.aggregation), count: values.length }));
  if (visual.sort === "asc") result.sort((a, b) => a.value - b.value); else if (visual.sort === "desc") result.sort((a, b) => b.value - a.value);
  if (visual.topN) {
    const ranked = [...result].sort((a, b) => visual.topMode === "bottom" ? a.value - b.value : b.value - a.value).slice(0, visual.topN);
    const picked = new Set(ranked);
    result = result.filter((item) => picked.has(item));
  }
  return result;
}

export function summarize(dataset, rows, visual) { const measure = dataset.fields.find((field) => field.key === visual.measure); return reduce(measure ? rows.map((row) => row[measure.index]) : rows.map(() => 1), visual.aggregation); }
export function aggregateSeries(dataset, rows, visual) {
  const dimension = dataset.fields.find((field) => field.key === visual.dimension);
  const color = dataset.fields.find((field) => field.key === visual.colorField);
  const measure = dataset.fields.find((field) => field.key === visual.measure);
  if (!dimension || !color || (!measure && visual.aggregation !== "count")) return [];
  const groups = new Map();
  for (const row of rows) {
    const category = String(row[dimension.index] ?? "(blank)");
    const series = String(row[color.index] ?? "(blank)");
    if (!groups.has(category)) groups.set(category, new Map());
    const values = groups.get(category);
    if (!values.has(series)) values.set(series, []);
    values.get(series).push(measure ? row[measure.index] : 1);
  }
  return [...groups].map(([label, series]) => ({
    label,
    series: [...series].map(([name, values]) => ({ name, value: reduce(values, visual.aggregation) }))
  }));
}

export function aggregateMap(dataset, rows, visual) {
  const label = dataset.fields.find((field) => field.key === visual.dimension);
  const latitude = dataset.fields.find((field) => field.key === visual.latitudeField);
  const longitude = dataset.fields.find((field) => field.key === visual.longitudeField);
  const measure = dataset.fields.find((field) => field.key === visual.measure);
  if (!label || !latitude || !longitude) return [];
  const groups = new Map();
  rows.forEach((row) => {
    const rawLat = row[latitude.index], rawLon = row[longitude.index];
    if (rawLat == null || rawLon == null || rawLat === "" || rawLon === "") return;
    const lat = Number(rawLat), lon = Number(rawLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return;
    const name = String(row[label.index] ?? "(blank)");
    const group = groups.get(name) || { label: name, latitudes: [], longitudes: [], values: [] };
    group.latitudes.push(lat); group.longitudes.push(lon); group.values.push(measure ? row[measure.index] : 1); groups.set(name, group);
  });
  return [...groups.values()].map((group) => ({ label: group.label, latitude: reduce(group.latitudes, "avg"), longitude: reduce(group.longitudes, "avg"), value: reduce(group.values, visual.aggregation), count: group.values.length }));
}

export function aggregateSankey(dataset, rows, visual) {
  const fields = (visual.sankeyFields || []).slice(0, 5).map((key) => dataset.fields.find((field) => field.key === key)).filter(Boolean);
  const measure = dataset.fields.find((field) => field.key === visual.measure);
  if (fields.length < 2 || (!measure && visual.aggregation !== "count")) return { stages: [], links: [] };
  const links = new Map();
  const stages = fields.map((field) => ({ key: field.key, label: field.label }));
  const categories = fields.map(() => new Set());
  let total = 0;
  for (const row of rows) {
    const raw = visual.aggregation === "count" ? 1 : row[measure.index];
    if (raw == null || raw === "") continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) {
      return { stages, links: [], error: "Sankey weights must be finite and non-negative. Filter invalid rows or use Count." };
    }
    if (value === 0) continue;
    total += value;
    if (!Number.isFinite(total)) return { stages, links: [], error: "The total flow exceeds the supported numeric range." };
    const names = fields.map((field) => row[field.index] == null || row[field.index] === "" ? "(blank)" : String(row[field.index]));
    names.forEach((name, index) => categories[index].add(name));
    for (let index = 0; index < fields.length - 1; index += 1) {
      const source = names[index], target = names[index + 1];
      const key = JSON.stringify([index, source, target]);
      const link = links.get(key) || { stage: index, source, target, value: 0 };
      link.value += value;
      links.set(key, link);
    }
  }
  return { stages, links: [...links.values()], categoryCounts: categories.map((column) => column.size), total };
}
export function reduce(values, aggregation = "sum") { const present = values.filter((value) => value !== null && value !== "" && value !== undefined); if (aggregation === "count") return present.length; if (aggregation === "distinct") return new Set(present.map(String)).size; const numeric = present.map(Number).filter(Number.isFinite); if (!numeric.length) return 0; if (aggregation === "avg") return numeric.reduce((a, b) => a + b, 0) / numeric.length; if (aggregation === "min") return numeric.reduce((min, value) => Math.min(min, value), Infinity); if (aggregation === "max") return numeric.reduce((max, value) => Math.max(max, value), -Infinity); return numeric.reduce((a, b) => a + b, 0); }
export function formatValue(value, format = "number") { if (format === "currency") return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value); if (format === "percent") return new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 1 }).format(value); return new Intl.NumberFormat("en-IN", { notation: Math.abs(value) >= 1000000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value); }
