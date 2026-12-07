# Lensroom analytics workbench

Lensroom is a standalone, local-first BI authoring sandbox inspired by professional analysis/dashboard workflows. It does not copy Amazon branding or proprietary assets and remains isolated from the repository’s other applications.

## Run locally

```bash
cd quicksight-sandbox
npm install
npm run dev
```

Open the local URL printed by Vite. Analysis mode exposes fields, visuals, filters, parameters, calculated fields and properties. Dashboard mode hides authoring tools while retaining filters and visual drill interactions.

## Data sources

### CSV

- Maximum file size: 20 MB.
- Maximum browser-loaded shape: 100,000 rows and 100 columns.
- Handles quoted/multiline values, escaped quotes, CRLF/LF and duplicate or blank headers.
- Infers text, number, boolean, date and datetime columns.
- Refresh preserves the current analysis only when referenced labels and types remain compatible. Incompatible refreshes keep the previous snapshot and show the broken schema.

Imported rows stay in browser memory and are not included in the saved analysis definition.

### Visual data formats

Coordinate maps require one text label, numeric latitude and numeric longitude in decimal degrees, plus an optional numeric measure. Coordinates outside latitude −90…90 or longitude −180…180 are ignored.

```csv
location,latitude,longitude,revenue
Mumbai,19.0760,72.8777,125000
Delhi,28.6139,77.2090,98000
```

Sankey flows require 2–5 distinct stage columns and **Sum** of a non-negative numeric measure or **Count** of source rows. Choose Stage 1 and Stage 2, then use **Add stage** for more. Stage numbers set the flow order. Each row contributes the same weight to every adjacent-stage link in its path. Stage and category labels are visible on the chart. **Data labels** controls node totals, and **Flow values** lists each link's raw weight and share of its source category.

```csv
channel,region,outcome,revenue
Digital,West,Won,25000
Partner,South,In review,14000
```

### Chatbot API

Open **Sources → Chatbot**. Choose ChatGPT or Custom chatbot API, describe the desired dataset, and paste the source data if needed. For example, request “one row per region and week with region, week, revenue and orders” and paste the records to transform. Use **Run and load** to create a dataset. **Refresh chatbot** lets you edit the original request or replace the source text and rerun it. A failed request or an incompatible schema keeps the last successful dataset. Refreshes run on demand.

Copy `.env.example` to `.env.local` inside `quicksight-sandbox` and restart the development server after editing it. Set `OPENAI_API_KEY` for ChatGPT. The connector uses the [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) with `gpt-4o-mini` by default. Set `OPENAI_MODEL` to select another model that supports JSON mode. The connector accepts source text pasted into Lensroom and does not read your ChatGPT account or conversations.

For a different chatbot, set `LENSROOM_CHATBOT_URL` to the full HTTPS endpoint, or a loopback HTTP endpoint for a local model. Set `LENSROOM_CHATBOT_API_KEY` if it requires bearer authentication. Choose a protocol with `LENSROOM_CHATBOT_FORMAT`:

- `json` sends a POST with `{ "prompt": "...", "sourceText": "...", "instructions": "..." }`. Your adapter can fetch data and must return `{"rows":[{"region":"West","revenue":25000}]}` or the array itself. The request also includes `model` if configured.
- `chat-completions` sends an OpenAI-compatible chat request. Set `LENSROOM_CHATBOT_MODEL`. The assistant message should contain the same JSON rows object.

Rows must contain flat records with text, numbers, booleans or null. Keep column names and types stable across refreshes. For maps use numeric decimal degrees. For Sankey provide a separate column for each stage. Requests are capped at 256 KiB, responses at 10 MiB, and calls at 60 seconds. Use CSV for larger local snapshots.

The API bridge runs on the loopback development server. Provider credentials stay on the server. The selected chatbot receives only the request and source data you enter. For connected operational metrics, the custom adapter must have access to the actual data source.

## Analysis functionality

Use **Sources** to load multiple datasets. The top-bar **Default dataset** supplies fields for new visuals. Select an existing visual and choose **Properties → Field wells → Dataset** to bind it independently. A dataset change preserves field matches by label and type. Review any field wells that need remapping. Select a visual before adding a filter for its dataset. Published dashboards include snapshots of the datasets used by their visuals.

Standalone definitions save dataset bindings and column mappings. Re-import a CSV with the same file name, or reload a chatbot source with the same dataset name, to reconnect it after a browser restart. Source rows and provider credentials stay out of the exported definition.

- Multiple sheets with rename, duplicate, reorder and confirmed removal.
- Analysis and dashboard modes.
- KPI, horizontal/vertical/stacked bar, line, area, donut, scatter, coordinate map, multi-stage Sankey, table and pivot-style visuals.
- Field wells, aggregation, color/group, sort, top N, labels, legends, number formatting and conditional-format configuration.
- Up to 25 simultaneous dataset, sheet or visual filters.
- Searchable multi-select category values plus text, numeric, boolean, absolute-date and relative-date operators.
- Per-visual drill hierarchies with breadcrumb back/reset controls; the final level retains sheet-selection behavior.
- Parameters and safe calculated fields using arithmetic, comparisons, `ifelse`, `coalesce`, `concat`, `year`, `month` and `day`.
- Versioned local definition persistence and JSON import/export. Source rows and cloud credentials are excluded.

## Known limitations

- Local browser storage holds only the analysis definition; reconnect imported/queried sources after a new browser session.
- Visual layout uses a responsive authored grid rather than freeform drag/resize.
- Pivot support is an aggregated summary table, not a full spreadsheet pivot editor.
- Coordinate maps place bubbles on an offline latitude/longitude grid.
- Sankey supports up to 40 categories per stage and 800 links. Filter or pre-aggregate denser flows.
- Chatbot output is validated for shape and refresh compatibility. Verify extracted figures against the source before relying on them.

## Verify

```bash
npm test
npm run build
python3 /Users/vyapar/.codex/plugins/cache/openai-curated-remote/frontend-design-premium/1.4.0/skills/frontend-design-premium/scripts/audit_project.py . --mode strict
```
