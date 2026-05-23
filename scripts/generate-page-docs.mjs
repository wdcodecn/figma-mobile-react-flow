#!/usr/bin/env node
/**
 * generate-page-docs.mjs — Fully automated page-docs generation.
 *
 * After implementing a page, run this to:
 *   1. Start the dev server
 *   2. Screenshot at 375×667 (iPhone SE) and 430×932 (iPhone 14 Pro Max)
 *   3. Measure DOM at 375×812 → dom-spec.json
 *   4. Compare against figma-spec.json → comparison.html / comparison.md
 *   5. Generate README.md with layout tree and source mapping
 *   6. Stop the dev server
 *
 * Usage:
 *   node scripts/generate-page-docs.mjs <page-name> <route-url> [port]
 *
 * Example:
 *   node scripts/generate-page-docs.mjs enableFaceId "http://localhost:5173/#/enableFaceId"
 *
 * Prerequisites:
 *   - The page component must already be implemented
 *   - figma-spec.json must exist in public/page-docs/<page-name>/
 *     (created by capture-figma-data.mjs or manually)
 *   - Playwright must be installed (npm install playwright)
 */
import { chromium } from "playwright";
import { spawn, execSync } from "node:child_process";
import * as fs from "node:fs";
import { join } from "node:path";

// ─── Args ───
const PAGE_NAME = process.argv[2];
const ROUTE_URL = process.argv[3];
const PORT = parseInt(process.argv[4] || "5173");

if (!PAGE_NAME || !ROUTE_URL) {
  console.error("Usage: node scripts/generate-page-docs.mjs <page-name> <route-url> [port]");
  console.error("");
  console.error("Example:");
  console.error("  node scripts/generate-page-docs.mjs enableFaceId http://localhost:5173/#/enableFaceId");
  console.error("");
  console.error("Prerequisites:");
  console.error("  - Page component implemented");
  console.error("  - public/page-docs/<page-name>/figma-spec.json exists");
  process.exit(1);
}

const OUT_DIR = `public/page-docs/${PAGE_NAME}`;
const FIGMA_SPEC = join(OUT_DIR, "figma-spec.json");

// ─── Check prerequisites ───
if (!fs.existsSync(OUT_DIR)) {
  console.error(`❌ Page-docs directory not found: ${OUT_DIR}`);
  console.error("   Run capture-figma-data.mjs first, or create the directory manually.");
  process.exit(1);
}
if (!fs.existsSync(FIGMA_SPEC)) {
  console.warn(`⚠️  figma-spec.json not found at ${FIGMA_SPEC}`);
  console.warn("   Comparison will be skipped. Run capture-figma-data.mjs to create it.");
}

// ─── Helpers ───
function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(url);
      if (resp.ok) return true;
    } catch { /* server not ready */ }
    await sleep(500);
  }
  throw new Error(`Server at ${url} did not start within ${timeoutMs}ms`);
}

function startDevServer(port) {
  const proc = spawn("npx", ["vite", "--port", String(port), "--host", "0.0.0.0"], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
    detached: false,
  });
  return proc;
}

// ─── Step 1: Start dev server ───
console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("📦 Generating page-docs for", PAGE_NAME);
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

console.log("\n🔧 Starting dev server...");
const server = startDevServer(PORT);
let serverOutput = "";
server.stdout.on("data", d => { serverOutput += d.toString(); });
server.stderr.on("data", d => { serverOutput += d.toString(); });

try {
  const baseUrl = `http://localhost:${PORT}`;
  await waitForServer(baseUrl);
  console.log(`✅ Dev server ready at ${baseUrl}`);
  await sleep(500); // Let Vite finish compiling

  const pageUrl = ROUTE_URL.startsWith("http") ? ROUTE_URL : `${baseUrl}${ROUTE_URL}`;
  console.log(`   Page URL: ${pageUrl}`);

  // ─── Step 2: Screenshots at both viewports ───
  console.log("\n📸 Capturing Playwright screenshots...");
  const browser = await chromium.launch({ headless: true });

  // 375×667 (iPhone SE)
  const page1 = await browser.newPage({ viewport: { width: 375, height: 667, deviceScaleFactor: 1 } });
  await page1.goto(pageUrl, { waitUntil: "networkidle", timeout: 15000 });
  await page1.waitForTimeout(800);
  await page1.screenshot({ path: `${OUT_DIR}/iphone-se-375x667.png`, fullPage: true });
  console.log(`✅ iphone-se-375x667.png (375×667)`);

  // 430×932 (iPhone 14 Pro Max)
  const page2 = await browser.newPage({ viewport: { width: 430, height: 932, deviceScaleFactor: 1 } });
  await page2.goto(pageUrl, { waitUntil: "networkidle", timeout: 15000 });
  await page2.waitForTimeout(800);
await page2.screenshot({ path: `${OUT_DIR}/iphone-14pm-430x932.png`, fullPage: true });
console.log(`✅ iphone-14pm-430x932.png (430×932)`);

  // 375×734 (content area, for README measurement — 812px canvas minus 44px status bar minus 34px home indicator)
  const page3 = await browser.newPage({ viewport: { width: 375, height: 734, deviceScaleFactor: 1 } });
  await page3.goto(pageUrl, { waitUntil: "networkidle", timeout: 15000 });
  await page3.waitForTimeout(800);
  
  // ─── Step 3: Measure DOM ───
  console.log("\n📏 Measuring DOM...");
  try {
    const domSpecPath = join(OUT_DIR, "dom-spec.json");
    execSync(`node scripts/measure-dom.mjs "${pageUrl}" "${domSpecPath}"`, {
      stdio: "inherit",
      timeout: 30000,
    });
    console.log(`✅ dom-spec.json`);
  } catch (e) {
    console.warn(`⚠️  DOM measurement failed: ${e.message}`);
  }

  // ─── Step 4: Run comparison ───
  console.log("\n🔍 Running structural comparison...");
  if (fs.existsSync(FIGMA_SPEC) && fs.existsSync(join(OUT_DIR, "dom-spec.json"))) {
    try {
      execSync(
        `node scripts/compare-spec.mjs "${FIGMA_SPEC}" "${join(OUT_DIR, "dom-spec.json")}" "${OUT_DIR}"`,
        { stdio: "inherit", timeout: 30000 }
      );
    } catch (e) {
      console.warn(`⚠️  Comparison has failures (script exit 1): ${e.message}`);
    } finally {
      // Rename output files to standard names — MUST happen regardless of comparison exit code
      const files = fs.readdirSync(OUT_DIR);
      let renamed = 0;
      for (const f of files) {
        if (f.startsWith("figma-comparison.")) {
          const dst = f.replace("figma-", "");
          if (fs.existsSync(join(OUT_DIR, dst))) fs.unlinkSync(join(OUT_DIR, dst));
          fs.renameSync(join(OUT_DIR, f), join(OUT_DIR, dst));
          renamed++;
        }
      }
      if (renamed > 0) {
        console.log(`✅ Renamed ${renamed} figma-comparison.* → comparison.* files`);
      }
    }
  } else {
    console.log(`⏩ Comparison skipped (figma-spec.json or dom-spec.json missing)`);
  }

  // ─── Step 5: Generate README.md ───
  console.log("\n📝 Generating README.md...");
  
  // Extract page info from DOM
  const pageInfo = await page3.evaluate(() => {
    const h1 = document.querySelector("h1");
    const buttons = Array.from(document.querySelectorAll("button"));
    return {
      title: h1?.textContent || "",
      buttonCount: buttons.length,
      buttonTexts: buttons.map(b => b.textContent?.trim()).filter(Boolean),
      bodyClass: document.body.className,
    };
  });

  const readme = generateReadme(PAGE_NAME, pageUrl, pageInfo);
  fs.writeFileSync(join(OUT_DIR, "README.md"), readme);
  console.log(`✅ README.md`);

  await browser.close();

  // ─── Step 6: Summary ───
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("📦 Page-docs generated!");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  const fileCount = fs.readdirSync(OUT_DIR).filter(f => !fs.statSync(join(OUT_DIR, f)).isDirectory()).length;
  const figmaRawCount = fs.existsSync(join(OUT_DIR, "figma-raw"))
    ? fs.readdirSync(join(OUT_DIR, "figma-raw")).length
    : 0;
  console.log(`   Directory: ${OUT_DIR}/`);
  console.log(`   Files: ${fileCount} + ${figmaRawCount} in figma-raw/`);
  console.log(`   Page title: "${pageInfo.title}"`);
  console.log(`   Buttons: ${pageInfo.buttonTexts.join(", ")}`);
  
  if (fs.existsSync(join(OUT_DIR, "comparison.html"))) {
    const html = fs.readFileSync(join(OUT_DIR, "comparison.html"), "utf-8");
    const failMatch = html.match(/Failing<\/span>.*?(\d+)<\/div>/);
    const passMatch = html.match(/Passing<\/span>.*?(\d+)<\/div>/);
    const fails = failMatch ? parseInt(failMatch[1]) : "?";
    const passes = passMatch ? parseInt(passMatch[1]) : "?";
    console.log(`   Comparison: ${passes} PASS / ${fails} FAIL`);
  }

} finally {
  // ─── Cleanup: stop dev server ───
  console.log("\n🛑 Stopping dev server...");
  server.kill("SIGTERM");
  // Also kill any orphan vite processes
  try { execSync("pkill -f 'vite' 2>/dev/null", { stdio: "ignore" }); } catch {}
  console.log("✅ Dev server stopped");
}

// ─── README Generator ───
function generateReadme(pageName, routeUrl, pageInfo) {
  const timestamp = new Date().toISOString().split("T")[0];
  const routePath = routeUrl.includes("#") ? routeUrl.split("#")[1] : routeUrl;

  return `# ${pageInfo.title || pageName}

| Field | Value |
|-------|-------|
| **Page Name** | ${pageName} |
| **Route** | \`${routePath}\` |
| **Design Width** | 375px |
| **Design Height** | 812px |
| **Status** | Implemented ✅ |
| **Generated** | ${timestamp} |

## Source Files

*To be filled in by AI after implementation.*  
Add file paths and line ranges here during implementation.

## Layout Tree

*To be filled in by AI after implementation.*  
Document the DOM structure here.

## Navigation

| Target | Trigger |
|--------|---------|
| *Add navigation targets here* | *Add triggers* |

## Regression

### Screenshots

| Viewport | File | Purpose |
|----------|------|---------|
| 375×667 | \`iphone-se-375x667.png\` | iPhone SE (shortest height) |
| 430×932 | \`iphone-14pm-430x932.png\` | iPhone 14 Pro Max (widest) |

### Structural Comparison

${fs.existsSync(join(OUT_DIR, "comparison.html")) 
  ? `Report: \`comparison.html\` (open in browser for full details)`
  : `*Comparison not run*`}

### Figma Reference

| File | Source |
|------|--------|
| \`figma-raw/figma-screenshot.png\` | Figma MCP (375×812, uncropped) |
| \`figma-ref.png\` | Cropped to content area |
| \`figma-raw/figma-metadata.xml\` | Node hierarchy from Figma |
| \`figma-raw/figma-variables.json\` | Design tokens |
`;
}
