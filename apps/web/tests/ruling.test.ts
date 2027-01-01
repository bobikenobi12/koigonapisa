// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** A ruling behind a text is said also when the text has one version: КТ чл. 355 after ДВ, бр. 99/2026. */

import type { Act, Unit, Version } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import { parsePathSlug, type Seg } from "@/lib/legal/path";
import { provisionMarkdown } from "@/lib/markdown";
import { historyOf, rulingsLeft } from "@/lib/provision-history";
import { readerHtml, type ReaderLabels } from "@/lib/reader-html";
import { unitsUnder } from "@/lib/view";
import { demoDataset } from "./helpers";

const DAY = "2026-12-28";
const FROM = "2026-11-03";
const dv = { year: 2026, number: 99, date: "2026-10-30" };
const WORDS = "Текстът е след Решение № 17/2026 на Конституционния съд по к.д. № 15/2026.";
const WHOLE = "Решение № 17/2026 на Конституционния съд по к.д. № 15/2026.";

const one = (status: Version["status"], text?: string, ruling?: string): Version => ({
  span: { from: FROM },
  status,
  cause: { type: status === "voided" ? "ks-voided" : "seed", dv, ...(ruling ? { ruling } : {}) },
  ...(text ? { text } : {}),
});
const unit = (slug: string, label: string, ...versions: Version[]): Unit => ({
  slug,
  path: parsePathSlug(slug) as Seg[],
  label,
  ...(slug.includes("/") ? { parent: slug.slice(0, slug.lastIndexOf("/")) } : {}),
  versions,
});

const base = demoDataset().acts[0]!;
const kt: Act = {
  ...base,
  summary: { ...base.summary, slug: "kt", short: "КТ", title: "Кодекс на труда" },
  references: [],
  findings: [],
  timeline: [],
  units: [
    unit("chl-355", "чл. 355", one("live")),
    unit("chl-355/al-1", "чл. 355, ал. 1", one("live", "Трудовият стаж се изчислява в дни.", WORDS)),
    unit("chl-355/al-2", "чл. 355, ал. 2", one("voided", "За един ден.", WHOLE)),
    unit("chl-355/al-3", "чл. 355, ал. 3", one("live", "За един месец.", WORDS)),
    unit("chl-355/al-5", "чл. 355, ал. 5", one("live", "При прекратяване.")),
  ],
};
const under = (slug: string) => unitsUnder(kt, slug);
const said = (slug: string) => rulingsLeft(under(slug), [], DAY).map((r) => [r.labels, r.cause.ruling]);
const md = (slug: string) => provisionMarkdown(kt, kt.units.find((u) => u.slug === slug)!, "bg", { demo: false, asOf: DAY });

describe("the ruling behind a text with one version", () => {
  it("is said on the page of the provision, in force or struck", () => {
    expect(historyOf(under("chl-355/al-1"))).toHaveLength(1);
    expect(said("chl-355/al-1")).toEqual([[[], WORDS]]);
    expect(said("chl-355/al-2")).toEqual([[[], WHOLE]]);
    expect(said("chl-355/al-5")).toEqual([]);
  });

  it("is said on the page of the article, with the parts it is about", () => {
    expect(said("chl-355")).toEqual([
      [["чл. 355, ал. 1", "чл. 355, ал. 3"], WORDS],
      [["чл. 355, ал. 2"], WHOLE],
    ]);
    // the entry of the whole does not take the ruling of its first part
    expect(historyOf(under("chl-355")).map((e) => e.cause.ruling)).toEqual([undefined]);
  });

  it("is not said on a day before it", () => {
    expect(rulingsLeft(under("chl-355"), [], "2026-11-02")).toEqual([]);
  });

  it("is said once when the list of changes has it", () => {
    const struck = unit("chl-1", "чл. 1", { ...one("live", "Текст."), span: { from: "2020-01-01", to: FROM } }, one("voided", "Текст.", WHOLE));
    const events = historyOf([struck]);
    expect(events.map((e) => e.cause.ruling)).toEqual([undefined, WHOLE]);
    expect(rulingsLeft([struck], events, DAY)).toEqual([]);
  });

  it("is in the Markdown, once for each text", () => {
    expect(md("chl-355/al-1").split(WORDS)).toHaveLength(2);
    expect(md("chl-355").split(WORDS)).toHaveLength(2);
    expect(md("chl-355")).toContain(`${WORDS} (чл. 355, ал. 1; чл. 355, ал. 3)`);
    expect(md("chl-355/al-5")).not.toContain("Решение");
  });

  it("says no day: the ruling may be older than our text", () => {
    expect(md("chl-355/al-2")).toContain(`- решение на КС · ДВ, бр. 99 от 2026 г. · ${WHOLE}`);
  });

  it("is in the margin of the act's text", () => {
    const labels = { repealed: "", voided: "", state: String, tier: String, kind: String, more: String, wrote: "", original: "", seed: "начален текст", zone: String, table: String, tableHint: "" } as unknown as ReaderLabels;
    const html = readerHtml(kt, { day: DAY, prefix: "", slug: "kt", labels }, DAY);
    expect(html.split(`<b>начален текст</b><span>ДВ, бр. 99/2026</span><span>${WORDS}</span>`)).toHaveLength(3);
    expect(html).toContain(`<span>${WHOLE}</span>`);
  });
});
