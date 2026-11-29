// The colour tokens meet their contrast targets in light and dark (§12): text 4.5:1 against
// what it sits on, marks and borders that carry meaning 3:1.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

const css = readFileSync(join(HERE, "styles", "tokens.css"), "utf-8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`no block ${selector}`);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  const found = Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1]!, m[2]!]));
  if (Object.keys(found).length < 20) throw new Error(`the ${selector} block has too few colours`);
  return found;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const TEXT: [string, string][] = [
  ["ink", "bg"], ["ink", "surface"], ["muted", "bg"], ["muted", "surface"],
  ["accent", "surface"], ["accent", "bg"], ["on-accent", "accent"], ["ink", "row-hover"], ["on-accent", "bad-ink"], ["on-accent", "unknown"], ["on-accent", "critical"], ["on-accent", "warn-ink"], ["on-accent", "muted"], ["muted", "row-hover"],
  ["bad-ink", "surface"], ["warn-ink", "surface"], ["good-ink", "surface"], ["info-ink", "surface"],
  ["sample-ink", "sample-bg"], ["register-ink", "register-bg"],
];
const MARKS: [string, string][] = [
  ["good", "surface"], ["warn", "surface"], ["bad", "surface"], ["unknown", "surface"],
  ["critical", "surface"], ["major", "surface"], ["minor", "surface"], ["warning", "surface"],
  ["border-strong", "surface"], ["focus", "bg"],
];

describe.each([
  ["light", ":root {"],
  ["dark, chosen", ':root[data-theme="dark"]'],
  ["dark, from the system", ':root:not([data-theme="light"])'],
])("tokens, %s", (_name, selector) => {
  const t = block(selector);
  test("text pairs meet 4.5:1", () => {
    for (const [fg, bg] of TEXT) {
      expect(ratio(t[fg]!, t[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  test("marks meet 3:1", () => {
    for (const [fg, bg] of MARKS) {
      expect(ratio(t[fg]!, t[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
});

test("dark mode follows the system unless light is chosen, and can be chosen", () => {
  expect(css).toContain('@media (prefers-color-scheme: dark)');
  expect(css).toContain(':root:not([data-theme="light"])');
  expect(css).toContain(':root[data-theme="dark"]');
});
