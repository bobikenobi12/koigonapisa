// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { DefectKind, Finding } from "@murtvi/schema";
import { DefectKind as Kinds } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import { getTerm, glossary } from "@/lib/glossary";
import { matches, searchKey } from "@/lib/glossary/search";
import { glossaryLd } from "@/lib/jsonld";
import { EXAMPLE, KIND_TERM, exampleOf, kindsOf, spansOf } from "@/lib/method";
import { LIMITS } from "@/lib/rate-limit";
import { CC0_EXPORT, CC0_RELEASE, CC0_UNTIL, TERMS_FROM } from "@/lib/terms";
import bg from "@/messages/bg.json";

const find = (q: string) => glossary.terms.filter((t) => matches(searchKey(t), q)).map((t) => t.id);

describe("the search in the dictionary", () => {
  it("finds a word by its name, another form, an abbreviation and the start of it", () => {
    expect(find("алинея")).toContain("alineya");
    expect(find("редакцията")).toContain("redaktsia");
    expect(find("КЕП")).toContain("kep");
    expect(find("кеп")).toContain("kep");
    expect(find("противо")).toContain("protivokonstitutsionna");
    expect(find("  Наказателно   постановление ")).toContain("nakazatelno-postanovlenie");
  });

  it("finds by the explanation too, and every word must be there", () => {
    expect(find("вестник").length).toBeGreaterThan(1);
    expect(find("алинея ксилофон")).toEqual([]);
    expect(find("ксилофон")).toEqual([]);
  });

  it("does not search inside words", () => {
    expect(find("линея")).toEqual([]);
  });

  it("gives every term an address of its own", () => {
    const ld = glossaryLd() as { hasDefinedTerm: { url: string }[] };
    expect(new Set(ld.hasDefinedTerm.map((t) => t.url)).size).toBe(glossary.terms.length);
    // ids the page itself uses
    for (const t of glossary.terms) expect(["main", "profil"]).not.toContain(t.id);
  });
});

const f = (id: string, over: Partial<Finding> = {}) =>
  ({ id, kind: "repealed", tier: "probable", brokenSince: { date: "2020-01-01", cause: { type: "repealed", dv: { year: 2019, number: 1, date: "2019-12-28" } } }, proof: { module: "M", theorem: "t", statement: "s" }, ...over }) as Finding;

describe("/metodologia: the example", () => {
  it("is the chosen problem, or the first that can stand in for it", () => {
    expect(exampleOf([f("a"), f(EXAMPLE)])?.id).toBe(EXAMPLE);
    // the chosen one is gone, or no longer a good example
    expect(exampleOf([f("signal", { tier: "signal" }), f("no-day", { brokenSince: undefined }), f("ok")])?.id).toBe("ok");
    expect(exampleOf([f(EXAMPLE, { proof: undefined }), f("ok")])?.id).toBe("ok");
    expect(exampleOf([])).toBeUndefined();
  });

  it("names a word of the dictionary for every kind of problem", () => {
    for (const k of Kinds.options) expect(getTerm(KIND_TERM[k as DefectKind]), k).toBeDefined();
    expect(kindsOf([f("a", { kind: "absent" }), f("b", { tier: "signal" }), f("c")]).map((k) => [k.kind, k.count, k.example.id])).toEqual([["repealed", 2, "c"], ["absent", 1, "a"]]);
  });

  it("joins equal neighbours of a provision's history", () => {
    const v = (from: string, to: string | undefined, status: string, text = "") => ({ span: { from, ...(to ? { to } : {}) }, status, text, cause: { type: "enacted" } });
    const unit = { versions: [v("2000-01-01", "2000-01-04", "pending"), v("2000-01-04", "2010-01-01", "live", "по ал. 4"), v("2010-01-01", "2015-01-01", "live", "по ал. 5"), v("2015-01-01", undefined, "repealed")] } as never;
    expect(spansOf(unit).map((s) => s.state)).toEqual(["soon", "live", "dead"]);
    expect(spansOf(unit, "по ал. 5").map((s) => s.state)).toEqual(["soon", "other", "cites", "dead"]);
    expect(spansOf(undefined)).toEqual([]);
  });
});

describe("/usloviya", () => {
  it("only what was published up to the day of the terms is offered as CC0", () => {
    for (const r of [CC0_EXPORT, CC0_RELEASE]) expect(r.asOf <= CC0_UNTIL, r.url).toBe(true);
    expect(CC0_UNTIL < TERMS_FROM).toBe(true);
  });
});

describe("/danni", () => {
  it("names every limit a reader of the data can meet", () => {
    expect(Object.keys(bg.pages.data.limit).sort()).toEqual(Object.keys(LIMITS).filter((k) => !k.startsWith("donate") && k !== "inspect").sort());
  });
});
