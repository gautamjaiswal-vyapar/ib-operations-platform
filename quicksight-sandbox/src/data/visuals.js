export const VISUAL_TYPES = [
  ["kpi", "KPI"], ["bar", "Horizontal bar"], ["column", "Vertical bar"], ["stacked", "Stacked bar"], ["line", "Line"], ["area", "Area"], ["donut", "Donut"], ["scatter", "Scatter"], ["map", "Coordinate map"], ["sankey", "Sankey flow"], ["table", "Table"], ["pivot", "Pivot table"]
];

export const isTable = (type) => type === "table" || type === "pivot";

export function validateSankeyStages(stages, dataset) {
  if (!Array.isArray(stages) || stages.length < 2 || stages.length > 5) return "Sankey flows need 2–5 ordered stage fields.";
  if (new Set(stages).size !== stages.length) return "Choose a different column for each Sankey stage.";
  const available = new Set(dataset.fields.map((field) => field.key));
  if (stages.some((key) => !available.has(key))) return "A Sankey stage column is missing. Choose an available column.";
  return "";
}

export function tableBindings(visual) {
  return {
    groups: visual.groupFields ?? (visual.dimension ? [visual.dimension] : []),
    measures: visual.measureFields ?? (visual.measure ? [visual.measure] : [])
  };
}

export function validateVisual(visual, dataset) {
  if (isTable(visual.type)) {
    const { groups, measures } = tableBindings(visual);
    const fields = new Map(dataset.fields.map((field) => [field.key, field]));
    if (!Array.isArray(groups) || !groups.length) return "Choose at least one Group by column.";
    if (groups.some((key) => !fields.has(key))) return "A Group by column is missing. Update the field wells.";
    if (!Array.isArray(measures) || (!measures.length && visual.aggregation !== "count")) return "Choose at least one measure or use Count.";
    if (measures.some((key) => !fields.has(key))) return "A measure is missing. Update the field wells.";
    if (!["count", "distinct"].includes(visual.aggregation) && measures.some((key) => fields.get(key).type !== "number")) {
      return "Use numeric measures for this aggregation, or choose Count or Distinct count.";
    }
    return "";
  }
  const dimension = dataset.fields.find((field) => field.key === visual.dimension);
  const measure = dataset.fields.find((field) => field.key === visual.measure);
  if (visual.type === "map") {
    const latitude = dataset.fields.find((field) => field.key === visual.latitudeField);
    const longitude = dataset.fields.find((field) => field.key === visual.longitudeField);
    if (latitude?.type !== "number" || longitude?.type !== "number") return "Coordinate maps need numeric latitude and longitude fields.";
  }
  if (visual.type === "sankey") {
    const error = validateSankeyStages(visual.sankeyFields, dataset);
    if (error) return error;
    if (!["sum", "count"].includes(visual.aggregation)) return "Use Sum or Count for Sankey flow. Each stage needs the same total.";
  }
  if (visual.type === "stacked" && !dataset.fields.some((field) => field.key === visual.colorField)) return "Choose a Color / group field for a stacked chart.";
  if (!["kpi", "sankey"].includes(visual.type) && !dimension) return "Choose a group field.";
  if (visual.aggregation !== "count" && !measure) return "Choose a measure.";
  if (!["count", "distinct"].includes(visual.aggregation) && measure?.type !== "number") return `${measure?.label || "Measure"} is not numeric. Use Count or Distinct count.`;
  if (visual.type === "scatter" && (!dimension || dimension.type !== "number")) return "Scatter plots need a numeric X field.";
  return "";
}
