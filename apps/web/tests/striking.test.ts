// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { DefectKind, Finding, Tier } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import type { ProblemView } from "@/lib/problem";
import { headline, narrow, pickLead, pickMore, presentable, subjectTitle } from "@/lib/striking";

const acts = new Map([
  ["sk", { short: "СК", title: "Семеен кодекс" }],
  ["tz", { short: "ТЗ", title: "Търговски закон" }],
  ["gpk", { short: "ГПК", title: "Граждански процесуален кодекс" }],
  ["zdvp", { short: "ЗДвП", title: "Закон за движението по пътищата" }],
  ["krb", { short: "КРБ", title: "Конституция на Република България" }],
]);
const f = (act: string, kind: DefectKind, more: Partial<Finding> & { from?: string; to?: string; into?: string } = {}) => {
  const { from = "chl-1", to = "chl-2/al-3", into = act, ...rest } = more;
  return { id: `${act}-${from}-${kind}`, act, kind, tier: "probable" as Tier, src: { act, slug: from, label: "чл. 1", path: [] }, tgt: { act: into, slug: to, label: "чл. 2, ал. 3", path: [] }, ...rest } as unknown as Finding;
};
const view = (text: string, match = "ал. 3") => ({ citing: { label: "", href: "", excerpt: { before: "", match, after: "" } }, target: { label: "", state: "voided", text } }) as ProblemView;

describe("the home page's problems", () => {
  it("leaves out signals, what the check of ДВ rejected, and citations in final provisions", () => {
    const good = f("sk", "repealed");
    const review = { by: "ai", date: "2026-12-20", verdict: "false" } as const;
    expect(presentable([good, f("sk", "absent", { tier: "signal" }), f("sk", "dangling", { review }), f("sk", "repealed", { from: "pzr/par-5" })])).toEqual([good]);
  });

  it("leads with a rule the Court struck before the law cited it, and only with texts that fit", () => {
    const born = f("zdvp", "ks-voided", { timing: { case: "born-broken" } });
    const later = f("sk", "ks-voided", { timing: { case: "ended-after-source" } });
    const other = f("gpk", "repealed");
    expect(pickLead([other, later, born], () => view("кратък"))?.finding).toBe(born);
    expect(pickLead([other, later, born], (x) => view(x === born ? "д".repeat(400) : "кратък"))?.finding).toBe(later);
    // nothing fits: still one problem, the first in the order
    expect(pickLead([other, later, born], () => view("", ""))?.finding).toBe(born);
    expect(pickLead([], () => view(""))).toBeUndefined();
  });

  it("then one of each kind, each from another act, the shortest name first, whatever the year", () => {
    const old = { brokenSince: { date: "2001-01-01" } };
    const lead = f("zdvp", "ks-voided");
    const all = [lead, f("zdvp", "repealed"), f("gpk", "repealed", old), f("sk", "repealed"), f("sk", "misdirected"), f("tz", "misdirected", old), f("gpk", "dangling")];
    expect(pickMore(all, acts, lead).map((x) => `${x.act} ${x.kind}`)).toEqual(["sk repealed", "tz misdirected", "gpk dangling"]);
    expect(pickMore(all, acts, lead, 1)).toHaveLength(1);
  });

  it("names the act as a subject", () => {
    expect([...acts.values()].map((a) => subjectTitle(a.title))).toEqual([
      "Семейният кодекс", "Търговският закон", "Гражданският процесуален кодекс", "Законът за движението по пътищата", "Конституцията на Република България",
    ]);
    expect(subjectTitle("Наредба № 5 за нещо")).toBe("Наредба № 5 за нещо");
  });

  it("says each kind in one headline, in the gender of what is cited", () => {
    expect(headline(f("sk", "repealed", { to: "chl-6/al-4" }), acts)).toBe("Семейният кодекс препраща към отменена алинея");
    expect(headline(f("tz", "dangling", { into: "gpk", to: "chl-488a" }), acts)).toBe("Търговският закон препраща към несъществуващ член от Гражданския процесуален кодекс");
    expect(headline(f("zdvp", "ks-voided", { to: "chl-189/al-13" }), acts)).toBe("Законът за движението по пътищата препраща към алинея, обявена за противоконституционна");
    const long = new Map([["z", { short: "З", title: "Закон за защита на лицата, подаващи сигнали за нарушения" }]]);
    expect(headline(f("z", "repealed"), long)).toBe("Законът за защита на лицата, подаващи сигнали за нарушения, препраща към отменена алинея");
    for (const k of ["misdirected", "absent", "act-repealed", "ambiguous", "pending", "ks-partial", "orphan-delegation", "expired-deadline", "cycle"] as const)
      for (const to of ["chl-2", "chl-2/al-1/t-3/b-v", "par-4", "pril-2", "glava-3"]) {
        const h = headline(f("sk", k, { to }), acts);
        expect(h).toMatch(/^Семейният кодекс /);
        expect(h).not.toMatch(/undefined|[.—]$/);
      }
  });

  it("rings only the part of a list that names the text", () => {
    const ex = { before: "по ", match: "чл. 189, ал. 1 – 3 и ал. 13 – 16", after: "." };
    expect(narrow(ex, "чл. 189, ал. 13 от ЗДвП")).toEqual({ before: "по чл. 189, ал. 1 – 3 и ", match: "ал. 13 – 16", after: "." });
    // inside a range nothing names it: the whole citation
    expect(narrow(ex, "чл. 189, ал. 2 от ЗДвП")).toEqual(ex);
    // „ал. 1“ is not „ал. 13“
    expect(narrow({ ...ex, match: "ал. 13 и 14" }, "чл. 189, ал. 1 от ЗДвП").match).toBe("ал. 13 и 14");
  });
});
