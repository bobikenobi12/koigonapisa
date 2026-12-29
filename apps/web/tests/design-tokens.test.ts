// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PLAIN_PAGE_CSS } from "@/lib/ui/plain-page";
import { PREFS_SCRIPT } from "@/lib/ui/prefs";

const css = readFileSync(path.resolve(import.meta.dirname, "../app/globals.css"), "utf8");

/** The colour tokens of the first block after `selector`. */
function block(selector: string): Record<string, string> {
  const at = css.indexOf(selector);
  expect(at, selector).toBeGreaterThan(-1);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

const light = block('[data-theme="light"]');
const dark = block('\n[data-theme="dark"]');

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** Every pair the components use (docs/DESIGN.md „Colour“): text 4.5, controls and marks 3. */
const TEXT: [string, string[]][] = [
  ["ink", ["paper", "sheet", "news", "mark", "red-soft", "blue-soft", "amber-soft", "map-1", "map-2", "map-3"]],
  ["ink-2", ["paper", "sheet", "news", "blue-soft", "amber-soft"]],
  ["ink-3", ["paper", "sheet", "news"]],
  ["red", ["paper", "sheet", "news", "red-soft"]],
  ["blue", ["paper", "sheet", "news", "blue-soft"]],
  ["amber", ["paper", "sheet", "news", "amber-soft"]],
  ["on-ink", ["ink", "ink-hover"]],
];
const SHAPES: [string, string[]][] = [
  ["line", ["paper", "sheet", "news"]],
  ["red", ["map-1", "map-2", "map-3"]],
  ["blue", ["paper", "sheet", "news"]],
];

describe("the colours", () => {
  it("are light until the reader chooses dark: no rule asks the system", () => {
    expect(css).not.toContain("prefers-color-scheme");
    expect(PLAIN_PAGE_CSS).not.toContain("prefers-color-scheme");
    expect(PREFS_SCRIPT).not.toContain("prefers-color-scheme");
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
  });

  for (const [name, theme] of [["light", light], ["dark", dark]] as const) {
    for (const [min, pairs] of [[4.5, TEXT], [3, SHAPES]] as const) {
      for (const [fg, grounds] of pairs) {
        for (const bg of grounds) {
          it(`${name}: ${fg} on ${bg} is at least ${min}`, () => {
            expect(contrast(theme[fg]!, theme[bg]!)).toBeGreaterThanOrEqual(min);
          });
        }
      }
    }
  }
});
