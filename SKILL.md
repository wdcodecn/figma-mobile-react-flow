---
name: figma-mobile-react-flow
description: Use when implementing Figma mobile app screens in React or Vite, especially 375px/390px flows with status bars, home indicators, bottom actions, selected states, local assets, and mobile viewport fidelity. Auto-captures Figma metadata + layout for regression testing — uses figma-use (get_design_context, get_metadata, get_variable_defs, get_screenshot) to capture reference data, then runs structural comparison (4-script pipeline) to verify 1:1 UI at 375px with exact numerical diffs. When this skill is invoked, also load figma-implement-design for design-to-code translation, figma-use for Figma canvas operations, playwright for screenshot verification, and webapp-testing for browser automation.
---

# Figma Mobile React Flow

## Related Skills (Auto-load)

When this skill is active, also load these complementary skills:

- **figma-implement-design** — For translating Figma designs into production-ready code with 1:1 visual fidelity. Essential for design-to-code workflow.
- **figma-use** — **MANDATORY** for any Figma canvas operations (read design context via `get_design_context`, capture layout via `get_metadata`, extract design tokens via `get_variable_defs`, download screenshots via `get_screenshot`, download assets via `figma-desktop_download_figma_images`). Must be loaded before any Figma MCP tool call — this is your gateway to reading ALL Figma file data for regression capture.
- **playwright** — For automated browser testing and screenshot capture. This skill requires Playwright for verification at 375x667 and 430x932 viewports.
- **webapp-testing** — For managing dev server lifecycle and running Playwright scripts with helper tools.
- **frontend-design** — For creating distinctive, production-grade frontend interfaces with high design quality.
- **make-interfaces-feel-better** — For polishing UI details (animations, shadows, typography, micro-interactions, scale-on-press).
- **figma-generate-design** — For building or updating full-page screens in Figma from code or descriptions.
- **find-skills** — If you need additional Figma or frontend skills, use `npx skills find <query>` to discover and install them.

To load skills automatically in task delegation:
```typescript
task(category="visual-engineering", load_skills=["figma-mobile-react-flow", "figma-implement-design", "figma-use", "playwright", "webapp-testing"], ...)
```

## Overview

Turn Figma mobile app frames into a real React/Vite flow, not a static screenshot. Preserve the visual spec, extract reusable components, and model interaction states deliberately.

**This skill uses an automated 3-step pipeline.** The AI handles each step with a single script call — no manual intervention needed.

## Known Limitation: JSX/Code Output from `get_design_context`

**Critical:** The Figma MCP `get_design_context` tool does NOT always return JSON. For many nodes (especially those Figma can generate React code from), it returns **JSX/JavaScript code** (e.g., `const imgFrame = "..."`; `export default function Component() { return <div>...</div>; }`).

This means:
- `extract-figma-spec.mjs` **will fail** on these nodes — its `JSON.parse()` throws `"Unexpected token 'c', \"const imgF\"... is not valid JSON"`
- `capture-figma-data.mjs` **handles this gracefully** — it saves the code as-is (not parsed) and builds the spec from metadata XML instead. **Always use `capture-figma-data.mjs` for Step 1.**
- The figma-spec.json generated from metadata will be **minimal** (bounds only, no padding/typography/fills). For detailed comparison, you'll need to **manually create a full figma-spec.json** following the pattern in the "Manual figma-spec.json" section below.

**Detection pattern:** If `extract-figma-spec.mjs` or `run-comparison.mjs` fails with a JSON parse error showing `"const "` in the raw text, you're hitting this case. Switch to manual figma-spec creation.

## When To Use

Use this for:
- Figma links targeting 375px/390px mobile screens.
- Multiple related frames that show one product flow.
- Designs with selected rows, bottom sheets, overlays, disabled buttons, text inputs, or route-like transitions.
- Requests that mention 1x PNG assets, mobile responsive behavior, ignoring the phone status bar, or adapting iPhone SE height.

Do not use it for generic desktop landing pages or pure design-only Figma editing.

## Automated Pipeline (3 Steps)

The entire flow is 3 commands. Everything between is automated by scripts:

```
Step 1 (AI runs):  node scripts/capture-figma-data.mjs <node-id> <figma-url> <page-name>
     ↓  Captures ALL Figma data to public/page-docs/<page-name>/figma-raw/
     ↓  Handles JSX code output from get_design_context gracefully
     ↓  Generates figma-ref.png (auto-cropped), minimal figma-spec.json

  ⚠️  If detailed regression comparison is needed (padding, colors, typography),
     AI must manually create a full figma-spec.json from the design context code
     → See "Manual figma-spec.json" section below

Step 2 (AI implements):  [Read captured data → write React component + CSS + routing]
     ↓  AI annotates every element with data-figma-id
     ↓  AI follows project conventions (hash routing, plain CSS, PhoneShell wrapper)
     ↓  Before implementing, check if an existing screen has the same layout pattern
        (e.g., EnableFaceIdScreen and EnableFingerprintIdScreen share the same structure)
     ↓  Reuse CSS classes from existing screens when layouts match

Step 3 (AI runs):  node scripts/generate-page-docs.mjs <page-name> <route-url>
     ↓  Starts dev server → screenshots → measure DOM → compare → rename → README → stops server
     ↓  Automatically handles figma-comparison.* → comparison.* rename
     ↓  Produces: dom-spec.json, comparison.html, comparison.md, comparison.json,
        2x screenshots (375x667, 430x932), README.md (with placeholders)
```

**No manual data capture. No manual screenshot. No manual README writing.** Every artifact is script-generated. Use the two-step capture approach (Step 1 + manual spec if needed) instead of `run-comparison.mjs` which wraps the failing `extract-figma-spec.mjs`.

---

### Step 1: Capture Figma Reference Data (AUTOMATED — ALWAYS USE THIS)

```bash
node scripts/capture-figma-data.mjs <node-id> <figma-url> <page-name>
```

**ALWAYS use `capture-figma-data.mjs` for Step 1.** Do NOT manually capture data via `get_design_context` / `get_screenshot` / etc. — this script handles all edge cases:
- Gracefully handles JSX code output from `get_design_context` (see "Known Limitation" above)
- Automatically downloads screenshot via MCP SDK (the model cannot view raw `get_screenshot` image output)
- Auto-crops screenshot to content area (removes 44px status bar + 34px home indicator)
- Generates a basic `figma-spec.json` from metadata XML

Example:
```bash
node scripts/capture-figma-data.mjs 1:2447 "https://figma.com/design/..." enableFingerprintId
```

What this script does automatically:
1. Connects to Figma MCP at `localhost:3845`
2. Saves `figma-url.txt` with the original URL
3. Calls `get_metadata(nodeId)` → saves XML with node positions/sizes
4. Calls `get_variable_defs(nodeId)` → saves design tokens
5. Calls `get_screenshot(nodeId)` → saves 375×812 PNG via MCP SDK (handles image data the model can't view directly)
6. Captures `get_design_context(nodeId)` → saves reference code as string (no JSON parse attempt)
7. Crops screenshot to content area → `figma-ref.png` (removes 44px status bar + 34px home indicator, using sharp → ImageMagick → copy fallback)
8. Generates `figma-spec.json` from metadata → basic bounds + node IDs for comparison

Output:
```
page-docs/{page-name}/
├── figma-raw/
│   ├── figma-url.txt
│   ├── figma-design-context.json  ← reference code saved as string (NOT parsed as JSON!)
│   ├── figma-metadata.xml         ← node hierarchy for layout reconstruction
│   ├── figma-variables.json       ← design tokens (colors, fonts)
│   └── figma-screenshot.png       ← 375×812, uncropped
├── figma-ref.png                  ← cropped to content area
└── figma-spec.json                ← basic bounds + node IDs (minimal)
```

> **Critical**: Run this BEFORE any implementation. The data must be pure Figma — not tainted by your code's DOM structure.

> **Note on figma-spec.json detail level**: The spec from `capture-figma-data.mjs` is **minimal** (bounds only) because metadata XML lacks padding/fills/typography info. For a **detailed comparison** (padding, fontSize, colors, etc.), you need to create a full spec manually. See "Manual figma-spec.json" below.

---

### Manual figma-spec.json (When Detailed Comparison Is Needed)

When `capture-figma-data.mjs` generates a minimal figma-spec.json (metadata-only, no padding/typography/fills), and you need precise regression comparison, create a full spec manually.

**Pattern:** Read the `figma-design-context.json` reference code from `figma-raw/`. Extract exact values:
- `bounds` (width, height, x, y) from the code or metadata XML
- `spacing` (paddingTop, paddingBottom, paddingLeft, paddingRight, itemSpacing) — these are in the JSX attributes like `pl-[118px]`, `pr-[117px]`, `gap-[24px]`, `py-[11px]`, `px-[16px]`
- `cornerRadius` from `rounded-[Npx]` classes
- `fills` color from `bg-[#hex]` classes
- `typography` (fontFamily, fontSize, fontWeight, lineHeight, letterSpacing) from font classes like `font-['HarmonyOS_Sans_SC:Bold',sans-serif]`, `text-[30px]`, `leading-[1.24]`
- `textContent` from the JSX text children

**Full spec template** (follow the existing enableFaceId spec structure at `public/page-docs/enableFaceId/figma-spec.json`):

```json
{
  "meta": {
    "source": "manual-from-design-context",
    "viewport": "375x812"
  },
  "spec": {
    "id": "NODE_ID",
    "name": "Page Name",
    "type": "FRAME",
    "bounds": { "x": 0, "y": 0, "width": 375, "height": 812 },
    "children": [
      {
        "id": "CHILD_ID",
        "name": "child-name",
        "type": "INSTANCE",
        "bounds": { "x": 0, "y": 0, "width": 375, "height": 812 },
        "spacing": { "paddingTop": 0, "paddingBottom": 0, "paddingLeft": 0, "paddingRight": 0, "itemSpacing": 0, "counterAxisSpacing": 0 },
        "children": [
          {
            "id": "ICON_ID",
            "name": "icon-container",
            "type": "FRAME",
            "bounds": { "x": 98, "y": 16, "width": 110, "height": 110 },
            "spacing": { "paddingTop": 23, "paddingBottom": 23, "paddingLeft": 23, "paddingRight": 23, "itemSpacing": 0, "counterAxisSpacing": 0 },
            "fills": [{ "type": "SOLID", "color": "#ffffff", "opacity": 1 }],
            "cornerRadius": 24
          },
          {
            "id": "TITLE_ID",
            "name": "title",
            "type": "TEXT",
            "bounds": { "x": 0, "y": 150, "width": 307, "height": 37 },
            "typography": {
              "fontFamily": "HarmonyOS Sans SC",
              "fontSize": 30,
              "fontWeight": 700,
              "lineHeight": "37.2px",
              "letterSpacing": "0px",
              "textAlignHorizontal": "CENTER"
            },
            "fills": [{ "type": "SOLID", "color": "#ffffff", "opacity": 1 }],
            "textContent": "保护您的钱包",
            "textNormalized": "保护您的钱包"
          }
        ]
      }
    ]
  },
  "textIndex": {
    "保护您的钱包": [{"id": "TITLE_ID", "name": "title", "bounds": {...}, "typography": {...}}]
  },
  "stats": { "totalNodes": 10, "textNodes": 3, "hasAutoLayout": true }
}
```

**Key extraction rules:**
| JSX/Code Pattern | Spec Field |
|---|---|
| `w-[343px]` | `bounds.width: 343` |
| `h-[50px]` | `bounds.height: 50` |
| `pl-[16px]` / `pr-[16px]` | `spacing.paddingLeft: 16` / `spacing.paddingRight: 16` |
| `py-[11px]` | `paddingTop: 11, paddingBottom: 11` |
| `gap-[24px]` | `spacing.itemSpacing: 24` |
| `rounded-[24px]` | `cornerRadius: 24` |
| `bg-[#ffffff]` | `fills: [{type: "SOLID", color: "#ffffff"}]` |
| `text-[30px]` | `typography.fontSize: 30` |
| `leading-[1.24]` | `typography.lineHeight: calc(1.24 * fontSize)px` |
| `font-['FontName:Bold']` | `typography.fontFamily: "FontName", fontWeight: 700` |
| `text-white` | `fills: [{color: "#ffffff"}]` |
| `text-[rgba(255,255,255,0.6)]` | `fills: [{color: "rgba(255,255,255,0.6)"}]` |
| `inset` with percentages | Skip — these are absolute positioned; use `bounds.x/y` from metadata |

After creating the manual spec, run Step 3 as normal: `node scripts/generate-page-docs.mjs <page-name> <route-url>`

---

### Step 2: Implement the Component (AI + Project Conventions)

After Step 1, the AI reads the captured data and implements the page:

1. **Read `figma-raw/figma-design-context.json`** — has reference code with exact dimensions, colors, layout
2. **Read `figma-raw/figma-metadata.xml`** — has exact x/y/width/height for every layer
3. **Read `figma-raw/figma-variables.json`** — has design tokens
4. **Build screen inventory** — identify repeated parts (headers, rows, sheets, buttons)
5. **Remove iOS chrome** — strip status bar (44px top) and home indicator (34px bottom). The nav bar (52px) at top is app content — keep it.
6. **Download assets** — SVGs from Figma MCP server, save to `public/assets/`
7. **Implement** with project conventions:
   - **React + Vite + TypeScript + plain CSS** (no Tailwind)
   - **Hash-based routing** (`#/pageName`) via `App.tsx`
   - **Every key element gets `data-figma-id`** annotation for 1:1 comparison
   - **Reuse existing components** (`.gradient-button`, `.back-button`, `.primary-action`, `.create-hero__icon`, `.create-hero__lock`, `.create-hero__copy`)
   - **Flex/grid layout** — not absolute positioning
   - **Design tokens** from CSS custom properties (`--bg-welcome`, `--surface`, `--accent`)
8. **Verify build** — `npm run build` must pass before proceeding

**Key layout rules at 375px:**
- **Design canvas 375×812 (Figma)** → content area **375×734** after removing 44px status bar + 34px home indicator → `min-height: max(100dvh, 734px)`
- Side margins: 343px content with 16px padding = 375px total → `min(calc(100vw - 32px), 448px)` for cards
- Content area at 262px from top → use flex centering, not fixed y-positions
- Fixed bottom actions → footer with `margin-top: auto`, `padding-bottom: max(16px, env(safe-area-inset-bottom))`
- Wider phones (430px) → `width: min(100vw, 500px)` on app container, cap hero art separately

---

### Step 3: Generate Page Documentation + Regression (AUTOMATED — ALWAYS USE THIS)

```bash
node scripts/generate-page-docs.mjs <page-name> <route-url>
```

**ALWAYS use `generate-page-docs.mjs` for Step 3.** This script handles the entire regression pipeline automatically, including the `figma-comparison.*` → `comparison.*` file rename that the `compare-spec.mjs` output requires.

Example:
```bash
node scripts/generate-page-docs.mjs enableFingerprintId "http://localhost:5173/#/enableFingerprintId"
```

What this script does automatically:
1. Starts the Vite dev server on port 5173 (and waits for it to be ready)
2. Takes Playwright screenshot at **375×667** (iPhone SE — tests shortest height)
3. Takes Playwright screenshot at **430×932** (iPhone 14 Pro Max — tests widest)
4. Takes Playwright screenshot at 375×734 (design baseline, content area only — chrome removed)
5. Runs `measure-dom.mjs` at 375×734 → captures all computed styles at content area viewport
6. Runs `compare-spec.mjs` → generates `figma-comparison.html`, `figma-comparison.md`, `figma-comparison.json`
7. **Renames** `figma-comparison.*` → `comparison.*` automatically (lines 152-157 of the script)
8. Generates `README.md` with page info extracted from the DOM
9. Stops the dev server (kills orphan vite processes too)

**IMPORTANT: Do NOT run `run-comparison.mjs` or individual scripts manually** for the full pipeline. `run-comparison.mjs` wraps `extract-figma-spec.mjs` which will fail on JSX-output nodes (see "Known Limitation"). Always use the two-phase approach:
- Phase 1: `capture-figma-data.mjs` (handles JSX, creates minimal spec)
- Phase 2: Manual figma-spec.json creation if detailed comparison needed
- Phase 3: `generate-page-docs.mjs` (runs measure + compare + docs)

Output (appended to existing page-docs):
```
page-docs/{page-name}/        (existing from Step 1)
├── dom-spec.json             ← NEW: DOM computed styles at 375×734 (content area)
├── comparison.html           ← NEW: visual regression report (renamed from figma-comparison.html)
├── comparison.md             ← NEW: markdown summary for PRs (renamed from figma-comparison.md)
├── comparison.json           ← NEW: structured diff (renamed from figma-comparison.json)
├── README.md                 ← NEW: generated page info + source mapping placeholders
├── iphone-se-375x667.png     ← NEW: Playwright at short viewport
└── iphone-14pm-430x932.png  ← NEW: Playwright at wide viewport
```

**Note on README.md:** The generated README has placeholder sections for source files and layout tree. The AI must fill these in after implementation — add actual file paths, CSS line ranges, and the ASCII layout tree.

**After Step 3, check `comparison.html`:**
- All rows green (PASS) → page is 1:1 with Figma ✅
- Red rows (FAIL) → fix the CSS/component → re-run Step 3
- Document intentional divergences in `comparison.md` as `INTENTIONAL: reason`

**Tolerance thresholds** (exact, from `compare-spec.mjs`):
| Property | Tolerance |
|----------|-----------|
| width/height | ±1px |
| padding | ±1px |
| fontSize | ±0.5px |
| lineHeight | ±2px |
| color | Exact hex |
| opacity | ±0.05 |
| borderRadius | ±1px |
| gap | ±1px |

---

### Production-Ready page-docs Structure (Final)

After all 3 steps complete, the page-docs contains every artifact automatically:

```
page-docs/{page-name}/
├── figma-raw/                  ← Step 1 (auto)
│   ├── figma-url.txt
│   ├── figma-design-context.json
│   ├── figma-metadata.xml
│   ├── figma-variables.json
│   └── figma-screenshot.png
├── figma-ref.png              ← Step 1 (auto)
├── figma-spec.json            ← Step 1 (auto)
├── dom-spec.json              ← Step 3 (auto)
├── comparison.html            ← Step 3 (auto)
├── comparison.md              ← Step 3 (auto)
├── README.md                  ← Step 3 (auto, AI fills src paths)
├── iphone-se-375x667.png      ← Step 3 (auto)
└── iphone-14pm-430x932.png  ← Step 3 (auto)
```

After Step 3, the AI fills in the source file paths and line ranges in `README.md`.

---

### Design Principles (Apply During Step 2 Implementation)

- **iOS chrome removal**: Status bar (44px) and home indicator (34px) are device chrome — remove. Nav bar (52px) is app content — keep.
- **Responsive height**: `min-height: max(100dvh, 734px)` — scroll on short phones, don't compress. The design canvas is 812px, but 44px status bar + 34px home indicator are removed, leaving 734px content area. Use 734px as the implementation baseline.
- **Side margins**: 16px left + 16px right at 375px baseline. Proportional expansion on wider phones via `min(calc(100vw - 32px), 448px)`
- **Fixed bottom**: Footer with `margin-top: auto`, `padding-bottom: max(16px, env(safe-area-inset-bottom))`
- **Flex layout**: Column layout for screen (header → content → spacer → footer). No absolute positioning for app structure
- **Hero art on wide phones**: Cap hero image independently to prevent crowding the text gap. Use `width: clamp(390px, 112vw, 430px)`
- **Two-tap selection**: First tap selects, second tap confirms/continues
- **Bottom sheet backdrop**: Click backdrop → close. Click inside sheet → stop propagation. Sheet is a positioned child, not a route target

## Patterns

### Playwright Screenshot Capture

**MUST use this pattern** for browser verification. Script captures every page at all required viewport sizes.

```python
"""Capture page {page-name} at iPhone SE and iPhone 14 Pro Max."""
from playwright.sync_api import sync_playwright

SIZES = [
    ("iPhone SE", 375, 667),
    ("iPhone 14 Pro Max", 430, 932),
]

BASE = "http://localhost:PORT"
PAGE_HASH = "#/your-route"
OUT_DIR = "public/page-docs/{page-name}"

import os
os.makedirs(OUT_DIR, exist_ok=True)

with sync_playwright() as p:
    for name, w, h in SIZES:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
        page.goto(f"{BASE}{PAGE_HASH}")
        page.wait_for_load_state("networkidle")
        slug = name.lower().replace(" ", "-")
        page.screenshot(path=f"{OUT_DIR}/{slug}-{w}x{h}.png", full_page=True)
        print(f"OK: {name} {w}x{h}")
        browser.close()
```

Key details:
- Always `headless=True` with `device_scale_factor=1` — screenshots match actual device pixels, not retina-scaled.
- Use `full_page=True` to capture scrollable content, not just the viewport.
- Navigate via hash route (`#/home`, `#/createSuccess`) so routing is tested at the same time.
- Save into `public/page-docs/{page-name}/` — NOT a flat screenshots folder.
- If the page requires form interaction to reach (e.g. password filled, checkbox checked), chain the Playwright actions BEFORE the screenshot.

### Figma Reference Capture

**MUST save the Figma design screenshot as `figma-ref.png`** inside each page-docs folder. This is the ground truth for visual comparison.

If `figma_get_screenshot` returns an image the model cannot process, use this Node.js MCP script:

```js
// scripts/mcp-figma-screenshot.mjs — call from project root
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import * as fs from "node:fs";

const NODE_ID = "1:3112"; // Replace with actual Figma node ID
const OUT = `public/page-docs/{page-name}/figma-ref.png`;

const transport = new SSEClientTransport(new URL("http://localhost:3845/sse"));
const client = new Client({ name: "figma-grab", version: "1.0" }, { capabilities: {} });

await client.connect(transport);
const result = await client.callTool({
  name: "get_screenshot",
  arguments: { nodeId: NODE_ID }
});

for (const item of result.content) {
  if (item.type === "image") {
    const b64 = item.data.includes(",") ? item.data.split(",")[1] : item.data;
    fs.writeFileSync(OUT, Buffer.from(b64, "base64"));
  }
}
await client.close();
```

Key details:
- Requires `npm install @modelcontextprotocol/sdk` (one-time, then uninstall after use).
- The Figma MCP server runs on `localhost:3845` by default.
- **Crop out iOS chrome only**: Figma designs include iOS status bar (44px top) and home indicator (34px bottom). The nav bar (52px) is app content — keep it. After saving, crop: remove top 44px, remove bottom 34px. Result: 375×734 content area.
- Save as `figma-ref.png` — always at 1x, cropped to content area only.

### Regression Testing Scripts Blueprint (4-Script Pipeline)

These four scripts are the **core of the regression testing pipeline**. They extract Figma specs, measure DOM, compare values, and generate reports. The implementation is proven — use this blueprint to create them in your project.

**Quick start:** Copy the scripts from the working reference at `figma-wallet-flow/scripts/`. Each script is self-contained:

| Script | Function | Input | Output |
|--------|----------|-------|--------|
| `extract-figma-spec.mjs` | Fetch Figma design specs via MCP | Figma node ID | `figma-spec.json` (width, padding, colors, typography, spacing) |
| `measure-dom.mjs` | Measure computed DOM styles via Playwright | Page URL | `dom-spec.json` (same structure as figma-spec) |
| `compare-spec.mjs` | Compare specs, generate reports | Both JSONs | `comparison.html`, `comparison.md`, `comparison.json` |
| `run-comparison.mjs` | One-command orchestrator | Node ID + URL | All of the above |

**Script structure overview (create each file in `scripts/`):**

1. **`extract-figma-spec.mjs`** — Connects to Figma MCP at `localhost:3845/sse`, calls `get_design_context`, recursively extracts numerical properties: bounding boxes, padding, itemSpacing, fills (colors), effects (shadows), typography (fontSize, fontWeight, lineHeight, letterSpacing). Outputs a tree of `figma-spec.json` with a `textIndex` for DOM matching.

2. **`measure-dom.mjs`** — Opens the page in Playwright headless at `{ width: 375, height: 734, deviceScaleFactor: 1 }` (content area, chrome removed), walks all visible DOM elements, extracts: bounding rects, padding, gap, font metrics, colors, borderRadius, boxShadow, opacity. Outputs `dom-spec.json`.

3. **`compare-spec.mjs`** — Maps Figma nodes to DOM elements by `data-figma-id` (exact) → text content → name+size heuristic. Compares every property with tolerance thresholds (1px for dimensions/padding, 0.5px for fontSize, 2px for lineHeight, exact for colors). Generates:
   - `comparison.html` — color-coded table: green PASS / red FAIL
   - `comparison.md` — markdown summary for PR comments
   - `comparison.json` — structured diff for programmatic use
   - Exits with code 1 if any FAIL

4. **`run-comparison.mjs`** — Orchestrates: extract → measure → compare. Usage: `node scripts/run-comparison.mjs <node-id> <page-url> <page-name>`

**Key implementation details (from the working reference):**

- The Figma MCP returns `get_design_context` as a text block containing JSON. The script parses it, extracting `absoluteBoundingBox`, `paddingTop`, `itemSpacing`, `fills[].color`, `style.fontSize`, `effects[].offset`, etc.
- The DOM measurement evaluates JavaScript in the browser context — no special DOM API needed, just `window.getComputedStyle` and `getBoundingClientRect`.
- Comparison uses these tolerance thresholds (hardcoded in the scripts):

  | Property | Tolerance | Rationale |
  |----------|-----------|-----------|
  | width/height | ±1px | Browser rounding |
  | padding | ±1px | Sub-pixel rendering |
  | fontSize | ±0.5px | Font rasterization |
  | lineHeight | ±2px | Unit conversion |
  | letterSpacing | ±0.5px | Rounding |
  | color | Exact hex | No visual tolerance |
  | opacity | ±0.05 | Subtle acceptable |
  | borderRadius | ±1px | Border rounding |
  | gap | ±1px | Flex gap rounding |

**Dependencies for the scripts:**

```bash
# extract-figma-spec.mjs
npm install @modelcontextprotocol/sdk   # Figma MCP client (remove after extraction)

# measure-dom.mjs
npm install playwright                  # Browser automation
npx playwright install chromium         # Browser binary
```

**For maximum precision, add `data-figma-id` attributes during implementation:**

```tsx
<button data-figma-id="42:15" className="primary-action">
  创建新钱包
</button>
```

This creates exact 1:1 mapping between Figma nodes and DOM elements (perfect mapping, Strategy 1 in the comparison script). Without it, the script falls back to text content matching (Strategy 2) and size heuristics (Strategy 3), which is less precise and prone to false matches.

**CI Integration:**

```json
// package.json — add after scripts exist
{
  "scripts": {
    "compare:home": "node scripts/run-comparison.mjs 1:3112 http://localhost:5173/#/home home",
    "compare:create": "node scripts/run-comparison.mjs 1:3113 http://localhost:5173/#/create create",
    "compare:all": "npm run compare:home && npm run compare:create",
    "test": "npm run compare:all"
  }
}
```

The pipeline exits with code 1 if any property fails — suitable for CI gates and pre-commit hooks.

### Two-step selectable option

```tsx
const clickOption = (option: OptionId) => {
  if (option !== selectedOption) {
    setSelectedOption(option);
    closeTransientUi();
    return;
  }

  continueFrom(option);
};
```

### Bottom sheet backdrop

```tsx
<div className="sheet-backdrop" onClick={onClose}>
  <div className="sheet" onClick={(event) => event.stopPropagation()}>
    {children}
  </div>
</div>
```

### Asset type check

After downloading Figma assets, run:

```bash
file public/assets/*
```

Rename returned SVG files to `.svg` and update imports or asset maps.

### Mobile app shell without Figma chrome

```css
.screen {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--screen-bg);
}

.screen__content {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.screen__footer {
  margin-top: auto;
  padding: 12px 16px max(16px, env(safe-area-inset-bottom));
}
```

Use this shape for real app pages. Keep decorative hero art or floating coins absolute if needed, but do not absolutely position every text block and button just because Figma exported coordinates.

When the design should keep its native height on short phones, set the outer screen to the content area height (canvas minus chrome) and let normal page scrolling happen:

```css
.screen {
  min-height: max(100dvh, 734px);
  display: flex;
  flex-direction: column;
}
```

**Design height reference:**
- Figma canvas: 375×812 (includes 44px top status bar + 34px bottom home indicator)
- Content area: 375×734 (after removing chrome)
- CSS `--design-height` should be set to **734px** (the content area)
- `figma-ref.png` should be cropped to 375×734
- Playwright measurement viewport should use 734px height

Avoid height-based media queries that shrink artwork, text, or fixed gaps unless the user explicitly wants the whole design to fit into one viewport.

### Wider-phone width without hero crowding

Let the app and controls expand, but cap decorative artwork separately:

```css
.screen {
  width: min(100vw, 500px);
}

.option-list {
  width: min(calc(100vw - 52px), 448px);
}

.hero-art img {
  width: clamp(390px, 112vw, 430px);
}

.hero-copy {
  margin-top: 10px;
}
```

The exact numbers come from the design, but the rule is stable: controls can follow available width; large artwork should not grow until it consumes the gap reserved for text.

## Regression Pass Criteria

These are the **exact thresholds** for passing regression at 375px. A page is "1:1" with Figma when ALL of these pass.

### Must Pass (Zero Tolerance)

| Property | 375px Target | Tolerance | Why |
|----------|-------------|-----------|-----|
| **width** | Figma design width | ±1px | Layout baseline |
| **padding top/bottom** | Figma spec padding | ±1px | Vertical rhythm |
| **padding left/right** | Figma spec padding | ±1px | Horizontal margins |
| **gap (itemSpacing)** | Figma auto-layout gap | ±1px | Element spacing |
| **fontSize** | Figma type style | ±0.5px | Text hierarchy |
| **color (text, bg, border)** | Figma hex value | Exact match | Brand identity |
| **borderRadius** | Figma corner radius | ±1px | Shape fidelity |
| **opacity** | Figma opacity | ±0.05 | Visual hierarchy |

### Should Pass (Document If Not)

| Property | 375px Target | Tolerance | When to Accept Failure |
|----------|-------------|-----------|----------------------|
| **height** | Figma design height | ±2px | Content-driven height (not fixed) |
| **lineHeight** | Figma line height | ±2px | Unit conversion differences |
| **letterSpacing** | Figma letter spacing | ±0.5px | Browser rendering variance |
| **fontWeight** | Figma weight number | ±100 | System font fallback differences |
| **boxShadow** | Presence/color match | Present | Acceptable if presence matches |

### Blocking Failures (Must Fix)

These always fail regression. Fix before committing:

1. **Any padding mismatch >2px** — spacing is the most visible UI fidelity gap
2. **Font size mismatch >1px** — text hierarchy breaks
3. **Color mismatch** (hex not matching) — brand color drift
4. **Missing element** (Figma has it, DOM doesn't) — incomplete implementation
5. **Extra element** (DOM has it, Figma doesn't) — unintended UI
6. **Width mismatch >3px** at 375px viewport — layout doesn't fit the design frame

### Non-Blocking (Acceptable Without Documentation)

- Box shadow exact offset differences (<2px) — browser rendering variance
- Margin on flex children (browser auto-margin vs Figma manual spacing)
- Elements reordered in flex wrapping at 375px — rare, but document if occurs
- Line-height differences from "normal" keyword interpretation — browser-specific

### Iteration Rule

After each fix cycle:
1. Re-run `node scripts/run-comparison.mjs` with the same arguments
2. Open `comparison.html` — all rows should be green (PASS)
3. If any red rows remain → fix → re-run
4. If a red row is intentional (e.g. you intentionally added extra padding for touch targets) → document in `comparison.md` with a note: `INTENTIONAL: reason`

Only when `comparison.md` shows **zero failing properties** (or all failures are documented with justification) is the page regression-ready.

---

## Common Mistakes

- Treating Figma's generated React/Tailwind code as production code instead of design metadata.
- Letting a first click both select a row and navigate, when the design shows selected states.
- Putting bottom-sheet close handling on the sheet itself, causing internal clicks to close it.
- Saving SVG bytes as `.png`, which creates broken image icons in the browser.
- Forgetting that Figma MCP asset URLs are temporary.
- Verifying only the build, not the actual rendered mobile flow.
- Recreating iOS status bars, fake time, battery, wifi, or home indicators even after the user said to ignore phone chrome.
- Copying 812px absolute y-positions into a real app, then discovering iPhone SE 667 height clips the footer.
- Pinning multiple bottom elements with fixed pixels instead of giving the page a footer region and scrollable content.
- Over-compressing a 812px design into 667px when the intended behavior is vertical scrolling.
- Letting hero images scale with wider phones until they crush the image-to-text whitespace.
- Fixing a 375px app width on iPhone Pro Max-class screens instead of widening the app container and repeated controls.
- **Losing the original Figma URL** — after implementing, nobody can trace back to the source design. Always save it in `figma-url.txt`.
- **Dumping all screenshots into one flat folder** — after 3+ pages, it's impossible to tell which screenshot belongs to which page. Use `page-docs/{page-name}/` subdirectories.
- **No code-to-page mapping** — seeing a screenshot doesn't tell you which component file to edit. Always write the `README.md` with source file paths and CSS line ranges.
- **Skipping Playwright screenshots** — manual verification is unreliable. The Playwright script is the single source of truth for visual QA.
- **Cropping Figma reference too aggressively** — the navigation bar (52px) is app content, not iOS chrome. Only crop the iOS status bar (44px top) and home indicator (34px bottom).
- **Trusting visual estimates over exact Figma specs** — screenshot analysis tools estimate sizes like "~16px" but the Figma design context has exact values (e.g. `rounded-[12px]`). Always cross-check against `get_design_context` output before changing CSS.
- **Wrong DOM order for action row elements** — in Figma, badges like "即将支持" sit right after the label text; extra text like "暂不可用" is pushed to the far right. Check the Figma metadata coordinates to verify element order, not just visual appearance.
- **Skipping `data-figma-id` during implementation** — adding it later requires a full audit pass through every component. Annotate every element as you build it. The Figma design context gives you node IDs directly. Without annotations, structural comparison degrades from exact 1:1 mapping to heuristic text matching.
- **Capturing Figma data AFTER implementation starts** — your own code may inject extra DOM nodes or modify layout, polluting the baseline. Always capture reference data BEFORE writing any code for that page.
- **Skipping `get_metadata` call** — `get_metadata` returns XML with exact `x`, `y`, `width`, `height` for every single layer. The design context JSON may compress some of this data. For precise layout regression, you need the raw metadata XML.
- **Not saving `figma-url.txt` before closing Figma** — if you lose the Figma URL, you can't re-verify against the source. Save it in Step 1 before doing anything else.
- **Assuming 0 failures = pixel-perfect** — the comparison scripts check structural properties (dimensions, padding, colors, fonts). They do not check image assets, icon accuracy, gradient precision, or exact typography font family rendering. For those, supplement with Playwright screenshots at 375×812 (not full-page) and visually compare against `figma-ref.png`.
- **Running comparison only once** — regression testing is iterative. A single run catches problems. The third run (after fixes) confirms they're all resolved. Always run at least 3 comparison cycles: baseline → after fix 1 → after fix 2.
- **Fixing comparison failures by guessing** — the comparison report tells you the exact property, expected value, and actual value. Read the diff, trace it to the specific CSS rule in your code, fix the rule, verify in the browser, then re-run. Don't change random CSS properties hoping they match.
- **Ignoring comparison output path failures** — if `comparison.html` shows "Unmatched Figma: 5" and "Unmatched DOM: 3", that means 5 Figma nodes have no corresponding DOM element. This is a coverage gap, not a pass. Investigate each unmatched node.
- **Running comparison at wrong viewport** — the `measure-dom.mjs` script defaults to 375×734 (content area). If you change the viewport (e.g. for 430px testing), the comparison will report dimension mismatches that are actually viewport differences. Always run the primary comparison at exactly 375×734.
- **Not checking `figma-spec.json` validity** — if `extract-figma-spec.mjs` fails silently (e.g. Figma MCP is down), `figma-spec.json` may be empty or malformed. After extraction, check: `cat public/page-docs/{page-name}/figma-spec.json | head -c 100` — should start with a valid JSON object containing `meta` and `spec` keys.
- **Using `extract-figma-spec.mjs` on nodes that return JSX code** — `get_design_context` can return React/JSX code (not JSON) for many nodes. When this happens, `extract-figma-spec.mjs`'s `JSON.parse()` throws. Always use `capture-figma-data.mjs` for data capture instead; it handles this case by saving the code as-is and building a spec from metadata.
- **Trying to view `get_screenshot` output directly** — the model cannot view images returned by `get_screenshot`. Always use the MCP SDK Node.js script (as `capture-figma-data.mjs` does internally) to save the base64 image data to a PNG file.
- **Running `run-comparison.mjs` instead of `generate-page-docs.mjs`** — `run-comparison.mjs` wraps `extract-figma-spec.mjs` which fails on JSX-output nodes. Use `generate-page-docs.mjs` for the full regression pipeline instead — it handles the complete flow (screenshots → dom measurement → comparison → rename → README) and works with a pre-existing `figma-spec.json`.
- **Forgetting to rename `figma-comparison.*` to `comparison.*`** — `compare-spec.mjs` outputs files named `figma-comparison.html`, `figma-comparison.md`, `figma-comparison.json`. The skill documentation references `comparison.*`. The `generate-page-docs.mjs` script should do this rename automatically, but the rename code was originally inside the `try` block (after `execSync`), so it was **skipped when comparison had failures** (exit code 1). Fixed by moving rename to `finally` block. If running scripts manually, remember to copy/rename.
- **figma-ref.png 没裁剪** — `figma-ref.png` 必须裁剪掉顶部 44px 状态栏和底部 34px 底部指示条。`capture-figma-data.mjs` 会自动裁剪（依赖 sharp），但如果用独立脚本下载截图需要手动裁剪。裁剪后尺寸应为 375×734。
- **Not detecting existing layout patterns** — before implementing a new Figma screen, check if its layout matches an already-implemented screen in the codebase. For example, the Enable Face ID screen and Enable Fingerprint ID screen are structurally identical (icon + lock badge + title + subtitle + gradient button). When layouts match, reuse the same CSS classes and component structure rather than creating new ones from scratch.

## Completion Checklist

### Phase 1: Figma Reference Data (Step 1)
- [ ] `figma-raw/` directory created with `figma-url.txt`, `figma-design-context.json`, `figma-metadata.xml`, `figma-variables.json`, `figma-screenshot.png`
- [ ] Figma URL saved to `figma-url.txt` before coding
- [ ] Reference data captured BEFORE any implementation code was written
- [ ] `figma-screenshot.png` cropped to content area → saved as `figma-ref.png`

### Phase 2: Implementation
- [ ] All requested Figma nodes are mapped to implemented screens or states.
- [ ] Status bar, home indicator, and device-frame effects are intentionally removed or explicitly justified.
- [ ] Shared components are extracted for repeated rows, sheets, headers, notices, and buttons.
- [ ] Assets are local and render without broken icons.
- [ ] Every key component has `data-figma-id` annotation matching the Figma node ID.
- [ ] Mobile dimensions match the Figma baseline, with responsive behavior for shorter screens such as 375×667.
- [ ] Wider mobile screens, such as 430×932, expand the app/container width without letting hero artwork crowd text.
- [ ] Layout uses flex/grid for app structure; absolute positioning is limited to real visual layering.
- [ ] Fixed bottom actions and footer text remain usable without overlap on both tall and short phones.
- [ ] Interactive states match the intended flow.
- [ ] `npm run build` passes.
- [ ] Browser verification covers core state transitions and visual checks.

### Phase 3: Regression Testing at 375px (Step 8) — MUST PASS
- [ ] **Structural comparison run: `node scripts/run-comparison.mjs <node-id> <url> <name>`**
- [ ] **`figma-spec.json` validated — non-empty, contains `meta` and `spec` keys**
- [ ] **`dom-spec.json` generated — covers all visible elements**
- [ ] **`comparison.html` report shows zero failing properties** (all rows green)
- [ ] **Any documented divergence has an explanation in `comparison.md` labeled `INTENTIONAL`**
- [ ] **No blocking failures:** padding >2px, fontSize >1px, color mismatch, missing/extra elements
- [ ] **Iteration completed:** at least 3 comparison cycles (baseline → fix → re-verify)

### Phase 4: Regression Testing at 430px (Optional but Recommended)
- [ ] **Full-width structural comparison run at 430×932 viewport** (modify measure-dom.mjs VIEWPORT or use separate config)
- [ ] **No new failures introduced at 430px** that weren't already at 375px
- [ ] **Responsive behavior verified:** elements widen proportionally, hero art doesn't crowd text

### Phase 5: Fallback (Only If Structural Comparison Unavailable)
- [ ] **Playwright screenshots captured at 375×667 and 430×932 for every page** (`device_scale_factor=1`)
- [ ] **Visual comparison against `figma-ref.png` complete** — no obvious spacing/layout/color issues

### Phase 6: Documentation
- [ ] **`page-docs/{page-name}/` exists for every implemented page**
- [ ] **Directory contains:** `figma-raw/`, `figma-ref.png`, `figma-spec.json`, `dom-spec.json`, `comparison.html`, `comparison.md`, `README.md`
- [ ] **`README.md` includes:** page name, Figma node ID, route path, source files with line ranges, CSS classes with line ranges, layout tree (ASCII), navigation targets, regression baseline checksum
- [ ] **Original Figma URL is preserved in `figma-raw/figma-url.txt`** — clickable to the source design
