// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, DvIssue, Unit, Version } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import { checkCitation } from "@/lib/legal/check";
import { checkDecree } from "@/lib/legal/decree";
import { hasLeva, readInEuro } from "@/lib/legal/leva";
import { wholeSpan } from "@/lib/legal/newest-change";
import { decreeReport } from "@/lib/legal/report";
import { toolGetProvision } from "@/lib/mcp-tools";
import { demoDataset } from "./helpers";

const DV16: DvIssue = { year: 2016, number: 13, date: "2016-02-16" };
const DV23: DvIssue = { year: 2023, number: 88, date: "2023-10-20" };
const DV25: DvIssue = { year: 2025, number: 9, date: "2025-02-01" };
type Seg = Unit["path"][number];
const live = (from: string, dv: DvIssue, text: string, to?: string): Version => ({ span: { from, ...(to ? { to } : {}) }, status: "live", cause: { type: "amended", dv }, text });
const unit = (slug: string, path: Seg[], label: string, ...versions: Version[]): Unit => ({ slug, path, label, versions });
const art: Seg = { t: "art", n: 20 };
const para: Seg = { t: "para", n: 4 };
const item = (n: number): Seg => ({ t: "item", n });

/** чл. 20, ал. 4 ЗОП: the opening words of 2016, the amounts of 2024. */
const lead = unit("chl-20/al-4", [art, para], "чл. 20, ал. 4", live("2016-04-15", DV16, "Възложителите могат да възлагат директно поръчки, по-малки от:"));
const point = (n: number, was: string, now: string) =>
  unit(`chl-20/al-4/t-${n}`, [art, para, item(n)], `чл. 20, ал. 4, т. ${n}`, live("2016-04-15", DV16, was, "2024-01-01"), live("2024-01-01", DV23, now));
const points = [point(1, "50 000 лв. – при строителство;", "80 000 лв. – при строителство;"), point(2, "70 000 лв. – при услуги.", "100 000 лв. – при услуги.")];
const own = lead.versions[0]!;

describe("since when a provision reads as it is shown", () => {
  it("is the newest change of its parts, and ends with the next one", () => {
    expect(wholeSpan(own, points, "2026-12-28")).toEqual({ from: "2024-01-01", dv: DV23 });
    expect(wholeSpan(own, points, "2020-01-01")).toEqual({ from: "2016-04-15", to: "2024-01-01", dv: DV16 });
  });

  it("is its own when it is newer, or has no parts", () => {
    expect(wholeSpan(live("2025-02-05", DV25, "Нови думи:"), points, "2026-12-28")).toEqual({ from: "2025-02-05", dv: DV25 });
    expect(wholeSpan(own, [], "2026-12-28")).toEqual({ from: "2016-04-15", dv: DV16 });
  });

  it("moves with a part that was repealed or struck since", () => {
    const struck = (status: "repealed" | "voided", more: Partial<Version> = {}): Unit => ({ ...points[1]!, versions: [{ ...points[1]!.versions[0]! }, { ...points[1]!.versions[1]!, span: { from: "2024-01-01", to: "2025-02-05" } }, { span: { from: "2025-02-05" }, status, cause: { type: status === "voided" ? "ks-voided" : "repealed", dv: DV25 }, ...more }] });
    expect(wholeSpan(own, [points[0]!, struck("repealed")], "2026-12-28")).toEqual({ from: "2025-02-05", dv: DV25 });
    expect(wholeSpan(own, [points[0]!, struck("voided", { struckFrom: "2025-02-04" })], "2026-12-28")).toEqual({ from: "2025-02-04", dv: DV25 });
  });

  it("a part struck before our text begins does not take the day our text begins", () => {
    const seed = live("2026-11-03", { year: 2026, number: 99, date: "2026-10-30" }, "Текст:");
    const old = (more: Partial<Version>): Unit => unit("chl-20/al-4/t-5", [art, para, item(5)], "т. 5", { span: { from: "2026-11-03" }, status: "voided", cause: { type: "ks-voided", dv: { year: 2012, number: 49, date: "2012-06-29" } }, ...more });
    for (const part of [old({}), old({ struckFrom: "2012-07-03" })]) expect(wholeSpan(seed, [part], "2026-12-28")).toEqual({ from: "2026-11-03", dv: seed.cause.dv });
  });

  it("a part renumbered away moves the day, without an issue when none is known; the same words again do not", () => {
    const gone = unit("chl-20/al-4/t-3", [art, para, item(3)], "т. 3", live("2016-04-15", DV16, "трето.", "2022-01-01"));
    expect(wholeSpan(own, [gone], "2026-12-28")).toEqual({ from: "2022-01-01" });
    const same = unit("chl-20/al-4/t-3", [art, para, item(3)], "т. 3", live("2016-04-15", DV16, "трето.", "2022-01-01"), live("2022-01-01", DV23, "трето."));
    expect(wholeSpan(own, [same], "2026-12-28").from).toBe("2016-04-15");
  });
});

describe("amounts in leva", () => {
  it("are told from the word alone and from the rate", () => {
    for (const x of ["глоба 50 лв.", "глоба от 1000 до 3000 лева", "пет хил. лв.", "двадесет и пет лева", "1000 (хиляда) лева", "100\u00a0лв."]) expect(hasLeva(x), x).toBe(true);
    for (const x of ["сума в левове", "50 евро", "1 евро = 1,95583 лева", "българския лев", undefined]) expect(hasLeva(x), String(x)).toBe(false);
  });

  it("are read in euro from 2026 on, in a text from before it", () => {
    expect(readInEuro([lead, ...points], "2026-01-01")).toBe(true);
    expect(readInEuro([lead, ...points], "2025-12-31")).toBe(false);
    expect(readInEuro([lead], "2026-01-01")).toBe(false);
    const late = unit("chl-1", [{ t: "art", n: 1 }], "чл. 1", live("2026-06-01", { year: 2026, number: 50, date: "2026-05-29" }, "до 1 януари 2026 г. – 50 лв."));
    expect(readInEuro([late], "2026-12-28")).toBe(false);
  });
});

describe("the answers", () => {
  const demo = demoDataset();
  const host = demo.acts[0]!;
  const withRule = { ...demo.acts[1]!, summary: { ...demo.acts[1]!.summary, slug: "zverb", short: "ЗВЕРБ", title: "Закон за въвеждане на еврото" } } as Act;
  const act: Act = { ...host, summary: { ...host.summary, slug: "zop", short: "ЗОП", title: "Закон за обществените поръчки", status: "in-force" }, units: [lead, ...points], references: [], findings: [] };
  const index = { ...demo.index, asOf: "2026-12-28" };
  const ds = { index, acts: [act, withRule] };
  const ask = (day: string, d = ds) => checkCitation(d, "чл. 20, ал. 4 от ЗОП", day, "2026-12-28");

  it("the checker gives the day and the issue of the amounts it prints, and the rule for leva", () => {
    expect(ask("2026-12-28")).toMatchObject({ verdict: "ok", version: { from: "2024-01-01" }, source: { role: "version", dv: DV23 }, euro: { label: "чл. 11, ал. 2 от ЗВЕРБ" } });
    expect(ask("2020-01-01")).toMatchObject({ version: { from: "2016-04-15", to: "2024-01-01" }, source: { dv: DV16 } });
    expect(ask("2020-01-01")).not.toHaveProperty("euro");
    expect(ask("2026-12-28", { index, acts: [act] })).not.toHaveProperty("euro");
  });

  it("a change missing from one amount is a change missing from the provision, on its days only", () => {
    const [first, ...rest] = points[1]!.versions;
    const short = { index, acts: [{ ...act, units: [lead, points[0]!, { ...points[1]!, versions: [first!, ...rest.map((v) => ({ ...v, consolidation: "partial" as const }))] }] }, withRule] };
    expect(ask("2026-12-28", short)).toMatchObject({ version: { from: "2024-01-01", partial: true } });
    expect(JSON.stringify(ask("2020-01-01", short))).not.toContain("partial");
    expect(JSON.stringify(ask("2026-12-28"))).not.toContain("partial");
    expect(JSON.stringify(toolGetProvision(short, "zop", "chl-20/al-4", "2026-12-28"))).toContain("missingChange");
    expect(JSON.stringify(toolGetProvision(ds, "zop", "chl-20/al-4", "2026-12-28"))).not.toContain("missingChange");
  });

  it("the decree report gives the same, and says that an amount changed since", () => {
    const r = checkDecree(ds, "чл. 20, ал. 4 от ЗОП", "2020-01-01", "2026-12-28");
    if (r.type !== "decree") throw new Error(r.type);
    expect(r.links[0]!.later).toEqual([{ when: "today", date: "2026-12-28", verdict: "ok", amended: DV23 }]);
    const now = checkDecree(ds, "чл. 20, ал. 4 от ЗОП", "2025-01-01", "2026-12-28");
    if (now.type !== "decree") throw new Error(now.type);
    expect(now.links[0]!.later).toEqual([]);
    expect(decreeReport(now, { lang: "bg" }).rows[0]).toMatchObject({ version: { from: "2024-01-01" }, source: { dv: DV23 } });
  });

  it("get_provision keeps the provision's own span and adds the last change", () => {
    const got = JSON.parse(JSON.stringify(toolGetProvision(ds, "zop", "chl-20/al-4", "2026-12-28"))) as object;
    expect(JSON.stringify(got)).toContain('"versionSpan":{"from":"2016-04-15"}');
    expect(JSON.stringify(got)).toContain('"lastChange":{"from":"2024-01-01","dv":{"year":2023');
  });
});
