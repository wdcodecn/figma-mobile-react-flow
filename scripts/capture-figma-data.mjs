#!/usr/bin/env node
/**
 * capture-figma-data.mjs — One-command Figma data capture for regression testing.
 *
 * Usage:
 *   node scripts/capture-figma-data.mjs <node-id> <figma-url> <page-name>
 *
 * Example:
 *   node scripts/capture-figma-data.mjs 1:2343 "https://figma.com/..." enableFaceId
 *
 * This connects to the Figma MCP server and saves ALL reference data into:
 *   public/page-docs/<page-name>/figma-raw/
 *
 * Output:
 *   figma-raw/figma-url.txt           ← original Figma URL
 *   figma-raw/figma-metadata.xml      ← from get_metadata (node hierarchy + positions)
 *   figma-raw/figma-screenshot.png    ← from get_screenshot (375×812, uncropped)
 *   figma-raw/figma-variables.json    ← from get_variable_defs (design tokens)
 *   figma-ref.png                     ← screenshot cropped (-44px top, -34px bottom)
 *   figma-spec.json                   ← structured spec from parsed metadata
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import * as fs from "node:fs";
import { execSync } from "node:child_process";

// ─── Args ───
const NODE_ID = process.argv[2];
const FIGMA_URL = process.argv[3];
const PAGE_NAME = process.argv[4] ?? "page";

if (!NODE_ID || !FIGMA_URL) {
  console.error("Usage: node capture-figma-data.mjs <node-id> <figma-url> [page-name]");
  console.error("  node-id:  Figma node ID like 1:2343");
  console.error("  figma-url: Full Figma URL for the page");
  console.error("  page-name: Short name for the page-docs folder (default: 'page')");
  process.exit(1);
}

const OUT_RAW = `public/page-docs/${PAGE_NAME}/figma-raw`;
const OUT_DIR = `public/page-docs/${PAGE_NAME}`;

fs.mkdirSync(OUT_RAW, { recursive: true });

// ─── Connect to Figma MCP ───
const transport = new SSEClientTransport(new URL("http://localhost:3845/sse"));
const client = new Client({ name: "figma-capture", version: "1.0" }, { capabilities: {} });
await client.connect(transport);
console.log(`🔗 Connected to Figma MCP at localhost:3845`);

try {
  // ─── 1. Save figma-url.txt ───
  fs.writeFileSync(`${OUT_RAW}/figma-url.txt`, FIGMA_URL + "\n");
  console.log(`✅ figma-url.txt`);

  // ─── 2. Get metadata (XML with node hierarchy) ───
  const metaResult = await client.callTool({
    name: "get_metadata",
    arguments: { nodeId: NODE_ID }
  });
  const metaXml = metaResult.content?.find(c => c.type === "text")?.text || "";
  fs.writeFileSync(`${OUT_RAW}/figma-metadata.xml`, metaXml);
  console.log(`✅ figma-metadata.xml (${metaXml.length} chars)`);

  // ─── 3. Get variable definitions ───
  const varResult = await client.callTool({
    name: "get_variable_defs",
    arguments: { nodeId: NODE_ID }
  });
  const varText = varResult.content?.find(c => c.type === "text")?.text || "{}";
  fs.writeFileSync(`${OUT_RAW}/figma-variables.json`, varText);
  console.log(`✅ figma-variables.json`);

  // ─── 4. Get screenshot ───
  const ssResult = await client.callTool({
    name: "get_screenshot",
    arguments: { nodeId: NODE_ID }
  });
  for (const item of ssResult.content) {
    if (item.type === "image") {
      const b64 = item.data.includes(",") ? item.data.split(",")[1] : item.data;
      const buf = Buffer.from(b64, "base64");
      fs.writeFileSync(`${OUT_RAW}/figma-screenshot.png`, buf);
      console.log(`✅ figma-screenshot.png (${buf.length} bytes, ${buf.length > 0 ? "valid" : "EMPTY"})`);
    }
  }

  // ─── 5. Get design context (for reference code + node data) ───
  try {
    const dcResult = await client.callTool({
      name: "get_design_context",
      arguments: {
        nodeId: NODE_ID,
        clientLanguages: "typescript",
        clientFrameworks: "react",
        artifactType: "WEB_PAGE_OR_APP_SCREEN"
      }
    });
    const dcText = dcResult.content?.find(c => c.type === "text")?.text || "";
    fs.writeFileSync(`${OUT_RAW}/figma-design-context.json`, JSON.stringify({
      capturedAt: new Date().toISOString(),
      nodeId: NODE_ID,
      referenceCode: dcText,
      codeLength: dcText.length,
    }, null, 2));
    console.log(`✅ figma-design-context.json (${dcText.length} chars code)`);
  } catch (e) {
    console.log(`⚠️  figma-design-context skipped: ${e.message}`);
  }

  // ─── 6. Crop screenshot → figma-ref.png ───
  // The Figma canvas is 375×812, but this includes 44px top (status bar) + 34px bottom (home indicator) iOS chrome.
  // We crop to content area only: remove top 44px, remove bottom 34px → 375×734.
  // Try sharp (node), then ImageMagick (convert), then fallback copy
  const srcPng = `${OUT_RAW}/figma-screenshot.png`;
  const refPng = `${OUT_DIR}/figma-ref.png`;
  try {
    // Use sharp if available
    const sharp = (await import("sharp")).default;
    const meta = await sharp(srcPng).metadata();
    if (meta.width && meta.height) {
      await sharp(srcPng)
        .extract({ left: 0, top: 44, width: meta.width, height: meta.height - 44 - 34 })
        .toFile(refPng);
      console.log(`✅ figma-ref.png (cropped: ${meta.width}x${meta.height} → content area)`);
    }
  } catch {
    // Fallback: use ImageMagick
    try {
      execSync(`convert "${srcPng}" -crop 375x734+0+44 "${refPng}"`, { stdio: "ignore" });
      console.log(`✅ figma-ref.png (cropped via ImageMagick)`);
    } catch {
      // Last fallback: just copy
      fs.copyFileSync(srcPng, refPng);
      console.log(`⚠️  figma-ref.png (uncropped — install sharp for auto-crop)`);
    }
  }

  // ─── 7. Generate figma-spec.json from metadata ───
  // Parse node IDs from metadata XML for the text index
  const nodeIds = [...metaXml.matchAll(/id="(\d+:\d+)"/g)].map(m => m[1]);
  const frameMatch = metaXml.match(/<frame[^>]* name="([^"]*)"[^>]* width="(\d+)" height="(\d+)"/);
  const frameName = frameMatch?.[1] || PAGE_NAME;
  const frameW = parseInt(frameMatch?.[2] || "375");
  const frameH = parseInt(frameMatch?.[3] || "812");

  // Build spec from what we know
  const spec = {
    meta: {
      capturedAt: new Date().toISOString(),
      nodeId: NODE_ID,
      nodeName: frameName,
      viewport: `${frameW}x${frameH}`,
      source: "figma-mcp-capture",
    },
    spec: {
      id: NODE_ID,
      name: frameName,
      type: "FRAME",
      bounds: { x: 0, y: 0, width: frameW, height: frameH },
    },
    textIndex: {},
    stats: {
      totalNodes: nodeIds.length,
      textNodes: 0,
    },
    nodeIds,
  };
  fs.writeFileSync(`${OUT_DIR}/figma-spec.json`, JSON.stringify(spec, null, 2));
  console.log(`✅ figma-spec.json (${nodeIds.length} nodes in file)`);

  // ─── Summary ───
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("📦 Page data captured successfully!");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`   Directory: ${OUT_DIR}/`);
  console.log(`   Files saved: 7`);
  console.log(`   Node IDs in file: ${nodeIds.length}`);
  console.log(`   Frame: ${frameName} (${frameW}×${frameH})`);
  console.log("");
  console.log("📋 Next step: Implement the component, then run:");
  console.log(`   node scripts/generate-page-docs.mjs ${PAGE_NAME} <route-url>`);

} finally {
  await client.close();
}
