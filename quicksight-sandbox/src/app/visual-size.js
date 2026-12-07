export const MIN_VISUAL_HEIGHT = 280;
export const MAX_VISUAL_HEIGHT = 720;
export const DEFAULT_VISUAL_HEIGHT = 360;
export const VISUAL_WIDTHS = [
  ["quarter", "Quarter", 3],
  ["third", "Third", 4],
  ["single", "Half", 6],
  ["two-thirds", "Two thirds", 8],
  ["three-quarters", "Three quarters", 9],
  ["full", "Full canvas", 12]
];
export const VISUAL_ALIGNMENTS = [
  ["auto", "Auto"], ["left", "Left"], ["center", "Center"], ["right", "Right"]
];
const STEP = 80;

export function visualHeight(value) {
  if (value === "" || value == null) return null;
  const height = Number(value);
  return Number.isFinite(height)
    ? Math.min(MAX_VISUAL_HEIGHT, Math.max(MIN_VISUAL_HEIGHT, Math.round(height)))
    : null;
}

export function stepVisualHeight(visual, direction) {
  return visualHeight((visualHeight(visual.layoutHeight) ?? DEFAULT_VISUAL_HEIGHT) + direction * STEP);
}

export function nearestVisualWidth(columns) {
  return VISUAL_WIDTHS.reduce((best, option) =>
    Math.abs(option[2] - columns) < Math.abs(best[2] - columns) ? option : best
  )[0];
}

export function placeVisuals(visuals) {
  let row = 1, cursor = 1;
  return visuals.map((visual) => {
    const span = VISUAL_WIDTHS.find(([key]) => key === visual.layoutSpan)?.[2] ?? 6;
    const end = 13 - span;
    const anchors = { left: 1, center: Math.floor((12 - span) / 2) + 1, right: end };
    const anchor = Object.hasOwn(anchors, visual.layoutAlign) ? anchors[visual.layoutAlign] : null;
    if ((anchor ?? cursor) > end || (anchor != null && anchor < cursor)) {
      row++;
      cursor = 1;
    }
    const column = anchor ?? cursor;
    cursor = column + span;
    return { row, column, span };
  });
}

export function moveVisual(visuals, id, position) {
  const current = visuals.findIndex((visual) => visual.id === id);
  if (current < 0 || !Number.isInteger(position) || position < 1 || position > visuals.length) return false;
  if (current === position - 1) return false;
  const [visual] = visuals.splice(current, 1);
  visuals.splice(position - 1, 0, visual);
  return true;
}
