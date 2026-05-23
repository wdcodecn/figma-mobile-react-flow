#!/usr/bin/env node
/**
 * compare-spec.mjs
 * 
 * Compare Figma design specifications against DOM implementation measurements.
 * This is the core of the PURE DATA comparison approach — no screenshots needed.
 * 
 * The script reads two JSON files:
 *   - figma-spec.json (from extract-figma-spec.mjs)
 *   - dom-spec.json (from measure-dom.mjs)
 * 
 * It then:
 *   1. Maps Figma nodes to DOM elements (by data-figma-id, text content, or size)
 *   2. Compares numerical properties (width, padding, fontSize, colors, etc.)
 *   3. Generates a structured report showing every discrepancy
 * 
 * Output:
 *   - JSON diff for programmatic use
 *   - HTML report for human review (with color-coded pass/fail)
 *   - Markdown summary for PR comments
 * 
 * Usage:
 *   node scripts/compare-spec.mjs <figma-spec.json> <dom-spec.json> [output-dir]
 * 
 * Example:
 *   node scripts/compare-spec.mjs 
 *     public/page-docs/home/figma-spec.json 
 *     public/page-docs/home/dom-spec.json 
 *     public/page-docs/home/
 */
import * as fs from "node:fs";
import { dirname, basename, join } from "node:path";

// ======== CONFIG ========
const FIGMA_SPEC_PATH = process.argv[2];
const DOM_SPEC_PATH = process.argv[3];
const OUT_DIR = process.argv[4] ?? dirname(FIGMA_SPEC_PATH ?? ".");

// Tolerance thresholds for what counts as a "match"
const TOLERANCE = {
  px: 1,           // position/dimension: ±1px
  padding: 1,      // padding: ±1px
  fontSize: 0.5,   // font size: ±0.5px
  lineHeight: 2,   // line height: ±2px
  letterSpacing: 0.5,
  opacity: 0.05,   // opacity: ±0.05
  color: "hex",    // color: exact hex match (no tolerance)
  percent: 0.02,   // percentage-based values: ±2%
};

if (!FIGMA_SPEC_PATH || !DOM_SPEC_PATH) {
  console.error("Usage: node compare-spec.mjs <figma-spec.json> <dom-spec.json> [output-dir]");
  process.exit(1);
}

// ======== COLOR UTILS ========
/**
 * Convert any color string to RGBA object for comparison
 */
function parseColor(colorStr) {
  if (!colorStr) return null;
  
  // Hex (#fff, #ffffff, #ffffffff)
  const hex = colorStr.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    const val = hex[1];
    if (val.length === 3) {
      return {
        r: parseInt(val[0] + val[0], 16),
        g: parseInt(val[1] + val[1], 16),
        b: parseInt(val[2] + val[2], 16),
        a: 1,
      };
    }
    if (val.length === 6) {
      return {
        r: parseInt(val.slice(0, 2), 16),
        g: parseInt(val.slice(2, 4), 16),
        b: parseInt(val.slice(4, 6), 16),
        a: 1,
      };
    }
    if (val.length === 8) {
      return {
        r: parseInt(val.slice(0, 2), 16),
        g: parseInt(val.slice(2, 4), 16),
        b: parseInt(val.slice(4, 6), 16),
        a: parseInt(val.slice(6, 8), 16) / 255,
      };
    }
  }
  
  // rgb/rgba
  const rgb = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (rgb) {
    return {
      r: parseInt(rgb[1]),
      g: parseInt(rgb[2]),
      b: parseInt(rgb[3]),
      a: rgb[4] ? parseFloat(rgb[4]) : 1,
    };
  }
  
  return null;
}

/**
 * Compare two colors, return distance metric
 */
function colorDistance(c1, c2) {
  if (!c1 || !c2) return Infinity;
  const dr = c1.r - c2.r;
  const dg = c1.g - c2.g;
  const db = c1.b - c2.b;
  const da = (c1.a - c2.a) * 255;
  return Math.sqrt(dr * dr + dg * dg + db * db + da * da);
}

function colorsEqual(c1, c2, tolerance = 5) {
  return colorDistance(parseColor(c1), parseColor(c2)) <= tolerance;
}

// ======== MAPPING ========
/**
 * Build a flat lookup of Figma nodes by ID
 */
function flattenFigmaNodes(node, map = new Map()) {
  map.set(node.id, node);
  if (node.children) {
    for (const child of node.children) {
      flattenFigmaNodes(child, map);
    }
  }
  return map;
}

/**
 * Map Figma nodes to DOM elements using multiple strategies
 */
function buildMapping(figmaSpec, domSpec) {
  const figmaById = flattenFigmaNodes(figmaSpec.spec);
  const domNodes = domSpec.nodes;
  const mapping = []; // { figmaNode, domNode, strategy, confidence }
  const usedDomPaths = new Set();
  
  // Strategy 1: data-figma-id (most precise, if developer annotated DOM)
  for (const domNode of domNodes) {
    if (domNode.dataFigmaId && figmaById.has(domNode.dataFigmaId)) {
      mapping.push({
        figmaNode: figmaById.get(domNode.dataFigmaId),
        domNode,
        strategy: "data-figma-id",
        confidence: 1.0,
      });
      usedDomPaths.add(domNode.path);
    }
  }
  
  // Strategy 2: Text content matching
  const figmaTextIndex = figmaSpec.textIndex;
  for (const domNode of domNodes) {
    if (usedDomPaths.has(domNode.path)) continue;
    if (!domNode.textNormalized) continue;
    
    const text = domNode.textNormalized;
    if (figmaTextIndex[text] && figmaTextIndex[text].length === 1) {
      // Unique text match
      const figmaNode = figmaTextIndex[text][0];
      mapping.push({
        figmaNode,
        domNode,
        strategy: "text-unique",
        confidence: 0.9,
      });
      usedDomPaths.add(domNode.path);
    } else if (figmaTextIndex[text]) {
      // Multiple candidates — use size to disambiguate
      const candidates = figmaTextIndex[text];
      let bestMatch = null;
      let bestScore = Infinity;
      
      for (const candidate of candidates) {
        const sizeDiff = Math.abs(candidate.bounds.width - domNode.bounds.width)
          + Math.abs(candidate.bounds.height - domNode.bounds.height);
        if (sizeDiff < bestScore) {
          bestScore = sizeDiff;
          bestMatch = candidate;
        }
      }
      
      if (bestMatch && bestScore < 20) { // within 20px total size diff
        mapping.push({
          figmaNode: bestMatch,
          domNode,
          strategy: "text+size",
          confidence: 0.8,
        });
        usedDomPaths.add(domNode.path);
      }
    }
  }
  
  // Strategy 3: Name/path heuristic (for containers without text)
  for (const domNode of domNodes) {
    if (usedDomPaths.has(domNode.path)) continue;
    if (domNode.textNormalized) continue; // already handled above
    
    // Find Figma node with matching name
    for (const [id, figmaNode] of figmaById) {
      if (figmaNode.textNormalized) continue; // skip text nodes
      
      const nameMatch = figmaNode.name.toLowerCase().replace(/\s+/g, "-") === domNode.name.toLowerCase();
      const sizeMatch = figmaNode.bounds && Math.abs(figmaNode.bounds.width - domNode.bounds.width) < 5;
      
      if (nameMatch && sizeMatch) {
        mapping.push({
          figmaNode,
          domNode,
          strategy: "name+size",
          confidence: 0.6,
        });
        usedDomPaths.add(domNode.path);
        break;
      }
    }
  }
  
  return mapping;
}

// ======== COMPARISON ========
function compareValue(name, expected, actual, tolerance, unit = "px") {
  const diff = Math.abs(expected - actual);
  const pass = diff <= tolerance;
  return {
    property: name,
    expected: `${expected}${unit}`,
    actual: `${actual}${unit}`,
    diff: `${diff}${unit}`,
    tolerance: `${tolerance}${unit}`,
    pass,
  };
}

function compareColor(name, expected, actual) {
  const pass = colorsEqual(expected, actual);
  return {
    property: name,
    expected,
    actual,
    diff: pass ? "none" : `${Math.round(colorDistance(parseColor(expected), parseColor(actual)))} units`,
    tolerance: "5 units",
    pass,
  };
}

function compareNode(figmaNode, domNode) {
  const diffs = [];
  
  // 1. Bounds
  if (figmaNode.bounds && domNode.bounds) {
    diffs.push(compareValue("width", figmaNode.bounds.width, domNode.bounds.width, TOLERANCE.px));
    diffs.push(compareValue("height", figmaNode.bounds.height, domNode.bounds.height, TOLERANCE.px));
  }
  
  // 2. Spacing (padding)
  if (figmaNode.spacing) {
    // Only compare padding if figma has non-zero padding (auto layout container)
    if (figmaNode.spacing.paddingTop > 0 || figmaNode.spacing.paddingBottom > 0) {
      diffs.push(compareValue("paddingTop", figmaNode.spacing.paddingTop, domNode.spacing.paddingTop, TOLERANCE.padding));
      diffs.push(compareValue("paddingBottom", figmaNode.spacing.paddingBottom, domNode.spacing.paddingBottom, TOLERANCE.padding));
    }
    if (figmaNode.spacing.paddingLeft > 0 || figmaNode.spacing.paddingRight > 0) {
      diffs.push(compareValue("paddingLeft", figmaNode.spacing.paddingLeft, domNode.spacing.paddingLeft, TOLERANCE.padding));
      diffs.push(compareValue("paddingRight", figmaNode.spacing.paddingRight, domNode.spacing.paddingRight, TOLERANCE.padding));
    }
    
    // Gap / itemSpacing
    if (figmaNode.spacing.itemSpacing > 0) {
      diffs.push(compareValue("gap", figmaNode.spacing.itemSpacing, domNode.layout.gap, TOLERANCE.px));
    }
  }
  
  // 3. Typography
  if (figmaNode.typography && domNode.typography) {
    diffs.push(compareValue("fontSize", figmaNode.typography.fontSize, domNode.typography.fontSize, TOLERANCE.fontSize));
    diffs.push(compareValue("fontWeight", figmaNode.typography.fontWeight, domNode.typography.fontWeight, 100));
    
    // Line height (figma might be in px or percent)
    const figmaLH = typeof figmaNode.typography.lineHeight === "string" 
      ? parseFloat(figmaNode.typography.lineHeight) 
      : figmaNode.typography.lineHeight;
    if (figmaLH > 0) {
      diffs.push(compareValue("lineHeight", figmaLH, domNode.typography.lineHeight, TOLERANCE.lineHeight));
    }
    
    // Letter spacing
    const figmaLS = parseFloat(figmaNode.typography.letterSpacing) || 0;
    diffs.push(compareValue("letterSpacing", figmaLS, domNode.typography.letterSpacing, TOLERANCE.letterSpacing));
    
    // Text color
    const figmaTextColor = figmaNode.fills?.find(f => f.type === "SOLID")?.color;
    if (figmaTextColor && domNode.typography.color) {
      diffs.push(compareColor("textColor", figmaTextColor, domNode.typography.color));
    }
  }
  
  // 4. Visual properties
  if (figmaNode.visual || domNode.visual) {
    // Opacity
    diffs.push(compareValue("opacity", figmaNode.opacity ?? 1, domNode.visual.opacity, TOLERANCE.opacity, ""));
    
    // Corner radius
    if (figmaNode.cornerRadius !== undefined || figmaNode.topLeftRadius !== undefined) {
      const figmaRadius = figmaNode.cornerRadius ?? figmaNode.topLeftRadius ?? 0;
      const domRadius = domNode.visual.borderRadius?.topLeft ?? 0;
      diffs.push(compareValue("borderRadius", figmaRadius, domRadius, TOLERANCE.px));
    }
    
    // Background color
    const figmaBg = figmaNode.fills?.find(f => f.type === "SOLID")?.color;
    const domBg = domNode.visual.backgroundColor;
    if (figmaBg && domBg) {
      diffs.push(compareColor("backgroundColor", figmaBg, domBg));
    }
    
    // Shadow
    const figmaShadow = figmaNode.effects?.find(e => e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW");
    const domShadow = domNode.visual.boxShadow?.[0];
    if (figmaShadow) {
      diffs.push({
        property: "boxShadow",
        expected: `offset(${figmaShadow.offset?.x ?? 0}, ${figmaShadow.offset?.y ?? 0}) blur(${figmaShadow.radius})`,
        actual: domShadow 
          ? `offset(${domShadow.offsetX}, ${domShadow.offsetY}) blur(${domShadow.blurRadius})` 
          : "none",
        diff: domShadow ? "present" : "missing",
        tolerance: "presence",
        pass: !!domShadow,
      });
    }
  }
  
  return diffs;
}

// ======== REPORTING ========
function generateHTMLReport(results, figmaMeta, domMeta) {
  const { summary, matched, unmatchedFigma, unmatchedDOM } = results;
  
  const totalProps = matched.reduce((sum, m) => sum + m.diffs.length, 0);
  const passProps = matched.reduce((sum, m) => sum + m.diffs.filter(d => d.pass).length, 0);
  
  const rows = matched.flatMap(m => {
    return m.diffs.map(diff => {
      const status = diff.pass 
        ? `<span style="color:#22c55e;font-weight:600">PASS</span>` 
        : `<span style="color:#ef4444;font-weight:600">FAIL</span>`;
      return `
        <tr>
          <td>${m.figmaName}</td>
          <td>${m.domPath}</td>
          <td>${diff.property}</td>
          <td>${diff.expected}</td>
          <td>${diff.actual}</td>
          <td>${diff.diff}</td>
          <td>${status}</td>
        </tr>
      `;
    });
  }).join("");
  
  const unmatchedFigmaRows = unmatchedFigma.map(n => `
    <tr><td>${n.name}</td><td colspan="6" style="color:#f59e0b">No matching DOM element found</td></tr>
  `).join("");
  
  const unmatchedDOMRows = unmatchedDOM.map(n => `
    <tr><td colspan="2"></td><td colspan="5" style="color:#f59e0b">${n.path} — No matching Figma node</td></tr>
  `).join("");
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Figma vs Code — Structural Comparison Report</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 0; padding: 40px; background: #0a0a0a; color: #e5e5e5; line-height: 1.6; }
  h1 { font-size: 28px; margin-bottom: 8px; color: #fff; }
  .subtitle { color: #888; margin-bottom: 32px; }
  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; margin-bottom: 32px; }
  .card { background: #1a1a1a; border: 1px solid #2a2a2a; border-radius: 12px; padding: 20px; }
  .card h3 { margin: 0 0 8px; font-size: 14px; color: #888; text-transform: uppercase; letter-spacing: 0.5px; }
  .card .value { font-size: 32px; font-weight: 700; color: #fff; }
  .card .value.pass { color: #22c55e; }
  .card .value.fail { color: #ef4444; }
  .card .value.warn { color: #f59e0b; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; padding: 12px; color: #888; font-weight: 500; border-bottom: 2px solid #2a2a2a; position: sticky; top: 0; background: #0a0a0a; }
  td { padding: 10px 12px; border-bottom: 1px solid #1a1a1a; }
  tr:hover td { background: #111; }
  .section { margin-top: 40px; }
  .section h2 { font-size: 18px; color: #fff; margin-bottom: 16px; }
  .meta { display: flex; gap: 40px; color: #666; font-size: 12px; margin-bottom: 24px; }
</style>
</head>
<body>
  <h1>Figma vs Code — Structural Comparison</h1>
  <div class="subtitle">Pure data comparison. No screenshots.</div>
  
  <div class="meta">
    <div>Figma: ${figmaMeta.nodeName} (${figmaMeta.nodeId})</div>
    <div>Code: ${domMeta.url}</div>
    <div>Viewport: ${domMeta.viewport.width}×${domMeta.viewport.height}</div>
    <div>Generated: ${new Date().toLocaleString()}</div>
  </div>
  
  <div class="summary">
    <div class="card">
      <h3>Matched Elements</h3>
      <div class="value">${summary.matched}</div>
    </div>
    <div class="card">
      <h3>Properties Checked</h3>
      <div class="value">${totalProps}</div>
    </div>
    <div class="card">
      <h3>Passing</h3>
      <div class="value pass">${passProps}</div>
    </div>
    <div class="card">
      <h3>Failing</h3>
      <div class="value fail">${totalProps - passProps}</div>
    </div>
    <div class="card">
      <h3>Unmatched Figma</h3>
      <div class="value warn">${summary.unmatchedFigma}</div>
    </div>
    <div class="card">
      <h3>Unmatched DOM</h3>
      <div class="value warn">${summary.unmatchedDOM}</div>
    </div>
  </div>
  
  <div class="section">
    <h2>Property Comparison</h2>
    <table>
      <thead>
        <tr>
          <th>Figma Node</th>
          <th>DOM Path</th>
          <th>Property</th>
          <th>Expected (Figma)</th>
          <th>Actual (DOM)</th>
          <th>Diff</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
        ${unmatchedFigmaRows}
        ${unmatchedDOMRows}
      </tbody>
    </table>
  </div>
</body>
</html>`;
}

function generateMarkdownReport(results) {
  const { summary, matched } = results;
  const totalProps = matched.reduce((sum, m) => sum + m.diffs.length, 0);
  const failProps = matched.reduce((sum, m) => sum + m.diffs.filter(d => !d.pass).length, 0);
  
  let md = `# Figma vs Code — Structural Comparison Report\n\n`;
  md += `| Metric | Count |\n|--------|-------|\n`;
  md += `| Matched Elements | ${summary.matched} |\n`;
  md += `| Properties Checked | ${totalProps} |\n`;
  md += `| Passing | ${totalProps - failProps} |\n`;
  md += `| Failing | ${failProps} |\n`;
  md += `| Unmatched Figma | ${summary.unmatchedFigma} |\n`;
  md += `| Unmatched DOM | ${summary.unmatchedDOM} |\n\n`;
  
  if (failProps > 0) {
    md += `## Failing Properties\n\n`;
    md += `| Figma Node | DOM Path | Property | Expected | Actual | Diff |\n`;
    md += `|------------|----------|----------|----------|--------|------|\n`;
    
    for (const m of matched) {
      for (const diff of m.diffs) {
        if (!diff.pass) {
          md += `| ${m.figmaName} | ${m.domPath} | ${diff.property} | ${diff.expected} | ${diff.actual} | ${diff.diff} |\n`;
        }
      }
    }
  }
  
  return md;
}

// ======== MAIN ========
function main() {
  console.log(`📂 Loading Figma spec: ${FIGMA_SPEC_PATH}`);
  const figmaSpec = JSON.parse(fs.readFileSync(FIGMA_SPEC_PATH, "utf-8"));
  
  console.log(`📂 Loading DOM spec: ${DOM_SPEC_PATH}`);
  const domSpec = JSON.parse(fs.readFileSync(DOM_SPEC_PATH, "utf-8"));
  
  console.log("🔗 Building element mappings...");
  const mapping = buildMapping(figmaSpec, domSpec);
  console.log(`   Found ${mapping.length} matched elements`);
  
  console.log("🔍 Comparing properties...");
  const matched = mapping.map(m => {
    const diffs = compareNode(m.figmaNode, m.domNode);
    return {
      figmaId: m.figmaNode.id,
      figmaName: m.figmaNode.name,
      domPath: m.domNode.path,
      strategy: m.strategy,
      confidence: m.confidence,
      diffs,
    };
  });
  
  // Find unmatched
  const figmaById = flattenFigmaNodes(figmaSpec.spec);
  const matchedFigmaIds = new Set(mapping.map(m => m.figmaNode.id));
  const unmatchedFigma = Array.from(figmaById.values())
    .filter(n => !matchedFigmaIds.has(n.id) && n.bounds);
  
  const usedDomPaths = new Set(mapping.map(m => m.domNode.path));
  const unmatchedDOM = domSpec.nodes.filter(n => !usedDomPaths.has(n.path));
  
  const summary = {
    matched: mapping.length,
    unmatchedFigma: unmatchedFigma.length,
    unmatchedDOM: unmatchedDOM.length,
  };
  
  const results = { summary, matched, unmatchedFigma, unmatchedDOM };
  
  // Write outputs
  const baseName = basename(FIGMA_SPEC_PATH, ".json").replace("-spec", "");
  
  fs.mkdirSync(OUT_DIR, { recursive: true });
  
  // JSON diff
  const jsonPath = join(OUT_DIR, `${baseName}-comparison.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(results, null, 2));
  console.log(`✅ JSON diff: ${jsonPath}`);
  
  // HTML report
  const htmlPath = join(OUT_DIR, `${baseName}-comparison.html`);
  fs.writeFileSync(htmlPath, generateHTMLReport(results, figmaSpec.meta, domSpec.meta));
  console.log(`✅ HTML report: ${htmlPath}`);
  
  // Markdown summary
  const mdPath = join(OUT_DIR, `${baseName}-comparison.md`);
  fs.writeFileSync(mdPath, generateMarkdownReport(results));
  console.log(`✅ Markdown summary: ${mdPath}`);
  
  // Print summary
  const totalProps = matched.reduce((sum, m) => sum + m.diffs.length, 0);
  const failProps = matched.reduce((sum, m) => sum + m.diffs.filter(d => !d.pass).length, 0);
  
  console.log("\n📊 Summary:");
  console.log(`   Matched elements: ${summary.matched}`);
  console.log(`   Properties checked: ${totalProps}`);
  console.log(`   Passing: ${totalProps - failProps} ✅`);
  console.log(`   Failing: ${failProps} ${failProps > 0 ? "❌" : "✅"}`);
  console.log(`   Unmatched Figma: ${summary.unmatchedFigma}`);
  console.log(`   Unmatched DOM: ${summary.unmatchedDOM}`);
  
  if (failProps > 0) {
    console.log("\n❌ Top failures:");
    const failures = matched.flatMap(m => 
      m.diffs.filter(d => !d.pass).map(d => ({
        node: m.figmaName,
        property: d.property,
        expected: d.expected,
        actual: d.actual,
      }))
    ).slice(0, 10);
    
    for (const f of failures) {
      console.log(`   ${f.node}.${f.property}: expected ${f.expected}, got ${f.actual}`);
    }
  }
  
  process.exit(failProps > 0 ? 1 : 0);
}

main();
