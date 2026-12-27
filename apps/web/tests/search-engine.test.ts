// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The whole engine (lib/search-engine.ts) on a small corpus made up here. */

import { describe, expect, it } from "vitest";
import type { Act, Finding } from "@murtvi/schema";
import { searchIndex } from "@/lib/search";
import { searchAll, type EngineContext, type EngineOptions } from "@/lib/search-engine";
import { demoDataset } from "./helpers";

const template = demoDataset().acts[0]!;
const dv = { year: 2020, number: 10, date: "2020-02-04" };
type V = [text: string, from: string, to?: string];

function act(slug: string, short: string, title: string, kind: string, units: Record<string, V[]>): Act {
  const seg = (s: string) => s.split("/").map((x) => ({ t: x.startsWith("al-") ? "para" : x.startsWith("t-") ? "item" : "art", n: x.replace(/^[a-z]+-/, "") }));
  return {
    ...template,
    summary: { ...template.summary, slug, short, title, kind, curation: "curated", status: "in-force" },
    timeline: [{ ...template.timeline[0]!, dv, change: "amend" }],
    findings: [],
    references: [],
    units: Object.entries({ ...Object.fromEntries(Object.keys(units).map((k) => [k.split("/")[0]!, []])), ...units }).sort(([a], [b]) => (a.split("/")[0] === b.split("/")[0] ? a.localeCompare(b) : 0)).map(([s, vs]: [string, V[]]) => ({
      ...template.units[0]!,
      slug: s,
      path: seg(s),
      label: s.replace(/chl-/, "чл. ").replace(/\/al-/, ", ал. ").replace(/\/t-/, ", т. "),
      heading: undefined,
      parent: s.includes("/") ? s.split("/")[0] : undefined,
      versions: vs.map(([text, from, to]) => ({ ...template.units[0]!.versions[0]!, status: "live", text, span: { from, ...(to ? { to } : {}) } })),
    })),
  } as unknown as Act;
}

const acts = [
  act("zdvp", "ЗДвП", "Закон за движението по пътищата", "zakon", {
    "chl-5": [["Всеки участник в движението е длъжен да не създава опасности.", "2000-01-01"]],
    "chl-150": [["Водачът трябва да притежава свидетелство за управление.", "2000-01-01"]],
    "chl-182/al-1": [["Водач, който превиши разрешената скорост, се наказва с глоба.", "2000-01-01"]],
    "chl-182/al-2": [["Водач, който превиши разрешената скорост извън населено място, се наказва с глоба.", "2000-01-01"]],
    "chl-190": [["Старият ред за фотоапаратите.", "2000-01-01", "2010-01-01"], ["Нов ред.", "2010-01-01"]],
  }),
  act("zst", "ЗС", "Закон за статистиката", "zakon", { "chl-1": [["Законът урежда статистиката.", "2000-01-01"]], "chl-5": [["Данните са тайна.", "2000-01-01"]] }),
  act("nk", "НК", "Наказателен кодекс", "kodeks", { "chl-343": [["Който при управление на превозно средство превиши скорост и причини смърт, се наказва с лишаване от свобода.", "2000-01-01"]] }),
];
const finding = { ...template.findings[0], ...demoDataset().acts.flatMap((a) => a.findings)[0], id: "zdvp--f1", act: "zdvp", src: { act: "zdvp", slug: "chl-182/al-1", label: "чл. 182, ал. 1" }, tgt: { act: "zdvp", slug: "chl-5", label: "чл. 5" } } as unknown as Finding;
const findings = [finding];
const ctx: EngineContext = {
  index: searchIndex(acts, "2026-01-01"),
  findings: () => findings,
  issues: () => new Map([["2020-10", { dv, acts: [{ act: "zdvp", change: "amend" }] }]]) as never,
  heldBack: () => [{ title: "Закон за деноминация на лева", short: "ЗДЛ" }],
};
const ask = (q: string, o: EngineOptions = {}) => searchAll(ctx, q, o);
const hits = (q: string, o: EngineOptions = {}) => ask(q, o).hits.map((h) => `${h.act}/${h.slug}`);

describe("what a query says besides its words", () => {
  it("a day, only beside an act or a citation", () => {
    expect(ask("чл. 5 здвп към 2015")).toMatchObject({ day: "2015-12-31", jump: { act: "zdvp", slug: "chl-5", exact: true } });
    expect(ask("здвп към 01.02.2015")).toMatchObject({ day: "2015-02-01", acts: [{ slug: "zdvp" }] });
    expect(ask("скорост 2015").day).toBeUndefined();
  });
  it("an issue of ДВ and the acts it changed", () => {
    expect(ask("ДВ бр. 10 от 2020")).toMatchObject({ top: "issue", issue: { year: 2020, number: 10, date: "2020-02-04", acts: [{ slug: "zdvp" }] } });
    expect(ask("дв бр. 99/2020").issue?.acts).toEqual([]);
  });
  it("the wrong keyboard layout", () => {
    expect(ask("ghfdj", {}).hits).toEqual([]);
    for (const q of ["скорост", "глоба"]) expect(ask(q).layout).toBeUndefined();
  });
  it("an address or an id of the site", () => {
    expect(ask("https://koigonapisa.bg/akt/zdvp/chl-5")).toMatchObject({ top: "jump", jump: { slug: "chl-5" } });
    expect(ask("zdvp--f1")).toMatchObject({ top: "finding", findings: [{ id: "zdvp--f1" }] });
  });
});

describe("acts the corpus does not have", () => {
  it("are named, and no other act with their letters is opened for them", () => {
    const r = ask("чл. 79 ЗС");
    expect(r.outside).toMatchObject([{ short: "ЗС", reason: "not-covered" }]);
    expect(r.jump).toBeUndefined();
  });
  it("a held-back act says so", () => {
    expect(ask("закон за деноминация на лева").outside).toMatchObject([{ short: "ЗДЛ", reason: "held-back" }]);
  });
});

describe("a citation without an act", () => {
  it("lists the article in the acts that have it", () => {
    const r = ask("чл. 5");
    expect(r.provisions.map((p) => p.act).sort()).toEqual(["zdvp", "zst"]);
    expect(r.jump).toBeUndefined();
  });
});

describe("the hits", () => {
  it("find the law's words for an everyday one", () => {
    const r = ask("шофьорска книжка");
    expect(r.hits[0]).toMatchObject({ act: "zdvp", slug: "chl-150" });
    expect(r.also).toContain("свидетелство за управление");
  });
  it("group by article and say how many more match", () => {
    expect(hits("превиши скорост").filter((h) => h.startsWith("zdvp/chl-182"))).toHaveLength(2);
    const r = ask("превиши скорост", { group: "article" });
    expect(r.hits.filter((h) => h.slug.startsWith("chl-182"))).toMatchObject([{ more: 1 }]);
    expect(r.total).toBe(2);
  });
  it("filter by act, kind, force and problems", () => {
    expect(hits("превиши скорост", { acts: ["nk"] })).toEqual(["nk/chl-343"]);
    expect(hits("превиши скорост", { kinds: ["kodeks"] })).toEqual(["nk/chl-343"]);
    expect(hits("превиши скорост", { live: false })).toEqual([]);
    expect(hits("превиши скорост", { acts: ["няма"] })).toEqual([]);
    // чл. 182 has a problem in it, НК чл. 343 none.
    expect(hits("превиши скорост", { problems: true }).every((h) => h.startsWith("zdvp/chl-182"))).toBe(true);
    expect(hits("превиши скорост", { problems: true })).not.toHaveLength(0);
  });
  it("say how many problems their article has", () => {
    expect(ask("превиши скорост").hits.find((h) => h.slug === "chl-182/al-2")?.problems).toBe(1);
  });
  it("give the day an old text was in force", () => {
    const h = ask("фотоапаратите").hits[0]!;
    expect(h).toMatchObject({ slug: "chl-190", historic: true });
    expect(h.day! >= "2000-01-01" && h.day! < "2010-01-01").toBe(true);
  });
  it("mark the words found, whatever their form", () => {
    const h = ask("скорости").hits[0]!;
    expect(h.marks.map(([a, b]) => h.snippet.slice(a, b))).toContain("скорост");
  });
});

describe("odd input", () => {
  it.each(["", "   ", "((((", "\u0000\u0001", "😀", "„“", "%", "\\", "а".repeat(5000), "<script>alert(1)</script>", "чл.", "§", "NaN", "__proto__", "constructor", "toString здвп"])("answers %j", (q) => {
    for (const prefix of [false, true]) expect(() => ask(q, { prefix, group: "article" })).not.toThrow();
  });
});
