// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { brokenOn } from "@/lib/broken-since";
import { COMMITTEES } from "@/lib/committees";
import { committeeLists, committeeMarkdown, committeeRows, rowsByAct } from "@/lib/committee-list";
import { getActsLight } from "@/lib/data";
import { digestEntries } from "@/lib/digest";

describe("committee cleanup lists (#70)", () => {
  const acts = getActsLight();
  const lists = committeeLists(acts);

  it("covers every committee, and every act exactly once", () => {
    expect(lists.map((l) => l.id).sort()).toEqual(Object.keys(COMMITTEES.committees).sort());
    // the current assembly's committees first, then any past one (#192)
    const firstPast = lists.findIndex((l) => !l.current);
    if (firstPast >= 0) expect(lists.slice(firstPast).every((l) => !l.current)).toBe(true);
    const listed = lists.flatMap((l) => l.acts.map((a) => a.slug)).sort();
    expect(listed).toEqual(acts.map((a) => a.summary.slug).filter((s) => s in COMMITTEES.acts).sort());
  });

  it("lists every non-signal finding, oldest break first, and counts signals", () => {
    // committees lead curated acts; an automatic act's reviewed finding is in no list
    const breaks = acts
      .filter((a) => a.summary.slug in COMMITTEES.acts)
      .reduce((n, a) => n + a.findings.filter((f) => f.tier !== "signal").length, 0);
    expect(lists.reduce((n, l) => n + l.total, 0)).toBe(breaks);
    for (const a of lists.flatMap((l) => l.acts)) {
      expect(a.breaks.every((f) => f.tier !== "signal")).toBe(true);
      const d = a.breaks.map((f) => brokenOn(f) ?? "9999");
      expect([...d].sort()).toEqual(d);
    }
  });

  it("writes Markdown with one line per break and a permalink each", () => {
    const l = lists.find((x) => x.total > 0)!;
    const md = committeeMarkdown(l, "bg", "2026-12-14", (k) => k);
    expect(md.startsWith(`# ${l.name}`)).toBe(true);
    expect(md.split("\n").filter((s) => s.startsWith("- "))).toHaveLength(l.total);
    expect(md.match(/\/nahodka\//g)).toHaveLength(l.total);
    expect(md).toContain("не правен съвет");
    expect(md).not.toContain("—");
    expect(committeeMarkdown(l, "bg", "2026-12-14", (k) => k, "ot=2015")).toContain(`?komisia=${l.id}&ot=2015`);
  });

  it("names no day where our text starts later than the problem", () => {
    const l = lists.find((x) => x.total > 0)!;
    const f = l.acts.find((a) => a.breaks.length)!.breaks[0]!;
    const of = (timing: unknown) => committeeMarkdown({ ...l, acts: [{ ...l.acts[0]!, breaks: [{ ...f, timing } as typeof f] }] }, "bg", "2026-12-14", (k) => k);
    const unknown = of({ case: "before-coverage" });
    expect(unknown).toContain("не знаем откога не работи");
    expect(unknown).not.toContain("не работи от");
    expect(of(undefined)).toContain("не работи от");
  });

  it("the digest of a committee holds every problem of its list, however many ДВ issues there are", () => {
    for (const l of lists) {
      const e = digestEntries(acts as never, "bg", { only: new Set(l.acts.map((a) => a.slug)), limit: 5, keepProblems: true });
      expect(e.filter((x) => x.kind === "finding"), l.name).toHaveLength(l.total);
    }
  });

  it("groups the rows by act without losing one", () => {
    const rows = committeeRows(lists);
    const groups = rowsByAct(rows);
    expect(groups.flatMap((g) => g.rows)).toHaveLength(rows.length);
    expect(groups.map((g) => g.rows.length)).toEqual([...groups.map((g) => g.rows.length)].sort((a, b) => b - a));
  });
});
