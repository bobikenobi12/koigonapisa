// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, DvIssue, Reference, Unit, Version } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import { skeletonOf } from "@/lib/catalog";
import { pathSlug, parsePathSlug } from "@/lib/legal/path";
import { changeLines, dayBefore, endedRefs, mendsOf, newsFor, newsFrom, placeOf, slugLabel, watchedFrom, type ChangeLog, type NewsFinding } from "@/lib/legal/watch";

const OLD: DvIssue = { year: 2020, number: 1, date: "2020-01-03" };
const A: DvIssue = { year: 2026, number: 50, date: "2026-06-02" };
const B: DvIssue = { year: 2026, number: 90, date: "2026-11-03" };
const SINCE = "2025-12-28";
const ASOF = "2026-12-28";

type V = Partial<Version> & { from: string; to?: string; dv?: DvIssue; type?: Version["cause"]["type"]; was?: string };
const version = ({ from, to, dv = OLD, type = "amended", was, status = "live", text, ...rest }: V): Version =>
  ({ span: { from, ...(to ? { to } : {}) }, status, cause: { type, dv, ...(was ? { from: parsePathSlug(was)! } : {}) }, ...(text ? { text } : {}), ...rest }) as Version;
const unit = (slug: string, ...vs: V[]): Unit => {
  const path = parsePathSlug(slug)!;
  const parent = pathSlug(path.slice(0, -1));
  return { slug, path, label: slugLabel(slug), ...(parent ? { parent } : {}), versions: vs.map(version) } as Unit;
};
const first = (to?: string, text = "Старият текст."): V => ({ from: "2020-01-07", ...(to ? { to } : {}), type: "enacted", text });
const acts = (units: Unit[], references: Reference[] = []) => ({ units, references }) as Pick<Act, "units" | "references">;
const ref = (src: string, tgt: string, from: string, to?: string, more: object = {}): Reference =>
  ({ id: `${src}--${tgt}--${from}`, src: { act: "a", slug: src, label: src, path: [] }, tgt: { act: "a", slug: tgt, label: tgt, path: [] }, kind: "explicit", quote: "", live: { from, ...(to ? { to } : {}) }, ...more }) as unknown as Reference;

const log = (a: Pick<Act, "units" | "references">): ChangeLog => ({ changes: changeLines(a, SINCE), mended: mendsOf(endedRefs(a, SINCE), skeletonOf(a as Act).units) });
const finding = (src: string, tgt: string, dv: DvIssue, more: object = {}): NewsFinding =>
  ({ id: `${src}>${tgt}`, src: { act: "a", slug: src, label: src, path: [] }, tgt: { act: "a", slug: tgt, label: tgt, path: [] }, kind: "repealed", tier: "probable", brokenSince: { date: dv.date, cause: { type: "repealed", dv } }, ...more }) as unknown as NewsFinding;
const news = (slug: string, l: ChangeLog, findings: NewsFinding[] = [], since = SINCE) => newsFor([{ act: "a", slug, since }], { log: () => l, findings, asOf: ASOF, from: SINCE });
const said = (n: ReturnType<typeof news>) => n.map((i) => [i.dv.number, i.follows.flatMap((f) => f.days.flatMap((d) => d.lines.map((c) => `${c.slug} ${c.kind} ${d.from}`)))]);

describe("what an issue did to a provision", () => {
  it("amended: with the day it applies, and not when the words stayed the same", () => {
    const l = log(acts([
      unit("chl-1", first("2026-06-06"), { from: "2026-06-06", dv: A, text: "Новият текст." }),
      unit("chl-2", first("2026-06-06"), { from: "2026-06-06", dv: A, text: "Старият текст." }),
      unit("chl-3", first()),
    ]));
    expect(l.changes).toEqual([{ dv: A, kind: "amended", from: "2026-06-06", slug: "chl-1" }]);
    expect(said(news("chl-1", l))).toEqual([[50, ["chl-1 amended 2026-06-06"]]]);
    expect(news("chl-2", l)).toEqual([]);
    expect(news("chl-3", l)).toEqual([]);
  });

  it("older issues and the act's own first text are no news", () => {
    expect(changeLines(acts([unit("chl-1", { from: "2026-06-06", dv: A, type: "enacted", text: "а" }), unit("chl-2", first("2021-01-01"), { from: "2021-01-01", dv: { year: 2020, number: 99, date: "2020-12-01" }, text: "б" })]), SINCE)).toEqual([]);
  });

  it("repealed: once, also for a part of what is followed and for what it is a part of", () => {
    const l = log(acts([
      unit("chl-1", { ...first("2026-06-06"), text: undefined }, { from: "2026-06-06", to: "2026-11-07", dv: A, type: "repealed", status: "repealed" }, { from: "2026-11-07", dv: B, type: "repealed", status: "repealed" }),
      unit("chl-1/al-1", first("2026-06-06"), { from: "2026-06-06", dv: A, type: "repealed", status: "repealed" }),
      unit("chl-10", first()),
    ]));
    expect(said(news("chl-1", l))).toEqual([[50, ["chl-1 repealed 2026-06-06", "chl-1/al-1 repealed 2026-06-06"]]]);
    expect(said(news("chl-1/al-1", l))).toEqual([[50, ["chl-1/al-1 repealed 2026-06-06"]]]);
    // „чл. 10“ is not in „чл. 1“
    expect(news("chl-10", l)).toEqual([]);
  });

  it("a part hears of its article when it has no line of its own", () => {
    const l = log(acts([unit("chl-1", first("2026-06-06"), { from: "2026-06-06", dv: A, text: "Нов увод:" }), unit("chl-1/t-1", first())]));
    expect(said(news("chl-1/t-1", l))).toEqual([[50, ["chl-1 amended 2026-06-06"]]]);
  });

  it("a change published now and in force later is told with its day", () => {
    const l = log(acts([unit("chl-1", first("2027-01-01"), { from: "2026-11-03", to: "2027-01-01", dv: B, status: "pending", text: "Новият текст." }, { from: "2027-01-01", dv: B, text: "Новият текст." })]));
    expect(l.changes).toEqual([{ dv: B, kind: "amended", from: "2027-01-01", slug: "chl-1" }]);
  });

  it("the whole act has every line, the newest issue first", () => {
    const l = log(acts([unit("chl-1", first("2026-06-06"), { from: "2026-06-06", dv: A, text: "б" }), unit("chl-2", first("2026-11-07"), { from: "2026-11-07", dv: B, type: "repealed", status: "repealed" })]));
    expect(said(news("", l))).toEqual([[90, ["chl-2 repealed 2026-11-07"]], [50, ["chl-1 amended 2026-06-06"]]]);
  });
});

describe("renumbered", () => {
  // ал. 2 becomes ал. 3, ал. 1 becomes ал. 2, a new ал. 1; later ал. 3 is amended
  const l = log(acts([
    unit("chl-5", { from: "2020-01-07", type: "enacted" }),
    unit("chl-5/al-1", first("2026-06-06", "първа"), { from: "2026-06-06", dv: A, type: "inserted", text: "нова" }),
    unit("chl-5/al-2", first("2026-06-06", "втора"), { from: "2026-06-06", dv: A, type: "renumbered", was: "chl-5/al-1", text: "първа" }),
    unit("chl-5/al-3", { from: "2026-06-06", to: "2026-11-07", dv: A, type: "renumbered", was: "chl-5/al-2", text: "втора" }, { from: "2026-11-07", dv: B, text: "втора, изменена" }),
  ]));

  it("the line names the number the text had", () => {
    expect(l.changes.filter((c) => c.kind === "renumbered").map((c) => [c.slug, c.was])).toEqual([["chl-5/al-2", "chl-5/al-1"], ["chl-5/al-3", "chl-5/al-2"]]);
  });

  it("followed before it, the text is followed to its new number", () => {
    const f = { act: "a", slug: "chl-5/al-2", since: "2026-03-01" };
    expect(placeOf(f, l.changes, "2026-06-05")).toBe("chl-5/al-2");
    expect(placeOf(f, l.changes, ASOF)).toBe("chl-5/al-3");
    expect(said(news("chl-5/al-2", l, [], "2026-03-01"))).toEqual([[90, ["chl-5/al-3 amended 2026-11-07"]], [50, ["chl-5/al-3 renumbered 2026-06-06"]]]);
  });

  it("followed after it, the number stays", () => {
    expect(placeOf({ act: "a", slug: "chl-5/al-2", since: ASOF }, l.changes, ASOF)).toBe("chl-5/al-2");
    expect(said(news("chl-5/al-2", l, [], ASOF))).toEqual([[50, ["chl-5/al-2 renumbered 2026-06-06"]]]);
  });

  it("a part goes with its article", () => {
    const moved = [{ dv: A, kind: "renumbered" as const, from: "2026-06-06", slug: "chl-9", was: "chl-8" }];
    expect(placeOf({ act: "a", slug: "chl-8/al-1", since: "2026-01-01" }, moved, ASOF)).toBe("chl-9/al-1");
    expect(placeOf({ act: "a", slug: "chl-80", since: "2026-01-01" }, moved, ASOF)).toBe("chl-80");
  });
});

describe("problems", () => {
  const none: ChangeLog = { changes: [], mended: [] };

  it("one that appeared is told by the issue that made it, to who follows either end", () => {
    const f = finding("chl-7/al-1", "chl-2/al-4", A);
    for (const slug of ["chl-2", "chl-2/al-4", "chl-7", ""]) expect(news(slug, none, [f]).map((i) => [i.dv.number, i.follows[0]!.broke.map((x) => x.id)])).toEqual([[50, [f.id]]]);
    for (const slug of ["chl-20", "chl-2/al-1"]) expect(news(slug, none, [f])).toEqual([]);
  });

  it("not „За проверка“, nor one older than our text, nor one dated before its issue", () => {
    const quiet = [
      finding("chl-7", "chl-2", A, { tier: "signal" }),
      finding("chl-7", "chl-2", A, { brokenSince: { date: A.date, beforeHistory: true, cause: { type: "repealed", dv: A } } }),
      finding("chl-7", "chl-2", A, { brokenSince: { date: "2026-01-01", cause: { type: "repealed", dv: A } } }),
      finding("chl-7", "chl-2", OLD),
    ];
    for (const f of quiet) expect(news("chl-2", none, [f])).toEqual([]);
  });

  it("one that an issue made back to an earlier day is told", () => {
    const f = finding("chl-7", "chl-2", A, { brokenSince: { date: "2026-01-01", cause: { type: "repealed", dv: A } } });
    expect(news("chl-2", { changes: [{ dv: A, kind: "repealed", from: "2026-01-01", slug: "chl-2" }], mended: [] }, [f]).map((i) => i.follows[0]!.broke.length)).toEqual([1]);
  });

  it("is told once, under the most exact place that is followed", () => {
    const f = finding("chl-7", "chl-2/al-4", A);
    const n = newsFor([{ act: "a", slug: "", since: SINCE }, { act: "a", slug: "chl-2", since: SINCE }], { log: () => none, findings: [f], asOf: ASOF, from: SINCE });
    expect(n).toHaveLength(1);
    expect(n[0]!.follows.map((x) => [x.follow.slug, x.broke.length])).toEqual([["chl-2", 1]]);
  });

  const target = unit("chl-2", first("2026-06-06"), { from: "2026-06-06", dv: A, type: "repealed", status: "repealed" });
  const rewritten = unit("chl-7", first("2026-11-07"), { from: "2026-11-07", dv: B, text: "Без препратката." });
  const gone = (more: object = {}) => ref("chl-7", "chl-2", "2020-01-07", "2026-11-07", more);

  it("one that disappeared: the citing text was rewritten and no longer cites what is repealed", () => {
    const l = log(acts([target, rewritten], [gone()]));
    expect(l.mended.map((m) => [m.dv.number, m.src.slug, m.tgt.slug, m.state])).toEqual([[90, "chl-7", "chl-2", "repealed"]]);
    expect(news("chl-2", l).map((i) => [i.dv.number, i.follows[0]!.mended.length])).toEqual([[90, 1], [50, 0]]);
    expect(news("chl-7", l).map((i) => [i.dv.number, i.follows[0]!.mended.length])).toEqual([[90, 1]]);
  });

  it("no problem was there: the cited provision was in force until the same day", () => {
    const same = unit("chl-2", first("2026-11-07"), { from: "2026-11-07", dv: B, type: "repealed", status: "repealed" });
    expect(log(acts([same, rewritten], [gone()])).mended).toEqual([]);
  });

  it("the problem is still there: the new text cites it again, or went on under another number", () => {
    expect(log(acts([target, rewritten], [gone(), ref("chl-7", "chl-2", "2026-11-07")])).mended).toEqual([]);
    const on = unit("chl-8", { from: "2026-11-07", dv: B, type: "renumbered", was: "chl-7", text: "Старият текст." });
    expect(log(acts([target, rewritten, on], [gone(), ref("chl-8", "chl-2", "2026-11-07")])).mended).toEqual([]);
  });

  it("a spent reference (a rule that did its work once) was no problem and is not one solved", () => {
    expect(log(acts([target, rewritten], [gone({ kernel: { scope: "spent" } })])).mended).toEqual([]);
  });
});

describe("days", () => {
  it("a year back, and the log at least from the first follow", () => {
    expect(newsFrom("2028-02-29")).toBe("2027-02-28");
    expect(watchedFrom("2026-12-28")).toBe("2025-12-28");
    expect(watchedFrom("2029-05-01")).toBe("2026-12-01");
    expect(dayBefore("2027-01-01")).toBe("2026-12-31");
  });
});
