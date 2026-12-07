# Lensroom UX contract

## Scope

Lensroom is a local analytics authoring and consumption workbench. Imported rows and chatbot requests remain transient. The saved definition contains sheets, visuals, filters, parameters and calculations. Chatbot credentials and endpoints are configured on the local server. The selected provider receives the entered request and source text when the user runs it.

## Map, flow and drill interactions

- A coordinate map is valid only after a label, numeric latitude and numeric longitude are mapped. Invalid or out-of-range coordinate rows are skipped without breaking the visual.
- A Sankey flow accepts 2–5 ordered categorical fields. Every source row describes a path and its measure contributes to each adjacent-stage link.
- A visual can define an ordered drill hierarchy of up to five columns. Selecting a mark filters that visual to the chosen value and advances one level.
- Breadcrumb controls show the current drill context and allow one-step back or full reset without changing authored filters.
- Interactive SVG marks expose keyboard focus, button semantics, an accessible name and Enter/Space activation.

## Canonical UI Map

| Capability | Canonical owner | Source of truth | Allowed variants | Verification |
|---|---|---|---|---|
| Select/Listbox | Native select for bounded options; authored checkbox picker for distinct values | DESIGN.md + this contract | native / searchable multi-select | keyboard + browser |
| Searchable Multi-select | Filter value picker in `components/shell.js` | this contract | category values | operator tests + browser |
| Form | Application form/validation helpers | this contract | source / visual / filter / parameter / calculation | tests + browser |
| Dialog | Shared modal shell in `components/shell.js` | this contract | edit / confirm / repair | focus + Escape browser test |
| Table Selection | Semantic bounded table visual | this contract | table / pivot summary; read-only rows | aggregation and row-boundary tests |
| File Upload | Hidden input + visible source action | this contract | import / refresh / definition | validation tests |
| Scrollbar | Global application stylesheet | DESIGN.md | stable table/panel geometry | computed style |
| Toast | Shared polite status region | this contract | success / info / error | live-region test |
| Source Refresh | CSV and chatbot adapters | this contract | schema-compatible replace / rollback | unit + failure-path browser test |

## Filter contract

- A maximum of 25 enabled or disabled filters exists across dataset and active-sheet scopes.
- Filters run in order: dataset → sheet → visual. A temporary mark selection runs after sheet filters.
- All cards, tables and displayed row counts use the same filtered population.
- High-cardinality category selection uses a searchable, bounded checkbox list with result count, Select visible and Clear.
- Blank, zero and null remain distinct.

## Source lifecycle

| Operation | Pending | Success | Failure recovery |
|---|---|---|---|
| CSV import | Local file read | New transient dataset becomes active | Existing dataset remains active; status names the validation error |
| CSV refresh | Local parse and schema comparison | Compatible rows replace the source | Previous rows remain; repair dialog lists missing/type-changed fields |
| Chatbot load | Cancelable server request | New transient dataset becomes active | Dialog preserves input and shows the server error |
| Chatbot refresh | Edit the request or source data, then run | Compatible rows replace the snapshot and preserve column bindings | Last successful snapshot stays active |

## Authoring behavior

- Analysis mode exposes author tools and properties. Dashboard mode hides authoring surfaces.
- Sheet removal and analysis reset use an app-owned confirmation dialog.
- Visual/filter removal is session-reversible through the persisted definition or reset; it does not delete source data.
- Selecting a visual mark applies a visible temporary sheet filter with a clear action.
- Definitions auto-save after authoring mutations when storage is available.
- Visual cards support drag resizing, 280–720 px exact height, six grid widths, left/center/right alignment, and stretching to row height. The Visual layout panel provides a keyboard-accessible alternative to dragging, a position selector for sheet order, and a reset for size and alignment. Dashboard mode uses saved placement and dimensions. Narrow layouts stack cards in sheet order and drag resizing changes height only.
- Table and Pivot table show one row per combination of the chosen Group by columns and one value column per selected measure. The same aggregation applies independently to each measure. Ranking uses the first selected measure in dataset order, and the table displays up to 100 groups.

## Accessibility

- Target WCAG 2.2 AA.
- Native interactive elements provide semantics and keyboard behavior.
- Dialogs trap focus, close with Escape and restore focus to the workspace.
- Product forms use `novalidate`, visible errors and programmatic focus.
- Reduced motion, forced colors, visible focus and global operable scrollbars are supported.
