#!/usr/bin/env node
/**
 * Accessibility contrast checker for NV Cyclothon hero and header sections.
 *
 * Validates WCAG 2.1 contrast ratios for every foreground/background
 * color pair used in the hero and header across dark and light themes.
 *
 * Usage:  node scripts/a11y-contrast-check.js
 *
 * Exit 0 = all pairs pass.  Exit 1 = at least one failure.
 */

/* ---------- Color utilities ---------- */

/** Parse a hex string (#rgb or #rrggbb) into [r, g, b] 0-255. */
function hexToRgb(hex) {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Relative luminance per WCAG 2.1 (https://www.w3.org/TR/WCAG21/#dfn-relative-luminance). */
function luminance([r, g, b]) {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

/** Contrast ratio between two hex colors (returns number >= 1). */
function contrastRatio(hex1, hex2) {
  const l1 = luminance(hexToRgb(hex1));
  const l2 = luminance(hexToRgb(hex2));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/* ---------- WCAG thresholds ---------- */
const AA_NORMAL = 4.5;   // Normal text (< 18pt / < 14pt bold)
const AA_LARGE = 3.0;    // Large text (>= 18pt or >= 14pt bold)
const AAA_NORMAL = 7.0;  // Enhanced contrast

/* ---------- Color pairs to validate ---------- */

const DARK_BG = "#071313";   // Dark-mode background / header / overlay
const LIGHT_BG = "#f4f1e9";  // Light-mode background / header / overlay

const pairs = [
  // ── Hero Section (Dark Theme) ──
  { fg: "#ffffff", bg: DARK_BG, size: "large",  label: "Hero Dark: heading white on dark bg" },
  { fg: "#ffffff", bg: DARK_BG, size: "normal", label: "Hero Dark: body white on dark bg" },
  { fg: "#d9ff38", bg: DARK_BG, size: "large",  label: "Hero Dark: lime accent on dark bg" },
  { fg: "#d9ff38", bg: DARK_BG, size: "normal", label: "Hero Dark: lime label on dark bg" },
  { fg: "#ff5f3d", bg: DARK_BG, size: "large",  label: "Hero Dark: coral accent on dark bg" },
  { fg: "#071313", bg: "#d9ff38", size: "normal", label: "Hero Dark: CTA dark text on lime bg" },

  // ── Hero Section (Light Theme) ──
  { fg: "#071313", bg: LIGHT_BG, size: "large",  label: "Hero Light: heading dark on light bg" },
  { fg: "#1e2d2f", bg: LIGHT_BG, size: "normal", label: "Hero Light: body text on light bg" },
  { fg: "#1a6b1a", bg: LIGHT_BG, size: "large",  label: "Hero Light: green accent on light bg" },
  { fg: "#1a6b1a", bg: LIGHT_BG, size: "normal", label: "Hero Light: green label on light bg" },
  { fg: "#c0392b", bg: LIGHT_BG, size: "large",  label: "Hero Light: coral accent on light bg" },
  { fg: "#ffffff", bg: "#1a6b1a", size: "normal", label: "Hero Light: CTA white text on green bg" },
  { fg: "#071313", bg: "#ffffff", size: "normal", label: "Hero Light: secondary CTA on white bg" },

  // ── Header Section (Dark Theme) ──
  { fg: "#ffffff", bg: "#0b1324", size: "normal", label: "Header Dark: nav links on dark header" },
  { fg: "#d9ff38", bg: "#0b1324", size: "normal", label: "Header Dark: active nav link on dark header" },
  { fg: "#ffffff", bg: "#0067b8", size: "normal", label: "Header Dark: register CTA on blue bg" },
  { fg: "#ffffff", bg: "#0b1324", size: "normal", label: "Header Dark: theme toggle icon on dark header" },

  // ── Header Section (Light Theme) ──
  { fg: "#14213d", bg: "#ffffff", size: "normal", label: "Header Light: nav links on light header" },
  { fg: "#0067b8", bg: "#ffffff", size: "normal", label: "Header Light: active nav link on light header" },
  { fg: "#ffffff", bg: "#0067b8", size: "normal", label: "Header Light: register CTA on blue bg" },
  { fg: "#14213d", bg: "#ffffff", size: "normal", label: "Header Light: theme toggle icon on light header" },
  { fg: "#ffffff", bg: "#0b1324", size: "normal", label: "Header Light: logo white lines on dark badge" },
];

/* ---------- Run checks ---------- */

let failures = 0;
let passes = 0;

console.log("\n🎨  WCAG 2.1 Contrast Ratio Check — Hero & Header Sections\n");
console.log("─".repeat(78));
console.log(
  "  Status".padEnd(10) +
  "Ratio".padEnd(10) +
  "Required".padEnd(12) +
  "Level".padEnd(8) +
  "Label"
);
console.log("─".repeat(78));

for (const { fg, bg, size, label } of pairs) {
  const ratio = contrastRatio(fg, bg);
  const threshold = size === "large" ? AA_LARGE : AA_NORMAL;
  const level = ratio >= AAA_NORMAL ? "AAA" : ratio >= threshold ? "AA" : "FAIL";
  const passed = ratio >= threshold;

  if (passed) {
    passes++;
  } else {
    failures++;
  }

  const status = passed ? "  ✅" : "  ❌";
  const ratioStr = ratio.toFixed(2) + ":1";
  const reqStr = threshold.toFixed(1) + ":1";

  console.log(
    status.padEnd(10) +
    ratioStr.padEnd(10) +
    reqStr.padEnd(12) +
    level.padEnd(8) +
    label
  );
}

console.log("─".repeat(78));
console.log(`\n  ${passes} passed, ${failures} failed out of ${pairs.length} checks.\n`);

if (failures > 0) {
  console.log("  ⚠️  Some color pairs do not meet WCAG 2.1 AA contrast requirements.");
  console.log("  Fix the failing pairs before deploying.\n");
  process.exit(1);
} else {
  console.log("  ✅  All color pairs meet WCAG 2.1 AA contrast requirements.\n");
  process.exit(0);
}
