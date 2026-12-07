import { tableBindings } from "./visuals.js";
import { reduce } from "./aggregation.js";

export function aggregateTable(dataset, rows, visual) {
  const { groups, measures } = tableBindings(visual);
  const lookup = new Map(dataset.fields.map((field) => [field.key, field]));
  const groupFields = groups.map((key) => lookup.get(key));
  // Count with an empty measure well counts rows, including rows containing nulls.
  const measureFields = measures.length ? measures.map((key) => lookup.get(key)) : [null];
  const buckets = new Map();
  for (const row of rows) {
    const keys = groupFields.map((field) => row[field.index] ?? null);
    const identity = JSON.stringify(keys);
    let bucket = buckets.get(identity);
    if (!bucket) {
      bucket = { keys, rows: [] };
      buckets.set(identity, bucket);
    }
    bucket.rows.push(row);
  }
  const result = [...buckets.values()].map((bucket) => ({
    keys: bucket.keys,
    count: bucket.rows.length,
    values: measureFields.map((field) => field ? reduce(bucket.rows.map((row) => row[field.index]), visual.aggregation) : bucket.rows.length)
  }));
  const byFirstMeasure = (a, b) => a.values[0] - b.values[0];
  if (visual.topN) {
    result.sort(visual.topMode === "bottom" ? byFirstMeasure : (a, b) => byFirstMeasure(b, a));
  } else if (visual.sort === "asc" || visual.sort === "desc") {
    result.sort(visual.sort === "asc" ? byFirstMeasure : (a, b) => byFirstMeasure(b, a));
  }
  return { groupFields, measureFields, rows: visual.topN ? result.slice(0, visual.topN) : result };
}
