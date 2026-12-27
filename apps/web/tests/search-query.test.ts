// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { pathSlug } from "@/lib/legal/path";
import { parseBarePath, parseLooseCitation } from "@/lib/search-cite";
import { cleanQuery, layoutReadings, siteLink, takeDay, takeIssue, takeProblems } from "@/lib/search-query";
import { toCyrillic } from "@/lib/search-text";

const acts = [
  { slug: "zdvp", short: "ЗДвП", title: "Закон за движението по пътищата" },
  { slug: "zzd", short: "ЗЗД", title: "Закон за задълженията и договорите" },
  { slug: "kt", short: "КТ", title: "Кодекс на труда" },
  { slug: "nk", short: "НК", title: "Наказателен кодекс" },
  { slug: "zann", short: "ЗАНН", title: "Закон за административните нарушения и наказания" },
  { slug: "konstitutsiya", short: "КРБ", title: "Конституция на Република България" },
];

describe("a pasted query is cleaned", () => {
  it.each([
    ["<b>неустойка</b>", "неустойка "],
    ["неу\u200bстой\u00adка", "неустойка"],
    ["чл.\u00a045\u00a0ЗЗД", "чл. 45 ЗЗД"],
    ["неустойка\u0000\u0007 ", "неустойка "],
    ["  \t\n", ""],
  ])("%j", (raw, want) => expect(cleanQuery(raw)).toBe(want));
  it("caps the length", () => expect(cleanQuery("а".repeat(100_000))).toHaveLength(200));
});

describe("links and ids", () => {
  it("reads this site's addresses", () => {
    expect(siteLink("https://koigonapisa.bg/nahodka/zlz-chl-101-al-6--r2")).toEqual({ finding: "zlz-chl-101-al-6--r2" });
    expect(siteLink("https://koigonapisa.bg/akt/zdvp/chl-182/al-1?den=2015-01-01")).toEqual({ act: "zdvp", slug: "chl-182/al-1" });
    expect(siteLink("чл. 5")).toBeUndefined();
  });
});

describe("a day", () => {
  it.each([
    ["здвп към 2015", "2015-12-31", "здвп"],
    ["ЗДвП към 01.01.2015", "2015-01-01", "ЗДвП"],
    ["чл. 182 здвп към 1.7.2015 г.", "2015-07-01", "чл. 182 здвп"],
    ["чл. 182 ЗДвП към 15 март 2016", "2016-03-15", "чл. 182 ЗДвП"],
    ["чл. 182 здвп 2015", "2015-12-31", "чл. 182 здвп"],
    ["гпк в сила на 2018-05-01", "2018-05-01", "гпк"],
    ["чл. 446 ГПК през февруари 2020 г.", "2020-02-29", "чл. 446 ГПК"],
  ])("%s", (q, day, rest) => expect(takeDay(q)).toMatchObject({ day, rest }));
  it("does not invent one", () => {
    for (const q of ["чл. 45 ЗЗД", "31.02.2015 здвп", "2015"]) expect(takeDay(q), q).toBeUndefined();
  });
});

describe("an issue of Държавен вестник", () => {
  it.each(["ДВ бр. 55 2026", "ДВ, бр. 55 от 2026 г.", "бр. 55/2026", "дв 55/2026", "държавен вестник брой 55 от 2026", "dv br 55 2026", "обн. ДВ. бр.55 от 5 март 2026г."])("%s", (q) => expect(takeIssue(q)).toEqual({ year: 2026, number: 55, rest: "" }));
  it("keeps the act beside it", () => expect(takeIssue("здвп дв бр. 55 от 2026")).toMatchObject({ number: 55, rest: "здвп" }));
  it("is not read out of other numbers", () => {
    for (const q of ["чл. 45 здвп 2015", "глоба 100 лв", "здвп 55 2026"]) expect(takeIssue(q), q).toBeUndefined();
  });
});

describe("problems asked for", () => {
  it("leaves the act", () => {
    expect(takeProblems("проблеми в здвп")).toBe("здвп");
    expect(takeProblems("неработещи препратки ЗППЦК")).toBe("ЗППЦК");
    expect(takeProblems("здвп")).toBeUndefined();
  });
});

describe("the wrong keyboard layout", () => {
  it.each([
    ["kewijfxud", "неустойка"],
    ["polm", "здвп"],
    ["nezakonen stroev", "незаконен строеж"],
    ["кевийфьуд", "неустойка"],
    ["юауз", "здвп"],
  ])("%s → %s", (typed, meant) => expect(layoutReadings(typed)).toContain(meant));
  it("has nothing to say about mixed text", () => expect(layoutReadings("чл 45 zzd")).toEqual([]));
});

describe("citations as they are really typed", () => {
  const at = (q: string) => {
    const c = parseLooseCitation(q, acts);
    return c ? `${c.act.slug}/${pathSlug(c.path)}` : null;
  };
  it.each([
    ["чл189з здвп", "zdvp/chl-189z"],
    ["ал 2 т 1 чл 5 здвп", "zdvp/chl-5/al-2/t-1"],
    ["т. 1, ал. 2, чл. 5 ЗДвП", "zdvp/chl-5/al-2/t-1"],
    ["ал. 1 на чл. 45 от ЗЗД", "zzd/chl-45/al-1"],
    ["чл.45,ал.1ззд", "zzd/chl-45/al-1"],
    ["чл.45ззд", "zzd/chl-45"],
    ["зздчл45", "zzd/chl-45"],
    ["член 45, алинея първа от ЗЗД", "zzd/chl-45/al-1"],
    ["чл. 45 (1) ЗЗД", "zzd/chl-45/al-1"],
    ["чл. 45 ал. 1 изр. 1 ЗЗД", "zzd/chl-45/al-1"],
    ["чл. 343 „б“ НК", "nk/chl-343b"],
    ["чл. 343 б НК", "nk/chl-343b"],
    ["чл. 5 в НК", "nk/chl-5"],
    ["чл. 59 З.А.Н.Н.", "zann/chl-59"],
    ["чл. 110-112 ззд", "zzd/chl-110"],
    ["чл. 110 – 112 ЗЗД", "zzd/chl-110"],
    ["чл. 110 и 111 ЗЗД", "zzd/chl-110"],
    ["чл. 49 във вр. с чл. 45 ЗЗД", "zzd/chl-49"],
    ["чл. 49 вр. чл. 45 от ЗЗД", "zzd/chl-49"],
    ["какво пише в чл. 45 от ЗЗД", "zzd/chl-45"],
    ["съгласно чл. 59 от ЗАНН", "zann/chl-59"],
    ["чл. 45 от Закона за задълженията и договорите (ЗЗД)", "zzd/chl-45"],
    ["ЗЗД - чл. 45", "zzd/chl-45"],
    ["ЗЗД, чл. 45", "zzd/chl-45"],
    ["4l 45 zzd", "zzd/chl-45"],
    ["cl 45 zzd", "zzd/chl-45"],
    ["чл. 45 ззд обезщетение", "zzd/chl-45"],
    ["параграф 1 др здвп", "zdvp/dr/par-1"],
    ["чл. 343б, ал. 1, б. „а“ НК", "nk/chl-343b/al-1/b-a"],
    ["чл 5 ал 4 конституция", "konstitutsiya/chl-5/al-4"],
  ])("%s", (q, want) => expect(at(q)).toBe(want));
  it("leaves an amending act's § alone", () => expect(at("§5 от ПЗР на ЗИД на ЗЗД")).toBeNull());
  it("reads a path without an act", () => {
    expect(pathSlug(parseBarePath("чл189з")!)).toBe("chl-189z");
    expect(pathSlug(parseBarePath("189з")!)).toBe("chl-189z");
    expect(parseBarePath("189")).toBeNull();
    expect(parseBarePath("чл. 5 глоба")).toBeNull();
  });
});

describe("transliteration of chat spelling", () => {
  it("reads 4 and 6 inside words, and leaves codes alone", () => {
    expect(toCyrillic("samora4no zave6tanie")).toBe("саморачно завещание");
    expect(toCyrillic("razre6enie")).toBe("разрешение");
    expect(toCyrillic("neustoyka")).toBe("неустойка");
    expect(toCyrillic("covid19")).toBe("covid19");
  });
});
