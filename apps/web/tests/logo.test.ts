// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { LOGO, logoSvg } from "@/lib/logo";
import { SITE_NAME } from "@/lib/meta";

const read = (p: string) => readFileSync(path.resolve(import.meta.dirname, "..", p));
const strokes = (svg: string) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
/** Width and height from a PNG's header. */
const size = (b: Buffer) => `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;

describe("the logo (docs/DESIGN.md „The logo“)", () => {
  it("is one drawing in the bar, on the share cards and in assets/logo", () => {
    expect(strokes(read("assets/logo/symbol.svg").toString())).toEqual([LOGO.body, LOGO.loop]);
    expect(strokes(logoSvg("#000", "#f00"))).toEqual([LOGO.body, LOGO.loop]);
    expect(read("assets/logo/symbol.svg").toString()).toContain(`stroke-width="${LOGO.width}"`);
  });

  it("uses the inks of the site, light and dark", () => {
    const css = read("app/globals.css").toString();
    const icon = read("app/icon.svg").toString();
    for (const colour of ["#14171c", "#edede7", "#c0141b", "#ff7a6e"]) {
      expect(css).toContain(colour);
      expect(icon).toContain(colour);
    }
  });

  it("the tab's icon is the icon's own cut and follows the system's theme", () => {
    const icon = read("app/icon.svg").toString();
    expect(icon).toContain("prefers-color-scheme:dark");
    expect(strokes(icon)).toEqual([LOGO.icon.body, LOGO.icon.loop]);
    expect(strokes(read("assets/logo/symbol-16.svg").toString())).toEqual([LOGO.icon.body, LOGO.icon.loop]);
    expect(icon).toContain(`stroke-width="${LOGO.icon.width}"`);
  });

  it("favicon.ico holds 16, 32 and 48; the home-screen icons have the sizes they claim", () => {
    const ico = read("app/favicon.ico");
    expect(Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i])).toEqual([16, 32, 48]);
    expect(size(read("app/apple-icon.png"))).toBe("180x180");
    const m = manifest();
    expect(m).toMatchObject({ name: SITE_NAME, lang: "bg", start_url: "/" });
    expect(m.icons!.map((i) => i.purpose)).toContain("maskable");
    for (const i of m.icons!) expect(size(read(`public${i.src}`)), i.src).toBe(i.sizes);
  });
});
