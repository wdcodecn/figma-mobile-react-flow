#!/usr/bin/env node
/**
 * run-comparison.mjs
 * 
 * One-command pipeline: extract Figma spec → measure DOM → compare → report.
 * 
 * Usage:
 *   node scripts/run-comparison.mjs <figma-node-id> <page-url> [page-name]
 * 
 * Example:
 *   node scripts/run-comparison.mjs 1:3112 http://localhost:5173/#/home home
 * 
 * This will:
 *   1. Call Figma MCP to get design context → save to page-docs/home/figma-spec.json
 *   2. Launch Playwright, measure DOM styles → save to page-docs/home/dom-spec.json
 *   3. Compare the two → generate page-docs/home/comparison.html
 * 
 * The comparison is PURE DATA — no screenshots, no image processing.
 * Every discrepancy is a precise number: "paddingTop expected 16px, got 14px".
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const NODE_ID = process.argv[2];
const PAGE_URL = process.argv[3];
const PAGE_NAME = process.argv[4] ?? "page";

if (!NODE_ID || !PAGE_URL) {
  console.error("Usage: node run-comparison.mjs <figma-node-id> <page-url> [page-name]");
  console.error("");
  console.error("Example:");
  console.error("  node run-comparison.mjs 1:3112 http://localhost:5173/#/home home");
  console.error("");
  console.error("Output goes to public/page-docs/<page-name>/");
  process.exit(1);
}

const OUT_DIR = `public/page-docs/${PAGE_NAME}`;
if (!existsSync(OUT_DIR)) {
  mkdirSync(OUT_DIR, { recursive: true });
}

const FIGMA_SPEC = join(OUT_DIR, "figma-spec.json");
const DOM_SPEC = join(OUT_DIR, "dom-spec.json");

// Step 1: Extract Figma spec
console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("STEP 1: Extract Figma Design Spec");
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
const figmaResult = spawnSync("node", [
  "scripts/extract-figma-spec.mjs",
  NODE_ID,
  FIGMA_SPEC,
], { stdio: "inherit", shell: false });

if (figmaResult.status !== 0) {
  console.error("❌ Figma spec extraction failed");
  process.exit(1);
}

// Step 2: Measure DOM
console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("STEP 2: Measure DOM Implementation");
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
const domResult = spawnSync("node", [
  "scripts/measure-dom.mjs",
  PAGE_URL,
  DOM_SPEC,
], { stdio: "inherit", shell: false });

if (domResult.status !== 0) {
  console.error("❌ DOM measurement failed");
  process.exit(1);
}

// Step 3: Compare
console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("STEP 3: Compare & Generate Report");
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
const compareResult = spawnSync("node", [
  "scripts/compare-spec.mjs",
  FIGMA_SPEC,
  DOM_SPEC,
  OUT_DIR,
], { stdio: "inherit", shell: false });

console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("DONE");
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log(`\n📂 Output directory: ${OUT_DIR}`);
console.log(`   - figma-spec.json    ← Figma design data`);
console.log(`   - dom-spec.json      ← DOM measured data`);
console.log(`   - comparison.json    ← Structured diff (JSON)`);
console.log(`   - comparison.html    ← Visual report (open in browser)`);
console.log(`   - comparison.md      ← Markdown summary (for PRs)`);
console.log("");
console.log(`🌐 Open the report: open ${OUT_DIR}/comparison.html`);
