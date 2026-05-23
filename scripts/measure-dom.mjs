#!/usr/bin/env node
/**
 * measure-dom.mjs
 * 
 * Open a local web page in Playwright and measure all computed styles.
 * This script extracts PRECISE NUMERICAL values from the DOM:
 *   - Dimensions (width, height)
 *   - Box model (padding, margin, border)
 *   - Typography (font-size, line-height, letter-spacing, font-weight)
 *   - Colors (color, background-color)
 *   - Layout (display, flex props, gap, position)
 *   - Visual (border-radius, box-shadow, opacity)
 * 
 * Outputs a JSON file structured identically to the Figma spec,
 * enabling direct numerical comparison without screenshots.
 * 
 * Usage:
 *   node scripts/measure-dom.mjs <page-url> [output-json-path]
 *   
 * Example:
 *   node scripts/measure-dom.mjs http://localhost:5173/#/home public/page-docs/home/dom-spec.json
 */
import { chromium } from "playwright";
import * as fs from "node:fs";
import { dirname } from "node:path";

// ======== CONFIG ========
const PAGE_URL = process.argv[2];
const OUT_PATH = process.argv[3] ?? "dom-spec.json";
const VIEWPORT = { width: 375, height: 734, deviceScaleFactor: 1 };

if (!PAGE_URL) {
  console.error("Usage: node measure-dom.mjs <page-url> [output-path]");
  console.error("  page-url: URL of the page to measure");
  console.error("  output-path: where to save the measured JSON");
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
 * Convert computed color to hex/rgba string for comparison with Figma
 */
function computedColorToCss(colorStr) {
  if (!colorStr || colorStr === "rgba(0, 0, 0, 0)") return null;
  
  // Already hex
  if (colorStr.startsWith("#")) return colorStr.toLowerCase();
  
  // rgb/rgba
  const rgb = colorStr.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const parts = rgb[1].split(",").map(s => s.trim());
    const [r, g, b] = parts.slice(0, 3).map(Number);
    const a = parts[3] ? parseFloat(parts[3]) : 1;
    if (a >= 1) {
      return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
    }
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
  }
  
  return colorStr;
}

/**
 * Extract px value from computed style string (e.g., "16px" → 16)
 */
function px(value) {
  if (!value || value === "auto" || value === "normal" || value === "none") return 0;
  const match = String(value).match(/^([\d.]+)px$/);
  return match ? parseFloat(match[1]) : 0;
}

/**
 * Parse line-height (could be "20px", "1.5", or "normal")
 */
function parseLineHeight(value, fontSize) {
  if (!value || value === "normal") return fontSize * 1.2; // default
  if (value.includes("px")) return px(value);
  // Unitless multiplier
  const num = parseFloat(value);
  return num > 0 ? num * fontSize : fontSize * 1.2;
}

/**
 * Parse letter-spacing (could be "0.5px", "normal")
 */
function parseLetterSpacing(value) {
  if (!value || value === "normal") return 0;
  return px(value);
}

/**
 * Parse font-weight string to number
 */
function parseFontWeight(value) {
  const map = {
    normal: 400, bold: 700, lighter: 300, bolder: 600,
  };
  return map[value] || parseInt(value, 10) || 400;
}

/**
 * Extract shadow values from box-shadow string
 * Supports: "2px 4px 8px rgba(0,0,0,0.2)" or "none"
 */
function parseBoxShadow(value) {
  if (!value || value === "none") return [];
  
  const shadows = [];
  // Split multiple shadows by comma not inside parens
  const parts = value.split(/,(?![^()]*\))/);
  
  for (const part of parts) {
    const trimmed = part.trim();
    const match = trimmed.match(
      /^(inset\s+)?(-?\d+px)\s+(-?\d+px)\s+(-?\d+px)?\s*(-?\d+px)?\s*(.+)?$/i
    );
    if (match) {
      shadows.push({
        inset: !!match[1],
        offsetX: px(match[2]),
        offsetY: px(match[3]),
        blurRadius: px(match[4]) || 0,
        spreadRadius: px(match[5]) || 0,
        color: computedColorToCss(match[6]?.trim()) || "rgba(0,0,0,0.2)",
      });
    }
  }
  return shadows;
}

/**
 * Extract all four border-radius values
 */
function parseBorderRadius(value) {
  const parts = value.split(/\s+/).map(px);
  return {
    topLeft: parts[0] || 0,
    topRight: (parts[1] ?? parts[0]) || 0,
    bottomRight: (parts[2] ?? parts[0]) || 0,
    bottomLeft: (parts[3] ?? parts[1] ?? parts[0]) || 0,
  };
}

/**
 * Parse flex gap from computed style (some browsers return gap, some columnGap/rowGap)
 */
function parseGap(style) {
  const gap = style.gap || style.columnGap;
  return px(gap);
}

/**
 * Walk the DOM tree and measure every element.
 * Returns an array of measured nodes with paths.
 * All helpers inlined because this function is serialized to browser via page.evaluate().
 */
function measureDOMTree() {
  const results = [];
  
  // Inline helpers (must be inside for serialization to browser)
  function px(value) {
    if (!value || value === "auto" || value === "normal" || value === "none") return 0;
    const match = String(value).match(/^([\d.]+)px$/);
    return match ? parseFloat(match[1]) : 0;
  }
  function parseLineHeight(v, fs) {
    if (!v || v === "normal") return fs * 1.2;
    if (v.includes("px")) return px(v);
    const num = parseFloat(v);
    return num > 0 ? num * fs : fs * 1.2;
  }
  function parseLetterSpacing(v) {
    if (!v || v === "normal") return 0;
    return px(v);
  }
  function parseFontWeight(v) {
    const map = { normal: 400, bold: 700, lighter: 300, bolder: 600 };
    return map[v] || parseInt(v, 10) || 400;
  }
  function parseBoxShadow(value) {
    if (!value || value === "none") return [];
    const shadows = [];
    const parts = value.split(/,(?![^()]*\))/);
    for (const part of parts) {
      const m = part.trim().match(/^(inset\s+)?(-?\d+px)\s+(-?\d+px)\s+(-?\d+px)?\s*(-?\d+px)?\s*(.+)?$/i);
      if (m) shadows.push({ inset: !!m[1], offsetX: px(m[2]), offsetY: px(m[3]), blurRadius: px(m[4]) || 0, spreadRadius: px(m[5]) || 0, color: computedColorToCss(m[6]?.trim()) || "rgba(0,0,0,0.2)" });
    }
    return shadows;
  }
  function parseBorderRadius(value) {
    const parts = value.split(/\s+/).map(px);
    return { topLeft: parts[0] || 0, topRight: (parts[1] ?? parts[0]) || 0, bottomRight: (parts[2] ?? parts[0]) || 0, bottomLeft: (parts[3] ?? parts[1] ?? parts[0]) || 0 };
  }
  function parseGap(style) {
    return px(style.gap || style.columnGap);
  }
  function computedColorToCss(colorStr) {
    if (!colorStr || colorStr === "rgba(0, 0, 0, 0)") return null;
    if (colorStr.startsWith("#")) return colorStr.toLowerCase();
    const rgb = colorStr.match(/rgba?\(([^)]+)\)/);
    if (rgb) {
      const parts = rgb[1].split(",").map(s => s.trim());
      const [r, g, b] = parts.slice(0, 3).map(Number);
      const a = parts[3] ? parseFloat(parts[3]) : 1;
      return a >= 1 ? `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}` : `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
    }
    return colorStr;
  }
  
  function walk(node, path = "") {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.tagName === "SCRIPT" || node.tagName === "STYLE" || node.tagName === "HEAD") return;
    
    const style = window.getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    const text = node.textContent?.replace(/\s+/g, " ").trim() ?? "";
    
    const isVisible = style.display !== "none" && style.visibility !== "hidden";
    const hasSize = rect.width > 0 && rect.height > 0;
    
    if (isVisible && hasSize) {
      const name = node.getAttribute("data-figma-name") 
        || node.getAttribute("data-testid") 
        || node.className?.toString()?.split(" ")?.[0] 
        || node.tagName.toLowerCase();
      
      const nodePath = path ? `${path}/${name}` : name;
      
      const measured = {
        tag: node.tagName.toLowerCase(),
        name,
        path: nodePath,
        dataFigmaId: node.getAttribute("data-figma-id") || null,
        dataTestId: node.getAttribute("data-testid") || null,
        className: node.className?.toString() || null,
        id: node.id || null,
        textContent: text.length > 0 ? text : null,
        textNormalized: text.length > 0 ? text.slice(0, 100) : null,
        bounds: {
          x: Math.round(rect.x),
          y: Math.round(rect.y + window.scrollY),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
        spacing: {
          paddingTop: px(style.paddingTop),
          paddingBottom: px(style.paddingBottom),
          paddingLeft: px(style.paddingLeft),
          paddingRight: px(style.paddingRight),
          marginTop: px(style.marginTop),
          marginBottom: px(style.marginBottom),
          marginLeft: px(style.marginLeft),
          marginRight: px(style.marginRight),
          borderTop: px(style.borderTopWidth),
          borderBottom: px(style.borderBottomWidth),
          borderLeft: px(style.borderLeftWidth),
          borderRight: px(style.borderRightWidth),
        },
        layout: {
          display: style.display,
          position: style.position,
          flexDirection: style.flexDirection,
          justifyContent: style.justifyContent,
          alignItems: style.alignItems,
          gap: parseGap(style),
          flexGrow: parseFloat(style.flexGrow) || 0,
          flexShrink: parseFloat(style.flexShrink) || 1,
        },
        typography: text.length > 0 ? {
          fontFamily: style.fontFamily?.split(",")?.[0]?.replace(/['"]/g, "") || null,
          fontSize: px(style.fontSize),
          fontWeight: parseFontWeight(style.fontWeight),
          lineHeight: parseLineHeight(style.lineHeight, px(style.fontSize)),
          letterSpacing: parseLetterSpacing(style.letterSpacing),
          textAlign: style.textAlign,
          color: computedColorToCss(style.color),
        } : null,
        visual: {
          opacity: parseFloat(style.opacity) || 1,
          borderRadius: parseBorderRadius(style.borderRadius),
          backgroundColor: computedColorToCss(style.backgroundColor),
          boxShadow: parseBoxShadow(style.boxShadow),
        },
      };
      
      results.push(measured);
      for (const child of node.children) {
        walk(child, nodePath);
      }
    }
  }
  
  walk(document.body);
  return results;
}

/**
 * Build a text-content index for matching against Figma nodes
 */
function buildDOMTextIndex(nodes) {
  const index = {};
  for (const node of nodes) {
    if (node.textNormalized) {
      if (!index[node.textNormalized]) {
        index[node.textNormalized] = [];
      }
      index[node.textNormalized].push({
        path: node.path,
        name: node.name,
        bounds: node.bounds,
        spacing: node.spacing,
        typography: node.typography,
        visual: node.visual,
      });
    }
  }
  return index;
}

// ======== MAIN ========
async function main() {
  console.log(`🌐 Launching browser for ${PAGE_URL}...`);
  
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: VIEWPORT });
  
  try {
    await page.goto(PAGE_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(500); // let styles settle
    
    console.log("📏 Measuring DOM elements...");
    const nodes = await page.evaluate(measureDOMTree);
    const textIndex = buildDOMTextIndex(nodes);
    
    const output = {
      meta: {
        measuredAt: new Date().toISOString(),
        url: PAGE_URL,
        viewport: VIEWPORT,
        userAgent: await page.evaluate(() => navigator.userAgent),
      },
      nodes,
      textIndex,
      stats: {
        totalNodes: nodes.length,
        textNodes: Object.keys(textIndex).length,
        hasFlex: nodes.some(n => n.layout?.display?.includes("flex")),
      },
    };
    
    ensureDir(OUT_PATH);
    fs.writeFileSync(OUT_PATH, JSON.stringify(output, null, 2));
    
    console.log(`✅ DOM spec saved to ${OUT_PATH}`);
    console.log(`   - ${output.stats.totalNodes} measured nodes`);
    console.log(`   - ${output.stats.textNodes} text nodes indexed`);
    console.log(`   - Flex layout: ${output.stats.hasFlex ? "yes" : "no"}`);
    
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error("❌ Error:", err.message);
  process.exit(1);
});
