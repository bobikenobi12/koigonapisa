// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The reader's article body as one HTML string (#42). */

import { describe, expect, it } from "vitest";
import { actSlugs, getAct, getIndex } from "@/lib/data";
import { inOrder } from "@/lib/legal/doc-order";
import { versionAt } from "@/lib/legal/timeline";
import { isDivision } from "@/lib/provision-text";
import { esc, numberOf, PAGE_UNITS, readerHrefOf, readerHtml, readerPages, shownUnits, zoneOf, type ReaderLabels } from "@/lib/reader-html";

const labels: ReaderLabels = {
  repealed: "отм.",
  voided: "обявен за противоконституционен",
  state: (s) => `S:${s}`,
  tier: (t) => `T:${t}`,
  kind: (k) => `K:${k}`,
  more: (n) => `+${n}`,
  wrote: "написано от",
  original: "първи текст",
  seed: "начален текст",
  zone: (z) => `Z:${z}`,
  table: (l) => `Т:${l}`,
  tableHint: "настрани",
};

describe("reader html", () => {
  it("escapes text and attributes", () => {
    expect(esc(`a<b>&'c'"`)).toBe(`a&lt;b&gt;&amp;&#39;c&#39;"`);
  });

  for (const slug of actSlugs()) {
    it(`${slug}: one row or heading per unit shown, in order, well-formed`, () => {
      const act = getAct(slug)!;
      const asOf = getIndex().asOf;
      const html = readerHtml(act, { day: asOf, prefix: "", slug, labels }, asOf);
      const shown = inOrder(act).filter((u) => {
        const v = versionAt(u, asOf);
        if (isDivision(u)) return Boolean(v || u.heading);
        return Boolean(v && v.status !== "pending");
      });
      const ids = [...html.matchAll(/<(?:div|h3|h4) id='([^']+)'/g)].map((m) => m[1]!);
      const zones = new Set(shown.map(zoneOf));
      expect(ids.filter((id) => !zones.has(id as "dr"))).toEqual(shown.map((u) => u.slug));
      expect(new Set(ids).size).toBe(ids.length);
      // no raw markup characters leak out of text
      expect(html.replace(/<\/?(?:section|div|aside|p|h3|h4|span|a|b|svg|path|table|caption|thead|tbody|tr|th|td)(?: [^>]*)?>|<br>/g, "")).not.toMatch(/[<>]/);
      // tags balance
      for (const tag of ["section", "div", "aside", "p", "h3", "h4", "a", "span", "b", "svg", "table", "tr", "th", "td"]) {
        const open = html.match(new RegExp(`<${tag}[ >]`, "g"))?.length ?? 0;
        expect(html.match(new RegExp(`</${tag}>`, "g"))?.length ?? 0, tag).toBe(open);
      }
      if (act.references.length) expect(html).toMatch(/class='k-cite' data-tone='(live|dead|soon|check|none)'/);
      // the margin links every problem of the act once per provision, kind and cited act
      const marked = new Set([...html.matchAll(/<aside class='at-note'>.*?<\/aside>/g)].flatMap((m) => [...m[0].matchAll(/nahodka\/([^'?]+)/g)].map((x) => x[1])));
      for (const id of marked) expect(act.findings.some((f) => f.id === id), id).toBe(true);
      if (act.findings.length) expect(marked.size).toBeGreaterThan(0);
    });
  }

  // чл. 189е, ал. 13 ЗДвП: „чл. 189, ал. 1 – 3 и ал. 13 – 16“ is seven references, and only the one to ал. 13 does not work
  it.skipIf(!actSlugs().includes("zdvp"))("draws words that name several provisions as the one that does not work", () => {
    const act = getAct("zdvp")!;
    const asOf = getIndex().asOf;
    const unit = act.units.find((u) => u.slug === "chl-189e/al-13")!;
    const html = readerHtml(act, { day: asOf, prefix: "", slug: "zdvp", labels, units: shownUnits(act, asOf).filter((x) => x.unit === unit) }, asOf);
    const bad = act.findings.find((f) => f.src.slug === unit.slug && f.tgt.slug === "chl-189/al-13")!;
    expect(bad).toBeDefined();
    expect(html).toMatch(/<a href='\/akt\/zdvp\/chl-189\/al-13' class='k-cite' data-tone='(?:dead|check)'[^>]*>чл\. 189, ал\. 1 – 3 и ал\. 13 – 16<span/);
  });

  it("prints a number as the law does", () => {
    const u = (label: string, t: string, n: number, s = 0) => ({ label, path: [{ t, n, s }] }) as Parameters<typeof numberOf>[0];
    expect(numberOf(u("чл. 189з", "art", 189, 8))).toBe("Чл. 189з.");
    expect(numberOf(u("чл. 5, ал. 2", "para", 2))).toBe("(2)");
    expect(numberOf(u("чл. 5, ал. 2, т. 10", "item", 10))).toBe("10.");
    expect(numberOf(u("чл. 5, б. „а“", "letter", 1))).toBe("а)");
    expect(numberOf(u("§ 6 от ПЗР", "sec", 6))).toBe("§ 6.");
    expect(numberOf(u("Приложение № 1", "annex", 1))).toBe("Приложение № 1");
  });

  it("says once who wrote lines one after another, and again in the next article", () => {
    const v = (dv: object, type = "amended") => [{ span: { from: "2010-01-01" }, status: "live", cause: { type, dv, by: { label: "§ 6 от ЗИД на ЗТ (ДВ, бр. 5 от 2010 г.)" } }, text: "Текст." }];
    const dv = { year: 2010, number: 5, date: "2010-01-01" };
    const unit = (slug: string, path: object[], parent?: string) => ({ slug, path, label: slug, versions: v(dv), ...(parent ? { parent } : {}) });
    const act = {
      summary: { slug: "zt", short: "ЗТ" },
      references: [],
      findings: [],
      units: [unit("chl-1", [{ t: "art", n: 1 }]), unit("chl-1/al-1", [{ t: "art", n: 1 }, { t: "para", n: 1 }], "chl-1"), unit("chl-2", [{ t: "art", n: 2 }])],
    } as unknown as Parameters<typeof readerHtml>[0];
    const html = readerHtml(act, { day: "2026-01-01", prefix: "", slug: "zt", labels }, "2026-01-01");
    expect(html.match(/<a class='k-blame'/g)).toHaveLength(2);
    expect(html).toContain("href='/akt/zt/izmenenia/2010-5#chl-1'><span class='sr-only'>написано от </span><b>ДВ, бр. 5/2010</b><span>§ 6 от ЗИД на ЗТ</span></a>");
    expect(html.match(/data-same='true'/g)).toHaveLength(1);
  });

  it("labels a table's cell by its column's name and keeps its lines", () => {
    const ver = (text: string) => [{ span: { from: "2007-01-28" }, status: "live", cause: { type: "enacted" }, text }];
    const unit = (slug: string, path: { t: string; n: number }[], label: string, text: string, parent?: string) => ({
      slug,
      path,
      label,
      versions: ver(text),
      ...(parent ? { parent } : {}),
    });
    const act = {
      summary: { slug: "zuzso", short: "ЗУЗСО" },
      references: [],
      findings: [],
      units: [
        unit("pril", [{ t: "annex", n: 0 }], "Приложение", ""),
        unit("pril/kol-6", [{ t: "annex", n: 0 }, { t: "col", n: 6 }], "Приложение, колона 6", "Предназначение", "pril"),
        unit("pril/t-5", [{ t: "annex", n: 0 }, { t: "item", n: 5 }], "Приложение, т. 5", "", "pril"),
        unit(
          "pril/t-5/kol-6",
          [{ t: "annex", n: 0 }, { t: "item", n: 5 }, { t: "col", n: 6 }],
          "Приложение, т. 5, колона 6",
          "Горен ред.\nДолен ред.",
          "pril/t-5",
        ),
      ],
    } as unknown as Parameters<typeof readerHtml>[0];
    const html = readerHtml(act, { day: "2026-12-19", prefix: "", slug: "zuzso", labels }, "2026-12-19");
    expect(html).toContain(`<a class='at-n' href='/akt/zuzso/pril/t-5/kol-6' title='Предназначение'>колона 6</a> Горен ред.<br>Долен ред.`);
  });

  it("keeps ?den= on links for a past day, and drops it on the data day", () => {
    const act = getAct("gpk")!;
    const asOf = getIndex().asOf;
    expect(readerHtml(act, { day: asOf, prefix: "/en", slug: "gpk", labels }, asOf)).not.toContain("?den=");
    const past = readerHtml(act, { day: "2010-01-01", prefix: "/en", slug: "gpk", labels }, asOf);
    expect(past).toContain(`href='/en/akt/gpk/chl-1?den=2010-01-01'`);
  });

  for (const slug of actSlugs()) {
    it(`${slug}: pages cover the text in order, each starting at a heading, a new zone or an article`, () => {
      const act = getAct(slug)!;
      const shown = shownUnits(act, getIndex().asOf);
      const pages = readerPages(shown);
      expect(pages[0]!.start).toBe(0);
      expect(pages.at(-1)!.end).toBe(shown.length);
      for (let i = 1; i < pages.length; i++) {
        expect(pages[i]!.start).toBe(pages[i - 1]!.end);
        const at = shown[pages[i]!.start]!;
        const prev = shown[pages[i]!.start - 1]!;
        expect(at.structure || zoneOf(at.unit) !== zoneOf(prev.unit) || at.unit.path.at(-1)!.t === "art" || at.unit.path.at(-1)!.t === "sec", at.unit.slug).toBe(true);
      }
      if (shown.length <= PAGE_UNITS * 1.5) expect(pages).toHaveLength(1);
      // only an article longer than a page makes a longer one: past the limit no other article starts
      else for (const p of pages) {
        const late = shown.slice(p.start + PAGE_UNITS * 1.5, p.end).filter((x) => /^(?:chl-[^/]+|(?:dr|pr|zr|pzr|pdr|dzr)\/par-[^/]+)$/.test(x.unit.slug));
        if (shown.length - p.end > PAGE_UNITS / 3) expect(late.map((x) => x.unit.slug), p.first).toEqual([]);
      }
    });
  }

  it("ГПК reads in several pages", () => {
    const pages = readerPages(shownUnits(getAct("gpk")!, getIndex().asOf));
    expect(pages.length).toBeGreaterThan(2);
    expect(pages[0]!.first).toBe("чл. 1");
  });

  it("a provision links to its page and anchor in the reader", () => {
    const act = getAct("gpk")!;
    const asOf = getIndex().asOf;
    expect(readerHrefOf(act, asOf, "chl-1")).toBe("/akt/gpk#chl-1");
    const shown = shownUnits(act, asOf);
    const pages = readerPages(shown);
    const second = shown[pages[1]!.start + 5]!.unit.slug;
    expect(readerHrefOf(act, asOf, second)).toBe(`/akt/gpk?chast=2#${second}`);
    expect(readerHrefOf(getAct("zna")!, asOf, "chl-2")).toBe("/akt/zna#chl-2");
    // on another day the link keeps it, so the reader opens the version the page shows
    const day = "2024-06-01";
    expect(readerHrefOf(act, day, "chl-1", asOf)).toBe(`/akt/gpk?den=${day}#chl-1`);
  });
});
