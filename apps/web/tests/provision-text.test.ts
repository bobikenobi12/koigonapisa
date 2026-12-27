// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, Unit, Version } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import { parsePathSlug, type Seg } from "@/lib/legal/path";
import { axisStart, compareOn, historyOf, neighbours } from "@/lib/provision-history";
import { lastTextBy, markerOf, partsOn, plainTextOn, tableOn } from "@/lib/provision-text";
import { incomingLines, incomingRef, incomingTo } from "@/lib/incoming";
import { refMarkAt } from "@/lib/legal/ref-mark";

const dv = (year: number, number: number) => ({ year, number, date: `${year}-01-01` });
type V = [from: string, status: Version["status"], text: string | undefined, year: number];
const unit = (slug: string, ...vs: V[]): Unit =>
  ({
    slug,
    path: parsePathSlug(slug) as Seg[],
    label: slug,
    ...(slug.includes("/") ? { parent: slug.slice(0, slug.lastIndexOf("/")) } : {}),
    versions: vs.map(([from, status, text, year], i) => ({ span: { from, ...(vs[i + 1] ? { to: vs[i + 1]![0] } : {}) }, status, cause: { type: status === "repealed" ? "repealed" : i ? "amended" : "enacted", dv: dv(year, 1) }, ...(text === undefined ? {} : { text }) })),
  }) as unknown as Unit;

// as чл. 58г ЗАНН: the article has no words, its алинеи do
const article = [
  unit("chl-58g", ["2010-01-01", "live", "", 2010]),
  unit("chl-58g/al-1", ["2010-01-01", "live", "Първа алинея:", 2010], ["2015-01-01", "live", "Първа нова алинея:", 2015]),
  unit("chl-58g/al-1/t-1", ["2010-01-01", "live", "точка", 2010]),
  unit("chl-58g/al-1/t-1/b-a", ["2012-01-01", "live", "буква", 2012]),
  unit("chl-58g/al-2", ["2010-01-01", "live", "Втора.", 2010], ["2020-01-01", "repealed", undefined, 2020]),
];

describe("the text of a provision on a day", () => {
  it("numbers each part as the law prints it", () => {
    const m = (slug: string) => markerOf(parsePathSlug(slug)!);
    expect([m("chl-5/al-3"), m("chl-5/al-3a"), m("chl-5/t-12a"), m("chl-5/t-1/b-v"), m("chl-5/t-1/b-gg"), m("chl-5")]).toEqual(["(3)", "(3а)", "12а.", "в)", "гг)", ""]);
  });

  it("an article made of алинеи has their text", () => {
    expect(plainTextOn(article, "2011-01-01")).toBe("(1) Първа алинея:\n1. точка\n(2) Втора.");
    expect(plainTextOn(article, "2026-01-01")).toBe("(1) Първа нова алинея:\n1. точка\nа) буква");
    expect(partsOn(article, "2009-01-01")).toHaveLength(1);
    expect(plainTextOn(article, "2009-01-01")).toBeUndefined();
  });

  it("finds the last words of a repealed one, whole again on the day before the last part went", () => {
    const gone = [unit("chl-1", ["2000-01-01", "live", "", 2000], ["2012-01-01", "repealed", undefined, 2012]), unit("chl-1/al-1", ["2000-01-01", "live", "А", 2000], ["2010-01-01", "repealed", undefined, 2010]), unit("chl-1/al-2", ["2000-01-01", "live", "Б", 2000], ["2012-01-01", "repealed", undefined, 2012])];
    expect(lastTextBy(gone, "2020-01-01")).toEqual({ text: "(2) Б", until: "2012-01-01" });
  });

  it("puts the cells of an annex in their places", () => {
    const t = [
      unit("pril", ["2000-01-01", "live", "", 2000]),
      unit("pril/kol-1", ["2000-01-01", "live", "Вид", 2000]),
      unit("pril/kol-2", ["2000-01-01", "live", "Такса", 2000]),
      unit("pril/t-1", ["2000-01-01", "live", "", 2000]),
      unit("pril/t-1/kol-1", ["2000-01-01", "live", "книга", 2000]),
      unit("pril/t-1/kol-2", ["2000-01-01", "live", "5 лв.", 2000]),
      unit("pril/red-2", ["2000-01-01", "live", "", 2000]),
      unit("pril/red-2/kol-2", ["2000-01-01", "live", "7 лв.", 2000]),
    ];
    expect(tableOn(t, "2001-01-01")).toEqual({
      columns: ["", "Вид", "Такса"],
      rows: [
        { key: "pril/t-1", cells: ["1.", "книга", "5 лв."] },
        { key: "pril/red-2", cells: ["", "", "7 лв."] },
      ],
    });
    expect(tableOn(article, "2011-01-01")).toBeUndefined();
  });
});

describe("how a provision changed", () => {
  it("one entry for each day and issue, only with what changed", () => {
    const h = historyOf(article);
    expect(h.map((e) => [e.day, e.first, e.parts.map((p) => `${p.slug.split("/").at(-1)} ${p.kind}`)])).toEqual([
      ["2010-01-01", true, ["al-1 inserted", "t-1 inserted", "al-2 inserted"]],
      ["2012-01-01", false, ["b-a inserted"]],
      ["2015-01-01", false, ["al-1 amended"]],
      ["2020-01-01", false, ["al-2 repealed"]],
    ]);
    expect(h[3]!.parts[0]!.before).toBe("Втора.");
  });

  it("the days between publication and force are not a change", () => {
    const u = unit("chl-2", ["2020-01-01", "pending", "нов", 2020], ["2020-02-01", "live", "нов", 2020]);
    expect(historyOf([u]).map((e) => e.day)).toEqual(["2020-02-01"]);
  });

  it("compares two days part by part and names what is the same", () => {
    const c = compareOn(article, "2010-06-01", "2021-01-01");
    expect(c.changed.map((x) => x.slug)).toEqual(["chl-58g/al-1", "chl-58g/al-1/t-1/b-a", "chl-58g/al-2"]);
    expect(c.changed[0]!.runs!.some((r) => r.op === "ins" && r.text.startsWith("нова"))).toBe(true);
    expect(c.same).toEqual(["chl-58g/al-1/t-1"]);
  });

  it("the neighbours are the provisions of the same kind that existed that day", () => {
    const all = [unit("chl-1", ["2000-01-01", "live", "А", 2000]), unit("chl-1a", ["2010-01-01", "live", "Б", 2010]), unit("chl-2", ["2000-01-01", "live", "В", 2000])];
    expect(neighbours(all, all[2]!, "2020-01-01").prev?.slug).toBe("chl-1a");
    expect(neighbours(all, all[2]!, "2005-01-01").prev?.slug).toBe("chl-1");
    expect(neighbours(article, article[1]!, "2015-01-01").next?.slug).toBe("chl-58g/al-2");
  });
});

describe("the references that lead to a provision", () => {
  const ref = (id: string, tgt: string, kernel?: object) =>
    ({ id, src: { act: "a", slug: "chl-1", label: "чл. 1 от А", path: [] }, tgt: { act: "b", slug: tgt, label: "", path: tgt ? parsePathSlug(tgt) : [] }, kind: "explicit", quote: "x", live: { from: "2000-01-01" }, ...(kernel ? { kernel } : {}) }) as never;
  const lines = incomingLines({ references: [ref("r1", "chl-5/al-1", { theorem: "T", index: 3, verdict: "ok" }), ref("r2", "chl-50"), ref("r3", "", { scope: "act" })] } as Pick<Act, "references">).get("b")!;

  it("a part of it counts, a longer number does not", () => {
    expect(incomingTo(lines, "chl-5").map((l) => l[4])).toEqual(["r1"]);
  });

  it("are marked exactly as in the text they stand in", () => {
    const mark = (i: number) => refMarkAt({ ...incomingRef("b", lines[i]!), kind: "explicit", quote: "" }, [], undefined, "2026-12-19", "2026-12-19").mark;
    expect([mark(0), mark(1), mark(2)]).toEqual(["ok", "unchecked", "scope"]);
  });
});

describe("the axis of a provision's time", () => {
  it("begins with the year of its first text", () => {
    expect(axisStart("2021-12-23", "2026-12-19", "2026-12-19")).toBe("2021-01-01");
  });
  it("is never shorter than three years, and holds an earlier day asked for", () => {
    expect(axisStart("2026-05-06", "2026-12-19", "2026-12-19")).toBe("2023-01-01");
    expect(axisStart("2021-12-23", "2015-01-01", "2026-12-19")).toBe("2015-01-01");
  });
});
