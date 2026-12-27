// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The pure parts of the search interface: addresses, filters, the rows of the box and the palette. */

import { describe, expect, it } from "vitest";
import { articleSlug, lawHref, searchHref, shortTrail, withoutAct } from "@/components/search/address";
import { parseFilters } from "@/components/search/parse";
import { optionsOf } from "@/components/search/options";
import type { InstantResult } from "@/components/search/use-search";

const known = (s: string) => ["zdvp", "nk"].includes(s);
const none = { act: [], kind: [], problems: false };

describe("the address of a search", () => {
  it("keeps the query as typed, quotes and operators too", () => {
    for (const q of ["„добри нрави“ „закон“", "наем ИЛИ аренда", "кражба -взлом", "78/3 ГПК", '"a & b" + c'])
      expect(new URL(searchHref(q), "https://x").searchParams.get("q")).toBe(q);
  });

  it("writes the filters as the API reads them, and reads them back", () => {
    const f = { act: ["zdvp", "nk"], kind: ["zakon" as const], status: "historic" as const, problems: true, den: "2012-01-01" };
    const href = searchHref("глоба", f, 3);
    expect(href).toContain("&act=zdvp,nk&kind=zakon&status=historic&problems=1&den=2012-01-01&page=3");
    expect(parseFilters(Object.fromEntries(new URL(href, "https://x").searchParams), known)).toEqual(f);
  });

  it("lets go of what nobody knows", () => {
    expect(parseFilters({ act: "nyama", kind: "nyama", status: "nyama", problems: "da", den: "2026-02-31" }, known)).toEqual(none);
    expect(parseFilters({ act: ["zdvp", "nk,zdvp"] }, known).act).toEqual(["zdvp", "nk"]);
  });

  it("finds the article of a provision", () => {
    expect(["chl-5/al-2/t-1", "chl-5", "pzr/par-3/al-1"].map(articleSlug)).toEqual(["chl-5", "chl-5", "pzr/par-3"]);
    expect(lawHref("zdvp", "chl-5", "2015-12-31")).toBe("/akt/zdvp/chl-5?den=2015-12-31");
  });
});

describe("a query without its act", () => {
  const zzd = { short: "ЗЗД", title: "Закон за задълженията и договорите" };
  it("cuts the abbreviation or the full name, with its preposition", () => {
    expect(withoutAct("ззд давност", zzd)).toBe("давност");
    expect(withoutAct("давност в ЗЗД", zzd)).toBe("давност");
    expect(withoutAct("неустойка Закон за задълженията и договорите", zzd)).toBe("неустойка");
  });
  it("says nothing when the act is named another way", () => expect(withoutAct("неустойка по договорите", zzd)).toBeUndefined());
});

it("names the parts above a provision shortly, one of each kind", () => {
  const names = (...labels: string[]) => shortTrail(labels.map((label) => ({ label }))).map((s) => s.name);
  expect(names("част първа", "част първа, глава трета", "част първа, глава трета, раздел II")).toEqual(["част първа", "глава трета", "раздел II"]);
  expect(names("част пета", "глава първа „а“", "глава първа „а“, раздел II", "глава първа „б“")).toEqual(["част пета", "глава първа „б“"]);
});

describe("the rows under a search field", () => {
  const t = (k: string, v?: Record<string, string | number>) => (v ? `${k} ${Object.values(v).join(" ")}` : k);
  const base: InstantResult = { query: "x", acts: [], provisions: [], findings: [], hits: [], total: 0 };
  const hit = (slug: string, more: object = {}) => ({ act: "zdvp", short: "ЗДвП", slug, label: slug, snippet: "текст", marks: [], historic: false, trail: [], score: 1, ...more }) as InstantResult["hits"][number];
  const rows = (r: Partial<InstantResult>) => optionsOf({ ...base, ...r }, t).map((o) => `${o.group} ${o.href}`);

  it("carries the day the query names, and the day of an old text", () => {
    expect(rows({ day: "2015-12-31", acts: [{ slug: "zdvp", short: "ЗДвП", title: "", automatic: false }] })).toEqual(["acts /akt/zdvp?den=2015-12-31"]);
    expect(rows({ hits: [hit("chl-1", { historic: true, day: "2001-01-01" }), hit("chl-2")], total: 2 })).toEqual(["texts /akt/zdvp/chl-1?den=2001-01-01", "texts /akt/zdvp/chl-2"]);
  });

  it("offers the act, not a dead address, when it has nothing near the citation", () => {
    const jump = { act: "zdvp", slug: "chl-999", label: "чл. 999 от ЗДвП", exact: false };
    expect(rows({ jump })).toEqual(["jump /akt/zdvp"]);
  });

  it("opens what an issue changed in each act", () => {
    expect(rows({ top: "issue", issue: { year: 2025, number: 64, acts: [{ slug: "nk", short: "НК", title: "", change: "amend" }] } })).toEqual(["issue /akt/nk/izmenenia/2025-64"]);
  });

  it("shows what only the dictionary found apart, and once", () => {
    const a = hit("chl-3", { via: "трудово възнаграждение" });
    expect(rows({ hits: [hit("chl-1"), a], alsoHits: [a], total: 2 })).toEqual(["texts /akt/zdvp/chl-1", "also /akt/zdvp/chl-3"]);
  });

  it("says no state of today beside a text of another day", () => {
    const p = { act: "zdvp", short: "ЗДвП", slug: "chl-1", label: "чл. 1", status: "repealed" };
    expect(optionsOf({ ...base, provisions: [p] }, t)[0]!.state).toBe("repealed");
    expect(optionsOf({ ...base, provisions: [p], day: "2001-01-01" }, t)[0]!.state).toBeUndefined();
  });
});
