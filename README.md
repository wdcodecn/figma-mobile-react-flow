# Figma Mobile React Flow

Turn Figma mobile app frames into a real React/Vite flow, not a static screenshot. Preserve the visual spec, extract reusable components, and model interaction states deliberately.

## Features

- **Automated data capture** — One command downloads all Figma reference data (metadata, variables, screenshot, design context)
- **Pixel-perfect implementation patterns** — Flex layout, chrome removal, responsive height, reusable components
- **Automated regression testing** — Structural comparison of 46 properties (dimensions, padding, typography, colors) with configurable tolerance
- **Documentation generation** — Auto-generates page-docs with screenshots, comparison reports, and README
- **Smart CSS convention** — Plain CSS with design tokens, mobile-first 375px baseline, responsive to 430px

## Workflow

```
Step 1: node scripts/capture-figma-data.mjs <node-id> <figma-url> <page-name>
Step 2: Implement the component (React + Vite + TypeScript + plain CSS)
Step 3: node scripts/generate-page-docs.mjs <page-name> <route-url>
```

## Prerequisites

- [Figma desktop app](https://www.figma.com/downloads/) running with the target file open
- Figma MCP server running on `localhost:3845`
- Node.js 18+

### Install

```bash
npm install
npx playwright install chromium
```

## Scripts

| Script | Purpose |
|--------|---------|
| `capture-figma-data.mjs` | Connects to Figma MCP, saves all reference data to `public/page-docs/<page-name>/figma-raw/` |
| `extract-figma-spec.mjs` | Extracts structured Figma design specs (dimensions, padding, colors, typography) |
| `measure-dom.mjs` | Launches Playwright, measures computed DOM styles at 375×734 viewport |
| `compare-spec.mjs` | Compares Figma spec vs DOM measurements, generates HTML/MD/JSON reports |
| `run-comparison.mjs` | One-command orchestrator: extract → measure → compare |
| `generate-page-docs.mjs` | Full pipeline: start dev server → screenshots → measure → compare → rename → README → stop server |

## Known Limitation

The Figma MCP `get_design_context` tool returns JSX/React code (not JSON) for some nodes. Use `capture-figma-data.mjs` for Step 1 — it handles this gracefully.

## License

MIT
