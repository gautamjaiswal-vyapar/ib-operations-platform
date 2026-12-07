# Claude implementation prompt — QuickSight-style analytics workbench

You are a senior analytics-platform engineer working inside this repository:

`/Users/vyapar/Downloads/IB Operations Platform/ib-operations-platform/quicksight-sandbox`

Upgrade the existing **Lensroom** sandbox so its interaction model behaves like a professional BI analysis authoring environment comparable to Amazon QuickSight Analysis and Dashboard workflows. Reproduce useful behavior and information architecture, but do **not** copy Amazon trademarks, logos, proprietary source code, screenshots, or pixel-identical styling. Keep the Lensroom identity and its existing design tokens.

## First: inspect and stabilize the current work

The project is an in-progress Vite/vanilla JavaScript application. Before changing anything:

1. Read `README.md`, `DESIGN.md`, `UX-CONTRACT.md`, `premium-ui.json`, `src/main.js`, `src/analytics.js`, `src/data.js`, `src/styles.css`, `vite.config.js`, and all tests.
2. Run `npm test` and `npm run build` to establish the current state.
3. Review uncommitted changes. Preserve useful existing work; do not reset or overwrite unrelated files.
4. Fix partially implemented or inconsistent BigQuery, filter-panel, and CSV-refresh code before adding more capability.
5. Keep the app standalone from the repository’s existing projects.

## Product outcome

Create a local-first BI authoring platform with two distinct modes:

- **Analysis mode:** authors configure datasets, fields, filters, calculated fields, parameters, visuals, sheets, and layout.
- **Dashboard mode:** consumers explore the published view using controls, filters, drill-downs, and exports, without seeing authoring-only field wells.

The default experience must be dense, concise, and understandable without a tutorial.

## Required application structure

Implement this hierarchy:

```text
Application shell
├── Dataset/source selector
├── Analysis / Dashboard mode switch
├── Sheet tabs
├── Left authoring rail
│   ├── Fields
│   ├── Visuals
│   ├── Filters
│   ├── Parameters
│   └── Calculated fields
├── Contextual field wells
│   ├── X axis / Group by
│   ├── Value
│   ├── Color / Group
│   └── Tooltip fields
├── Multi-visual canvas
└── Properties panel
    ├── Format visual
    ├── Interactions
    └── Conditional formatting
```

At narrow widths, panels may become accessible drawers, but no authoring functionality may disappear.

## Dataset and source functionality

Support these source types through one normalized internal dataset contract:

1. Built-in sample datasets.
2. CSV import.
3. CSV refresh of an existing imported dataset.
4. BigQuery query results.
5. BigQuery scheduled-query configuration.

### CSV requirements

- Accept CSV files up to 20 MB.
- Support quoted fields, escaped quotes, commas and line breaks inside quoted values, CRLF/LF, blank values, and duplicate/blank header handling.
- Cap browser-loaded data at 100,000 rows and 100 columns; disclose truncation.
- Infer text, numeric, boolean, and date/datetime columns.
- Show schema, row count, field count, source type, refresh time, and validation errors.
- A CSV refresh must preserve sheets, visuals, filters, and calculated fields when referenced columns remain compatible.
- If schema drift breaks references, show an explicit mapping/repair state. Never silently point a visual to a different field.

### BigQuery requirements

- Keep Google credentials server-side using Application Default Credentials. Never request or store service-account keys, access tokens, or secrets in the browser.
- Use the official `@google-cloud/bigquery` library for query execution.
- Provide a dev-server API for bounded Standard SQL queries and return no more than 100,000 rows.
- Support project ID, location, query text, dataset display name, and manual refresh.
- Preserve the last successful data snapshot if refresh fails.
- Show loading, success, empty, permission error, invalid SQL, timeout, and retry states.
- Add scheduled-query creation through the BigQuery Data Transfer API with:
  - display name;
  - location;
  - schedule expression;
  - destination dataset;
  - destination table template;
  - `WRITE_TRUNCATE` or `WRITE_APPEND`;
  - explicit cost acknowledgement before creating the recurring cloud job.
- Do not claim the schedule exists until the API confirms it.
- Display the created transfer configuration name and schedule.
- Document required IAM permissions and local ADC setup in `README.md`.

## Filtering system — minimum 25 simultaneous filters

The filter engine must support at least **25 active filters simultaneously** and apply their intersection consistently to every visual, KPI, table, export, and row count.

Build a persistent filter list showing:

- filter number;
- column name and data type;
- operator;
- selected value summary;
- scope (dataset, sheet, or visual);
- enabled/disabled state;
- edit, duplicate, remove, and clear-all actions.

Column-aware filter behavior:

### Text/category fields

- Multi-select “is any of” and “is not any of”.
- Searchable distinct-value list.
- Select all visible, clear selection, and selected-count summary.
- Contains, does not contain, starts with, ends with, equals, and is blank/not blank.
- Distinct-value lists must remain usable with thousands of values: search locally, show a bounded window, and disclose the result count.

### Numeric fields

- Equals, not equal, greater/less than, greater/less than or equal.
- Between and outside range.
- Is blank/not blank.
- Validate numeric inputs and range ordering.

### Date/datetime fields

- On, before, after, between.
- Relative periods: today, yesterday, this/previous week, month, quarter, year, and last N units.
- Respect the configured dataset timezone.

### Boolean fields

- True, false, and blank.

Filters must be independently editable and removable. Reordering is optional, but if drag is implemented provide keyboard move-up/move-down alternatives.

## Visual authoring

Allow multiple visuals on every sheet. Support at least:

- KPI;
- horizontal and vertical bar;
- stacked bar;
- line;
- area;
- donut;
- scatter;
- pivot-style table;
- standard table.

Each visual must own:

- title and optional subtitle;
- visual type;
- dimension/group field;
- measure;
- aggregation: sum, average, count, distinct count, min, max;
- optional color/group field;
- sort field and direction;
- top/bottom N;
- visual-level filters;
- number format;
- legend and data-label visibility;
- conditional formatting where applicable;
- duplicate, edit, and remove actions.

Use field wells that change according to visual type. Reject incompatible fields with clear inline guidance. Do not silently coerce text fields into numeric sums.

## Calculated fields and parameters

Implement an initial safe expression layer supporting:

- arithmetic between numeric fields and constants;
- `ifelse`/conditional expressions;
- `coalesce`;
- string concatenation;
- date extraction for year/month/day;
- validation and human-readable errors.

Do not use `eval`, `new Function`, or arbitrary JavaScript execution. Build or use a small allow-listed parser/interpreter.

Parameters must support text, number, date, and single/multi-value controls. Parameter controls can drive calculated fields and filters.

## Sheets, persistence, and dashboard mode

- Create, rename, duplicate, reorder, and remove sheets.
- Keep each sheet’s visuals, layout, and sheet-scoped filters separate.
- Persist the analysis definition—not imported row data or credentials—to browser storage with a versioned schema.
- Provide “Reset analysis” and JSON export/import for the analysis definition.
- Dashboard mode hides authoring panels and exposes only intended controls and exploration interactions.
- Add visual drill/filter actions: selecting a chart mark can filter the sheet, with a visible way to clear the interaction.

## Data correctness and performance

- Keep raw rows immutable.
- Use one deterministic pipeline: source rows → calculated fields → dataset filters → sheet filters → visual filters → aggregation → rendering.
- Recompute rates from their numerator/denominator where definitions exist; do not sum rates or average subgroup percentages by default.
- Preserve nulls distinctly from zero and blank strings.
- Keep ordered axes in source/date order; ranking charts may sort by measure.
- Avoid rendering raw 100,000-row datasets into the DOM. Aggregate first and paginate/virtualize detail tables.
- Add cancellation/stale-response protection for query refreshes and distinct-value searches.
- Display exact filtered and total row counts.

## UX and accessibility contract

- Preserve the Lensroom visual direction in `DESIGN.md`: paper canvas, navy ink, amber/teal data marks, drafting grid.
- Prefer concise labels and compact density. Avoid oversized cards and unnecessary explanatory copy.
- Use semantic buttons, links, forms, fieldsets, labels, tables, and dialogs.
- Target WCAG 2.2 AA.
- Provide visible keyboard focus, keyboard-operable authoring, accessible names, status announcements, and reduced-motion support.
- App-owned dialogs must trap focus, close with Escape, restore focus, remain usable at narrow/short viewports, and never use `alert`, `confirm`, or `prompt`.
- Every product form uses `novalidate` and inline errors with `aria-invalid` and valid `aria-describedby` targets.
- Native select/multi-select behavior is acceptable only where recorded in `UX-CONTRACT.md`; use an authored searchable listbox for the high-cardinality filter value selector.
- Keep controls stable during loading and error states.
- Destructive sheet or analysis removal requires an app-owned confirmation. Routine reversible visual/filter removal may use Undo.

## Architecture expectations

The current single-file `src/main.js` is too large for this scope. Refactor into cohesive modules without introducing a heavy framework unless strongly justified:

```text
src/
├── app/
│   ├── state.js
│   ├── persistence.js
│   └── events.js
├── data/
│   ├── dataset.js
│   ├── csv.js
│   ├── bigquery.js
│   ├── filters.js
│   ├── calculations.js
│   └── aggregation.js
├── components/
│   ├── shell.js
│   ├── filter-panel.js
│   ├── field-wells.js
│   ├── visual-builder.js
│   ├── visual-card.js
│   ├── source-dialog.js
│   └── dialog.js
├── visuals/
│   ├── index.js
│   ├── charts.js
│   └── tables.js
└── styles/
```

Exact names may vary, but data logic, state, rendering, and server integration must not remain mixed in one monolithic file.

## Testing requirements

Add automated tests for:

- 25 simultaneous filters;
- multi-select include/exclude;
- every text/numeric/date/boolean operator;
- filter scope intersection;
- CSV quoted/multiline values, malformed quotes, blank/duplicate headers, schema drift, truncation;
- BigQuery response normalization and refresh rollback;
- aggregation correctness, distinct count, null behavior, and ordered time axes;
- calculated-field parser safety and errors;
- persistence schema migration;
- visual configuration validation.

Mock BigQuery APIs in tests. Never require live cloud credentials in CI or unit tests.

## Documentation and contracts

Update:

- `README.md` with local setup, CSV limits, ADC setup, required Google APIs/IAM, BigQuery refresh, scheduled-query behavior, and known limitations.
- `DESIGN.md` with durable layout/interaction changes.
- `UX-CONTRACT.md` with canonical owners for searchable multi-select, dialogs, filters, forms, toasts, uploads, tables, and source refresh.
- `premium-ui.json` if commands or required capabilities change.

## Verification before completion

Run and report the actual result of:

```bash
npm test
npm run build
python3 /Users/vyapar/.codex/plugins/cache/openai-curated-remote/frontend-design-premium/1.4.0/skills/frontend-design-premium/scripts/audit_project.py . --mode strict
```

Also:

- search changed code for native dialogs, non-semantic click handlers, actionless buttons, uncancelled fetches, and unbounded tables;
- exercise CSV import/refresh, 25 filters, multi-select, visual creation/editing, empty results, invalid filter input, BigQuery loading/error states, and responsive layouts in a real browser;
- do not claim live BigQuery success unless tested with valid ADC and a real permitted project;
- report remaining cloud/IAM or browser-verification risks honestly.

## Completion standard

Do not stop at static mockups. Deliver working end-to-end local behavior, tests, documentation, and a successful production build. Keep scope additions coherent and avoid placeholder buttons or controls that do nothing.
