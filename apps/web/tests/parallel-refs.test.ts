// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * References whose words are in the second unit under a number (`Reference.parallel`), as the export
 * gives them for чл. 21, ал. 6 ЗЕС: the slug of the number, and places in the second one's text.
 */

import { Act as ActSchema, type Act, type Finding, type Reference, type Unit, type Version } from "@murtvi/schema";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TextOnDay, type MarkedRef } from "@/components/provision/text";
import { UnitList } from "@/components/provision/unit-list";
import { parsePathSlug, type Seg } from "@/lib/legal/path";
import { withoutPrintFooters } from "@/lib/legal/print-footer";
import { asExported, citingHistory, citingSlug, secondUnder, withSecondUnits } from "@/lib/legal/second-unit";
import { endedRefs } from "@/lib/legal/watch";
import { provisionMarkdown } from "@/lib/markdown";
import { toolGetProvision } from "@/lib/mcp-tools";
import { problemView } from "@/lib/problem";
import { problemsOn, readerHtml, type ReaderLabels } from "@/lib/reader-html";
import { unitsUnder } from "@/lib/view";
import bg from "@/messages/bg.json";
import { demoDataset } from "./helpers";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

const DAY = "2026-12-28";
const FIRST = "Комисията по чл. 22 изпълнява функциите на Координатор за цифровите услуги по чл. 49.";
// „чл. 22“ is at one place in the first text and at two others in this one
const SECOND = "Освен по чл. 22 комисията е и национален компетентен орган по смисъла на чл. 22, ал. 1.";

const v = (from: string, text: string | undefined, number: number, year: number, lineage: number, to?: string): Version => ({
  span: { from, ...(to ? { to } : {}) },
  status: "live",
  cause: { type: "inserted", dv: { year, number, date: from } },
  ...(text === undefined ? {} : { text }),
  lineage,
});
const unit = (slug: string, label: string, versions: Version[], parallel?: Version[]): Unit => ({
  slug,
  path: parsePathSlug(slug) as Seg[],
  label,
  ...(slug.includes("/") ? { parent: slug.slice(0, slug.lastIndexOf("/")) } : {}),
  versions,
  ...(parallel ? { parallel } : {}),
});
const ref = (n: number, quote: string, start: number, tgt: string, live: Reference["live"], parallel?: true): Reference => ({
  id: `zes-chl-21-al-6--r${n}`,
  src: { act: "zes", path: parsePathSlug("chl-21/al-6") as Seg[], slug: "chl-21/al-6", label: "чл. 21, ал. 6 от ЗЕС" },
  tgt: { act: "zes", path: parsePathSlug(tgt) as Seg[], slug: tgt, label: `${tgt === "chl-22" ? "чл. 22" : "чл. 22, ал. 1"} от ЗЕС` },
  kind: "explicit",
  quote,
  start,
  end: start + quote.length,
  live,
  ...(parallel ? { parallel } : {}),
});

const base = demoDataset();
const { titleEn: _, ...summary } = base.acts[0]!.summary;
const R1 = ref(1, "чл. 22", FIRST.indexOf("чл. 22"), "chl-22", { from: "2025-11-25" });
const R2 = ref(2, "чл. 22, ал. 1", SECOND.indexOf("чл. 22, ал. 1"), "chl-22/al-1", { from: "2026-02-17" }, true);
const finding = { ...base.acts.flatMap((a) => a.findings)[0]!, id: "zes-chl-21-al-6--r2", act: "zes", reference: R2.id, src: R2.src, tgt: R2.tgt, kind: "dangling", asOf: DAY, brokenSince: undefined, range: undefined } as Finding;

const data = (first: Version[], references: Reference[] = [R1, R2], second: Version[] = [v("2026-02-17", SECOND, 17, 2026, 3955)]): Act => ({
  summary: { ...summary, slug: "zes", short: "ЗЕС", title: "Закон за електронните съобщения" },
  timeline: [],
  units: [unit("chl-21", "чл. 21", [v("2021-03-12", undefined, 20, 2021, 1)]), unit("chl-21/al-6", "чл. 21, ал. 6", first, second), unit("chl-22", "чл. 22", [v("2021-03-12", "Комисията има председател.", 20, 2021, 4)])],
  references,
  findings: [finding],
});
const both = withSecondUnits(data([v("2025-11-25", FIRST, 99, 2025, 3711)]));
/** The first ended on 1.06.2026: only the second is left under the number. */
const left = withSecondUnits(data([v("2025-11-25", FIRST, 99, 2025, 3711, "2026-06-01")], [{ ...R1, live: { from: "2025-11-25", to: "2026-06-01" } }, R2]));

const labels = { repealed: "отм.", voided: "п.", state: String, tier: String, kind: String, more: String, wrote: "", original: "първи", seed: "", zone: String, table: String, tableHint: "" } as unknown as ReaderLabels;
const reader = (act: Act, day = DAY) => readerHtml(act, { day, prefix: "", slug: "zes", labels }, DAY);
const row = (html: string, id: string) => html.split("<div id='").find((x) => x.startsWith(`${id}'`)) ?? "";
/** The words before each mark, so that the place is checked and not only the words. */
const marked = (html: string) => [...html.matchAll(/([^<>]*)<(?:a|span)[^>]*k-cite[^>]*>([^<]*)/g)].map((m) => [m[1]!.trim().split(" ").slice(-2).join(" "), m[2]]);
const draw = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "bg", messages: bg, timeZone: "Europe/Sofia" } as never, el));

describe("a reference in the second unit under a number", () => {
  it("is in the contract, and stays as it is in the data given out", () => {
    expect(ActSchema.shape.references.parse([R1, R2])).toEqual([R1, R2]);
    expect(SECOND.slice(R2.start, R2.end)).toBe(R2.quote);
    expect(asExported(both).references).toEqual([R1, R2]);
  });

  it("is in the text of the second while both are there, and of the number when only it is left", () => {
    expect([R1, R2].map((r) => citingSlug(both.units, r, DAY))).toEqual(["chl-21/al-6", "chl-21/al-6--2"]);
    expect(citingSlug(left.units, R2, "2026-03-01")).toBe("chl-21/al-6--2");
    expect(citingSlug(left.units, R2, DAY)).toBe("chl-21/al-6");
    // never the first one's text
    expect(citingSlug(both.units.filter((u) => u.slug !== "chl-21/al-6--2"), R2, DAY)).toBeUndefined();
    expect(citingHistory(both.units, R2)?.versions.map((x) => x.lineage)).toEqual([3955]);
    expect(citingHistory(both.units, R1)?.versions.map((x) => x.lineage)).toEqual([3711]);
  });

  it("the act: each text has its own marks and its own problems", () => {
    const html = reader(both);
    expect(marked(row(html, "chl-21/al-6"))).toEqual([["Комисията по", "чл. 22"]]);
    expect(marked(row(html, "chl-21/al-6--2"))).toEqual([["смисъла на", "чл. 22, ал. 1"]]);
    expect([...problemsOn(both, DAY).keys()]).toEqual(["chl-21/al-6--2"]);
    expect(row(html, "chl-21/al-6")).not.toContain("at-note");
    expect(row(html, "chl-21/al-6--2")).toContain("at-note");
  });

  it("the act, when only the second is left", () => {
    expect(marked(row(reader(left), "chl-21/al-6"))).toEqual([["смисъла на", "чл. 22, ал. 1"]]);
    expect([...problemsOn(left, DAY).keys()]).toEqual(["chl-21/al-6"]);
  });

  it("the page of the provision, and of the article it is in", () => {
    const refs: MarkedRef[] = [{ ref: R1, mark: "live" as MarkedRef["mark"], href: "/akt/zes/chl-22" }, { ref: R2, mark: "defect", finding }];
    const text = (act: Act, units: Unit[]) => draw(createElement(TextOnDay, { act, units, day: DAY, refs }));
    const words = (html: string) => [...html.matchAll(/data-tone[^>]*>(чл\.[^<]*)/g)].map((m) => m[1]);
    expect(words(text(both, unitsUnder(both, "chl-21/al-6")))).toEqual(["чл. 22"]);
    expect(words(text(both, secondUnder(both, "chl-21/al-6")))).toEqual(["чл. 22, ал. 1"]);
    expect(words(text(both, unitsUnder(both, "chl-21")))).toEqual(["чл. 22", "чл. 22, ал. 1"]);
    // the first one's reference ended with it
    refs.shift();
    expect(words(text(left, unitsUnder(left, "chl-21/al-6")))).toEqual(["чл. 22, ал. 1"]);
  });

  it("a list of provisions counts the problem at the text it is in", () => {
    const html = draw(createElement(UnitList, { act: both, units: both.units, parent: "chl-21", day: DAY, dayQuery: "" }));
    expect(html.match(/#problemi/g)).toHaveLength(1);
    expect(html.indexOf("#problemi")).toBeGreaterThan(html.indexOf("#chl-21/al-6--2"));
    expect(html).toContain('href="/akt/zes/chl-21/al-6#problemi"');
  });

  it("the page of the problem quotes the second text and opens it", () => {
    const { citing } = problemView(finding, R2, both, both);
    expect(citing.excerpt).toMatchObject({ match: "чл. 22, ал. 1", before: expect.stringContaining("по смисъла на") });
    expect(citing.href).toBe("/akt/zes/chl-21/al-6#chl-21/al-6--2");
    expect(problemView({ ...finding, src: R1.src }, R1, both, both).citing).toMatchObject({ href: "/akt/zes/chl-21/al-6", excerpt: { match: "чл. 22" } });
  });

  it("Markdown and MCP list both texts' references, without a slug of ours", () => {
    const md = provisionMarkdown(both, both.units.find((u) => u.slug === "chl-21/al-6")!, "bg", { demo: false, asOf: DAY });
    expect(md).toContain("„чл. 22“ →");
    expect(md).toContain("„чл. 22, ал. 1“ →");
    const got = toolGetProvision({ index: { ...base.index, asOf: DAY }, acts: [both] }, "zes", "chl-21/al-6");
    expect(got).toMatchObject({ references: [{ quote: "чл. 22" }, { quote: "чл. 22, ал. 1", parallel: true }] });
    expect(JSON.stringify(got)).not.toContain("--2");
  });

  it("one that ended is told by the issue that changed the second text", () => {
    const over = { ...R2, live: { from: "2026-02-17", to: "2026-09-01" } };
    const act = withSecondUnits(data([v("2025-11-25", FIRST, 99, 2025, 3711)], [R1, over], [v("2026-02-17", SECOND, 17, 2026, 3955, "2026-09-01"), v("2026-09-01", "Друг текст.", 70, 2026, 3955)]));
    expect(endedRefs(act, "2026-01-01").map((e) => [e.dv.number, e.from, e.src.slug, e.tgt.slug])).toEqual([[70, "2026-09-01", "chl-21/al-6", "chl-22/al-1"]]);
  });

  it("a cut print footer moves the places in its own text only", () => {
    const FOOTER = "Източник: Правно-информационни системи „Сиела“ 18/11/2025 г.";
    // „чл. 22“ stands at the same place in both; only in the second is there a footer before it
    const first = `${"а ".repeat((FOOTER.length + 1) / 2)}${FOOTER.length % 2 ? "" : "а"}чл. 22`;
    const second = `${FOOTER} чл. 22`;
    const at = first.indexOf("чл. 22");
    expect(second.indexOf("чл. 22")).toBe(at);
    const raw = data([v("2025-11-25", `${first} ${FOOTER}`, 99, 2025, 1)], [ref(1, "чл. 22", at, "chl-22", { from: "2025-11-25" }), ref(2, "чл. 22", at, "chl-22", { from: "2026-02-17" }, true)], [v("2026-02-17", second, 17, 2026, 2)]);
    const act = withSecondUnits(withoutPrintFooters(raw));
    const place = (r: Reference, slug: string) => act.units.find((u) => u.slug === slug)!.versions[0]!.text!.slice(r.start, r.end);
    expect([place(act.references[0]!, "chl-21/al-6"), place(act.references[1]!, "chl-21/al-6--2")]).toEqual(["чл. 22", "чл. 22"]);
  });
});
