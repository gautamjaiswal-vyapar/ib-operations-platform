# Lensroom design context

## North star
A light reporting desk with one clear focal chart and a compact set of supporting metrics. Use the reference dashboard's visual hierarchy and give the interface Lensroom's own identity.

## Audience and job
Operations analysts need to test datasets, change dimensions and measures, compare visual forms, and inspect the underlying rows without connecting to Amazon QuickSight.

## Visual system

The 60/30/10 rule guides the apparent balance of the workspace.

| Share | Color | Where it appears |
| --- | --- | --- |
| 60% | Chalk `#F8F8F6` | Canvas, overview space, and the light frame around charts |
| 30% | Warm gray `#EEEFEB` | Navigation groups, secondary surfaces, and separators |
| 10% | Cobalt `#315FE8` | Primary trend, selected borders, and chart emphasis |

Use graphite `#191C20` for text and numbers. The header has a subtle translucent surface. Keep chart cards nearly opaque so labels stay clear. Secondary chart colors, labels, and patterns identify categories. Preserve dedicated semantic error feedback.

- Display and body: Inter with system sans-serif fallback. Use tight heading tracking and tabular numbers for comparisons.
- Chart axis labels use the same sans-serif family.
- Radius: 6px controls, 12px panels. Avoid pill-shaped containers except compact status tags.

## Layout and signature
The rounded workspace frame begins with a compact masthead, followed by an Overview title and dataset context. Dashboard mode gives a trend chart two-thirds of the first row and a KPI the remaining third when both exist and the sheet uses automatic sizes. Supporting charts sit below. The cobalt hatch under the lead trend is the recognizable chart treatment. Analysis keeps its sheet tabs, author rail, and properties pane.

Authors can drag the bottom-right grip or use the Visual layout controls for width, height, horizontal alignment, and sheet order. Desktop widths snap to a 12-column grid. A card can stretch to the height of its row. Cards wrap in sheet order when the chosen alignment cannot fit. At narrow widths, visuals use the available column and dense content scrolls inside its card.

## Interaction
All controls use native semantic elements, visible focus, and stable geometry. Bounded choices use native selects; high-cardinality filter values use the authored searchable checkbox picker. Dataset, sheet and visual filters intersect predictably. Changes apply immediately and announce through the status region. Small-screen layouts collapse to one visual per row and stack authoring panels without removing capability. Reduced-motion preferences disable transitions.

## Token mapping
Workspace tokens live in `src/workspace.css`. That stylesheet maps the palette to the shared component tokens in `src/styles.css`.

## Anti-references
Avoid heavy frosted surfaces, decorative animation, dense dashboard chrome, and low-contrast labels.
