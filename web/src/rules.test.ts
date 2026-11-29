// Written rules, enforced by reading the source (§12, §13): a rule a test checks stays true.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

const SRC = HERE;

function files(dir: string = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const source = files().filter((f) => /\.(ts|tsx|css)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.endsWith("test-setup.ts"));
const rel = (f: string) => relative(SRC, f);
const offenders = (pattern: RegExp, allowed: string[]) =>
  source.filter((f) => !allowed.includes(rel(f)) && pattern.test(readFileSync(f, "utf-8"))).map(rel);

describe("rules", () => {
  test("no colour outside the tokens", () => {
    const literal = /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/;
    const named =
      /(color|background|border[\w-]*|fill|stroke|outline[\w-]*|shadow)\s*:\s*["']?(red|white|black|blue|green|gr[ae]y|orange|yellow|purple|pink|brown|navy|teal|silver|gold|maroon|lime|aqua|fuchsia|olive|crimson|tomato)\b/i;
    expect(offenders(literal, ["styles/tokens.css"])).toEqual([]);
    expect(offenders(named, ["styles/tokens.css"])).toEqual([]);
  });

  test("no direct storage access outside the storage module", () => {
    expect(offenders(/\b(localStorage|sessionStorage|indexedDB)\b/, ["session/storage.ts"])).toEqual([]);
  });

  test("no request outside the client", () => {
    expect(offenders(/\bfetch\(|XMLHttpRequest|sendBeacon|\bEventSource\b|\bWebSocket\b/, ["api/client.ts"])).toEqual([]);
  });

  test("the tab title is set in one place for pages, and by sign-in", () => {
    expect(offenders(/document\.title\s*=/, ["shell/usePageTitle.ts", "pages/SignIn.tsx"])).toEqual([]);
  });

  test("every page route goes through the gate that checks access and sets the title", () => {
    const app = readFileSync(join(SRC, "App.tsx"), "utf-8");
    const routes = app.match(/PAGES\.filter\(/g)?.length ?? 0;
    const gated = app.match(/<PageGate def=\{p\}>/g)?.length ?? 0;
    expect(routes).toBeGreaterThan(0);
    expect(gated).toBe(routes);
    // No other route element draws a page without the gate or a title.
    for (const m of app.matchAll(/<Route [^\n]*?element=\{(.*?)\}\s*\/>/g)) {
      const element = m[1] ?? "";
      if (/Navigate|Layout|Landing|SignIn|PageGate|Content/.test(element)) continue;
      expect(element, "a route drawing a page without a title").toMatch(/Titled/);
    }
  });

  test("entity addresses are written in one module", () => {
    expect(offenders(/["'`]\/p\/\$\{/, ["links.ts", "shell/pages.ts", "shell/Layouts.tsx"])).toEqual([]);
  });
});
