/**
 * Verifies WCAG contrast of design-token pairs straight from globals.css, so
 * the claims in docs/DESIGN_SYSTEM.md stay true when tokens change.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/globals.css", "utf8");

function block(selector: string): Record<string, string> {
  const m = new RegExp(`${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`no ${selector} block`);
  return Object.fromEntries([...m[1]!.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((x) => [x[1]!, x[2]!]));
}

const light = block(":root");
const dark = { ...light, ...block(".dark") };

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const l = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * l[0]! + 0.7152 * l[1]! + 0.0722 * l[2]!;
}
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

// [foreground, background, minimum ratio] — 4.5 = AA body text, 3 = AA UI/large.
const pairs: [string, string, number][] = [
  ["foreground", "background", 4.5],
  ["foreground", "surface", 4.5],
  ["muted-foreground", "background", 4.5],
  ["muted-foreground", "surface", 4.5],
  ["brand-foreground", "brand", 4.5],
  ["primary-foreground", "primary", 4.5],
  ["danger", "background", 4.5],
  ["danger-foreground", "danger", 4.5],
  ["success", "background", 4.5],
  ["warning", "background", 4.5],
  ["info", "background", 4.5],
  ["foreground", "surface-raised", 4.5],
  ["muted-foreground", "surface-raised", 4.5],
  ["success", "surface-raised", 4.5],
  ["warning", "surface-raised", 4.5],
  ["danger", "surface-raised", 4.5],
  ["info", "surface-raised", 4.5],
  ["sidebar-foreground", "sidebar", 4.5],
  ["sidebar-muted", "sidebar", 4.5],
  ["sidebar-muted", "sidebar-accent", 4.5],
  ["sidebar-strong", "sidebar-accent", 4.5],
  ["sidebar-foreground", "sidebar-accent", 4.5],
  ["brand-foreground", "brand-hover", 4.5],
  ["input", "background", 3], // WCAG 1.4.11: form-field boundary
  ["input", "surface", 3],
  ["ring", "background", 3],
  ["ring", "surface-raised", 3],
];

describe.each([
  ["light", light],
  ["dark", dark],
])("%s theme token contrast", (_name, t) => {
  it.each(pairs)("%s on %s ≥ %s", (fg, bg, min) => {
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(min);
  });
});

it("documented brand facts hold", () => {
  expect(contrast("#090909", "#ffdd00")).toBeGreaterThan(14); // black on Al Wasl yellow
  expect(contrast("#ffdd00", "#ffffff")).toBeLessThan(3); // never yellow text on white
  expect(contrast("#ffdd00", "#101010")).toBeGreaterThan(4.5); // yellow is fine on the black sidebar
});
