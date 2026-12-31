// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary, Finding, Unit } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import { signalRanges } from "@/lib/buckets";
import { eachAct, getActsLight, getAllFindings } from "@/lib/data";
import { allProblems, filterProblems, oneRowPerRange, parseOrder, parseProblemFilter, sortProblems, type ProblemRow } from "@/lib/problem-list";
import { clipped, placeInAct, problemStrip, relatives, yearsBetween } from "@/lib/problem-page";

const f = (id: string, x: Partial<Finding> = {}): Finding =>
  ({ id, act: "zzd", reference: id, src: { act: "zzd", path: [], label: id, slug: id }, tgt: { act: "gpk", path: [], label: "чл. 1", slug: "chl-1" }, kind: "repealed", tier: "probable", asOf: "2026-12-19", anchors: [], explanation: { bg: "", en: "" }, ...x }) as Finding;
const act = (slug: string, curation?: "automatic") => ({ slug, short: slug, title: slug, ...(curation ? { curation } : {}) }) as unknown as ActSummary;
const row = (finding: Finding, a = act("zdvp")): ProblemRow => ({ act: a, finding });
const none = { akt: [], komisia: [], vid: [], problemi: [], defekt: [] };

describe("the list of problems", () => {
  const rows = [
    row(f("a", { brokenSince: { date: "2001-01-01" } })),
    row(f("b", { tier: "signal", range: "r", brokenSince: { date: "2010-01-01" } })),
    row(f("c", { tier: "signal", range: "r", brokenSince: { date: "2010-01-01" } })),
    row(f("d", { kind: "dangling", brokenSince: { date: "2020-05-05" } }), act("avto", "automatic")),
  ];
  const ids = (r: readonly ProblemRow[]) => r.map((x) => x.finding.id);

  it("filters by every part of the address, and leaves one out for its counts", () => {
    expect(ids(filterProblems(rows, { ...none, problemi: ["za-proverka"] }))).toEqual(["b", "c"]);
    expect(ids(filterProblems(rows, { ...none, vid: ["avtomatichni"] }))).toEqual(["d"]);
    expect(ids(filterProblems(rows, { ...none, ot: 2002, do: 2015 }))).toEqual(["b", "c"]);
    expect(ids(filterProblems(rows, { ...none, akt: ["avto"], defekt: ["repealed"] }))).toEqual([]);
    expect(ids(filterProblems(rows, { ...none, akt: ["avto"], defekt: ["repealed"] }, "defekt"))).toEqual(["d"]);
  });

  it("orders by the day it stopped working and shows a range once", () => {
    expect(ids(sortProblems(rows, "novi"))).toEqual(["d", "b", "c", "a"]);
    expect(ids(sortProblems(rows, "stari"))).toEqual(["a", "b", "c", "d"]);
    expect(oneRowPerRange(rows).map((r) => [r.finding.id, r.more])).toEqual([["a", 0], ["b", 1], ["d", 0]]);
    expect(parseOrder({ podredba: "nyama" }, "novi")).toBe("novi");
  });

  it("has as many rows for each act of the export as its headline says", () => {
    for (const a of getActsLight()) {
      const mine = oneRowPerRange(allProblems([a]));
      expect(mine.length, a.summary.slug).toBe(a.findings.filter((x) => x.tier !== "signal").length + signalRanges(a.findings));
    }
    expect(parseProblemFilter({ akt: "nyama-takav", defekt: "nyama", ot: "dve" }, getActsLight())).toEqual(none);
  });
});

describe("the two lines of time", () => {
  const unit = (versions: Unit["versions"]) => ({ versions });
  const v = (from: string, to: string | undefined, status: "live" | "repealed" | "pending" = "live"): Unit["versions"][number] => ({ span: { from, ...(to ? { to } : {}) }, status, cause: { type: "enacted" } });

  it("shows since when the text cites and until when the cited provision was in force", () => {
    const s = problemStrip(f("a", { brokenSince: { date: "2015-01-01" } }), { live: { from: "2008-01-01" } }, unit([v("2000-01-01", "2008-01-01"), v("2008-01-01", undefined)]), unit([v("1999-01-01", "2005-01-01"), v("2005-01-01", "2015-01-01"), v("2015-01-01", undefined, "repealed")]));
    expect(s).toEqual({
      from: "1999-01-01",
      to: "2026-12-19",
      day: "2015-01-01",
      citing: [{ from: "2000-01-01", to: "2008-01-01", state: "other" }, { from: "2008-01-01", state: "cites" }],
      cited: [{ from: "1999-01-01", to: "2015-01-01", state: "live" }, { from: "2015-01-01", state: "dead" }],
    });
  });

  it("after a renumbering the number lives on with another text; what ended without a word is dead", () => {
    const src = unit([v("2000-01-01", undefined)]);
    const ref = { live: { from: "2000-01-01" } };
    expect(problemStrip(f("a", { kind: "misdirected", brokenSince: { date: "2019-01-01" } }), ref, src, unit([v("2000-01-01", undefined)]))?.cited).toEqual([
      { from: "2000-01-01", to: "2019-01-01", state: "live" },
      { from: "2019-01-01", state: "other" },
    ]);
    expect(problemStrip(f("a", { kind: "absent" }), ref, src, unit([v("2000-01-01", "2010-01-01")]))?.cited.at(-1)).toEqual({ from: "2010-01-01", state: "dead" });
    expect(problemStrip(f("a", { kind: "dangling" }), ref, src, undefined)).toBeNull();
  });

  it("holds for every problem of the export: stretches in order, none empty, each start once", () => {
    const wanted = new Map<string, Unit>();
    const need = new Set(getAllFindings().flatMap((x) => [`${x.src.act}/${x.src.slug}`, `${x.tgt.act}/${x.tgt.slug}`]));
    const live = new Map<string, { live: { from: string } }>();
    for (const a of eachAct()) {
      for (const u of a.units) if (need.has(`${a.summary.slug}/${u.slug}`)) wanted.set(`${a.summary.slug}/${u.slug}`, u);
      const mine = new Set(a.findings.map((x) => x.reference));
      for (const r of a.references) if (mine.has(r.id)) live.set(r.id, { live: r.live });
      for (const x of a.findings) {
        const p = placeInAct(a.findings, a.units, x.id);
        expect(p, x.id).not.toBeNull();
        expect(p!.n).toBeLessThanOrEqual(p!.of);
        expect(Boolean(p!.prev)).toBe(p!.n > 1);
        expect(Boolean(p!.next)).toBe(p!.n < p!.of);
      }
    }
    for (const x of getAllFindings()) {
      const s = problemStrip(x, live.get(x.reference), wanted.get(`${x.src.act}/${x.src.slug}`), wanted.get(`${x.tgt.act}/${x.tgt.slug}`));
      if (!s) continue;
      for (const line of [s.citing, s.cited]) {
        expect(line.length, x.id).toBeGreaterThan(0);
        expect(new Set(line.map((y) => y.from)).size, x.id).toBe(line.length);
        line.forEach((y, i) => {
          expect((y.to ?? s.to) > y.from, `${x.id} ${y.from}`).toBe(true);
          if (i) expect(y.from >= (line[i - 1]!.to ?? "9999"), `${x.id} ${y.from}`).toBe(true);
        });
      }
    }
  });
});

describe("a problem among the others", () => {
  const fs = [f("b"), f("a"), f("c", { range: "r", tier: "signal" }), f("d", { range: "r", tier: "signal" }), f("e")];
  const units = ["a", "b", "c", "d", "e"].map((slug) => ({ slug }));
  it("stands in the order of the text, a range once", () => {
    expect(placeInAct(fs, units, "a")).toMatchObject({ n: 1, of: 4, next: { id: "b" } });
    expect(placeInAct(fs, units, "d")).toMatchObject({ n: 3, of: 4, prev: { id: "b" }, next: { id: "e" } });
    expect(placeInAct(fs, units, "e")?.next).toBeUndefined();
    expect(placeInAct(fs, units, "nyama")).toBeNull();
  });
  it("knows its range and the others with the same target, each once", () => {
    const r = relatives(fs[2]!, fs);
    expect(r.range.map((x) => x.id)).toEqual(["d"]);
    expect(r.sameTarget.map((x) => x.id)).toEqual(["b", "a", "e"]);
  });
});

it("counts whole years and cuts long texts at a word", () => {
  expect(yearsBetween("2001-06-09", "2026-12-19")).toBe(25);
  expect(yearsBetween("2026-12-20", "2026-12-19")).toBe(0);
  expect(yearsBetween("2019-12-20", "2026-12-19")).toBe(6);
  expect(clipped("кратък текст")).toBeNull();
  expect(clipped("дума ".repeat(200))).toMatch(/дума…$/);
});
