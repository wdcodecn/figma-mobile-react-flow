#!/usr/bin/env node
/**
 * extract-figma-spec.mjs
 * 
 * Connect to Figma MCP server and extract structured design specifications.
 * This is a PURE DATA approach — no screenshots, no images.
 * Outputs a JSON file with precise Figma measurements (width, height, padding, 
 * fontSize, colors, spacing, etc.) for structural comparison against code.
 * 
 * Usage:
 *   node scripts/extract-figma-spec.mjs <node-id> [output-json-path]
 * 
 * Example:
 *   node scripts/extract-figma-spec.mjs 1:3112 public/page-docs/home/figma-spec.json
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import * as fs from "node:fs";
import { dirname } from "node:path";

// ======== CONFIG ========
const FIGMA_MCP_URL = "http://localhost:3845/sse";
const NODE_ID = process.argv[2];
const OUT_PATH = process.argv[3] ?? `figma-spec-${NODE_ID?.replace(/:/g, "-")}.json`;

if (!NODE_ID) {
  console.error("Usage: node extract-figma-spec.mjs <node-id> [output-path]");
  console.error("  node-id: Figma node ID like 1:3112 or 42-15");
  console.error("  output-path: where to save the spec JSON");
  process.exit(1);
}

// ======== HELPERS ========
function ensureDir(path) {
  const dir = dirname(path);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Convert Figma color {r, g, b, a} to hex or rgba string
 */
function figmaColorToCss(color) {
  if (!color) return null;
  const { r, g, b, a = 1 } = color;
  const ri = Math.round(r * 255);
  const gi = Math.round(g * 255);
  const bi = Math.round(b * 255);
  if (a >= 1) {
    return `#${ri.toString(16).padStart(2, "0")}${gi.toString(16).padStart(2, "0")}${bi.toString(16).padStart(2, "0")}`;
  }
  return `rgba(${ri}, ${gi}, ${bi}, ${a.toFixed(2)})`;
}

/**
 * Extract measurable properties from a Figma node recursively
 */
function extractNodeSpec(node, parentPath = "") {
  const path = parentPath ? `${parentPath}/${node.name}` : node.name;
  const spec = {
    // Identity
    id: node.id,
    name: node.name,
    type: node.type,
    path,
    
    // Geometry
    bounds: node.absoluteBoundingBox
      ? {
          x: Math.round(node.absoluteBoundingBox.x),
          y: Math.round(node.absoluteBoundingBox.y),
          width: Math.round(node.absoluteBoundingBox.width),
          height: Math.round(node.absoluteBoundingBox.height),
        }
      : null,
    
    // Layout
    layoutMode: node.layoutMode ?? "NONE",
    layoutAlign: node.layoutAlign,
    layoutGrow: node.layoutGrow ?? 0,
    layoutPositioning: node.layoutPositioning ?? "AUTO",
    
    // Spacing (Auto Layout containers)
    spacing: {
      paddingTop: node.paddingTop ?? 0,
      paddingBottom: node.paddingBottom ?? 0,
      paddingLeft: node.paddingLeft ?? 0,
      paddingRight: node.paddingRight ?? 0,
      itemSpacing: node.itemSpacing ?? 0,
      counterAxisSpacing: node.counterAxisSpacing ?? 0,
    },
    
    // Visual
    opacity: node.opacity ?? 1,
    cornerRadius: node.cornerRadius ?? 0,
    topLeftRadius: node.topLeftRadius,
    topRightRadius: node.topRightRadius,
    bottomLeftRadius: node.bottomLeftRadius,
    bottomRightRadius: node.bottomRightRadius,
    
    // Colors
    fills: (node.fills ?? [])
      .filter(f => f.visible !== false)
      .map(f => ({
        type: f.type,
        color: f.color ? figmaColorToCss(f.color) : null,
        opacity: f.opacity ?? f.color?.a ?? 1,
      })),
    
    strokes: (node.strokes ?? [])
      .filter(s => s.visible !== false)
      .map(s => ({
        type: s.type,
        color: s.color ? figmaColorToCss(s.color) : null,
        weight: node.strokeWeight ?? 1,
        align: node.strokeAlign ?? "INSIDE",
      })),
    
    // Effects (shadows, blurs)
    effects: (node.effects ?? [])
      .filter(e => e.visible !== false)
      .map(e => ({
        type: e.type,
        color: e.color ? figmaColorToCss(e.color) : null,
        offset: e.offset,
        radius: e.radius,
        spread: e.spread,
      })),
  };

  // Typography (for TEXT nodes)
  if (node.type === "TEXT" && node.style) {
    spec.typography = {
      fontFamily: node.style.fontFamily,
      fontPostScriptName: node.style.fontPostScriptName,
      fontSize: node.style.fontSize,
      fontWeight: node.style.fontWeight,
      lineHeight: node.style.lineHeightPercent
        ? `${node.style.lineHeightPercent}%`
        : node.style.lineHeightPx
          ? `${node.style.lineHeightPx}px`
          : "normal",
      letterSpacing: node.style.letterSpacing
        ? `${node.style.letterSpacing}px`
        : "0px",
      textAlignHorizontal: node.style.textAlignHorizontal ?? "LEFT",
      textAlignVertical: node.style.textAlignVertical ?? "TOP",
      paragraphSpacing: node.style.paragraphSpacing ?? 0,
      textCase: node.style.textCase ?? "ORIGINAL",
      textDecoration: node.style.textDecoration ?? "NONE",
    };
    spec.textContent = node.characters;
    // Store a normalized version for matching
    spec.textNormalized = node.characters?.replace(/\s+/g, " ").trim();
  }

  // Recurse into children
  if (node.children && node.children.length > 0) {
    spec.children = node.children
      .filter(child => child.visible !== false)
      .map(child => extractNodeSpec(child, path));
  }

  return spec;
}

/**
 * Flatten the tree into a lookup table keyed by text content (for matching)
 */
function buildTextIndex(node, index = {}) {
  if (node.textNormalized) {
    // Use text as key; if duplicate, store array
    if (!index[node.textNormalized]) {
      index[node.textNormalized] = [];
    }
    index[node.textNormalized].push({
      id: node.id,
      path: node.path,
      name: node.name,
      bounds: node.bounds,
      spacing: node.spacing,
      typography: node.typography,
      fills: node.fills,
      textContent: node.textContent,
    });
  }
  if (node.children) {
    for (const child of node.children) {
      buildTextIndex(child, index);
    }
  }
  return index;
}

/**
 * Collect all nodes that are measurable targets (not just grouping containers)
 */
function collectMeasurableNodes(node, list = []) {
  // Skip pure grouping containers with no visual properties
  const hasVisual =
    (node.fills && node.fills.length > 0) ||
    (node.strokes && node.strokes.length > 0) ||
    (node.effects && node.effects.length > 0) ||
    node.cornerRadius > 0 ||
    (node.spacing && Object.values(node.spacing).some(v => v > 0)) ||
    node.typography;

  if (hasVisual) {
    list.push(node);
  }

  if (node.children) {
    for (const child of node.children) {
      collectMeasurableNodes(child, list);
    }
  }
  return list;
}

// ======== MAIN ========
async function main() {
  const transport = new SSEClientTransport(new URL(FIGMA_MCP_URL));
  const client = new Client(
    { name: "figma-spec-extractor", version: "1.0" },
    { capabilities: {} }
  );

  try {
    await client.connect(transport);
    console.log(`🔗 Connected to Figma MCP at ${FIGMA_MCP_URL}`);

    console.log(`📐 Fetching design context for node ${NODE_ID}...`);
    const result = await client.callTool({
      name: "get_design_context",
      arguments: { nodeId: NODE_ID }
    });

    // The MCP returns a text block with the design context JSON
    const textBlock = result.content?.find(c => c.type === "text");
    if (!textBlock) {
      throw new Error("No text content found in MCP response");
    }

    // Parse the JSON from the text block
    let designData;
    try {
      // The text might be wrapped in markdown code blocks
      const jsonMatch = textBlock.text.match(/```json\n([\s\S]*?)\n```/) 
        || textBlock.text.match(/```\n([\s\S]*?)\n```/)
        || [null, textBlock.text];
      designData = JSON.parse(jsonMatch[1] || textBlock.text);
    } catch (e) {
      console.error("Failed to parse design context JSON:", e.message);
      console.error("Raw text (first 500 chars):", textBlock.text?.slice(0, 500));
      throw e;
    }

    // Extract root node from the design context
    const rootNode = designData.node || designData;
    console.log(`📁 Root node: ${rootNode.name} (${rootNode.type})`);

    // Build the spec
    const spec = extractNodeSpec(rootNode);
    const textIndex = buildTextIndex(spec);
    const measurableNodes = collectMeasurableNodes(spec);

    const output = {
      meta: {
        extractedAt: new Date().toISOString(),
        nodeId: NODE_ID,
        nodeName: rootNode.name,
        source: "figma-mcp-get_design_context",
      },
      spec,
      textIndex,
      stats: {
        totalNodes: measurableNodes.length,
        textNodes: Object.keys(textIndex).length,
        hasAutoLayout: measurableNodes.some(n => n.layoutMode && n.layoutMode !== "NONE"),
      },
    };

    ensureDir(OUT_PATH);
    fs.writeFileSync(OUT_PATH, JSON.stringify(output, null, 2));
    console.log(`✅ Spec saved to ${OUT_PATH}`);
    console.log(`   - ${output.stats.totalNodes} measurable nodes`);
    console.log(`   - ${output.stats.textNodes} text nodes indexed`);
    console.log(`   - Auto Layout: ${output.stats.hasAutoLayout ? "yes" : "no"}`);

  } finally {
    await client.close();
  }
}

main().catch(err => {
  console.error("❌ Error:", err.message);
  process.exit(1);
});
