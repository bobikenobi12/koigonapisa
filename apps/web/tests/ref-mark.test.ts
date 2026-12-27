// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, Finding, Reference, Unit } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import bg from "@/messages/bg.json";
import { refMarkAt, refMarkClass, refMarkWord } from "@/lib/legal/ref-mark";
import { readerHtml } from "@/lib/reader-html";

const ASOF = "2026-12-19";
const ref = (kernel?: object, tgt: object = {}): Reference =>
  ({ id: "a-chl-1--r1", src: { act: "a", path: [], slug: "chl-1", label: "чл. 1" }, tgt: { act: "b", path: [{ t: "art", n: 2 }], slug: "chl-2", label: "чл. 2 от Б", ...tgt }, kind: "explicit", quote: "чл. 2 от Б", live: { from: "2000-01-01" }, ...(kernel ? { kernel } : {}) }) as unknown as Reference;
const checked = (verdict: string) => ref({ theorem: "T", index: 0, verdict });
const target = { versions: [{ span: { from: "2000-01-01", to: "2010-01-01" }, status: "live" }, { span: { from: "2010-01-01" }, status: "repealed" }] } as unknown as Pick<Unit, "versions">;
const mark = (r: Reference, day = ASOF, t?: typeof target, f: Finding[] = []) => refMarkAt(r, f, t, day, ASOF).mark;

describe("a reference is marked as working only when something says so", () => {
  it("on the data's day, the certificate decides", () => {
    expect(mark(checked("ok"))).toBe("ok");
    expect(mark(ref({ scope: "outside" }))).toBe("scope");
    expect(mark(ref({ scope: "act" }))).toBe("scope");
    expect(mark(ref({ unchecked: "module did not build" }))).toBe("unchecked");
    expect(mark(checked("defect:repealed"))).toBe("deliberate");
  });

  it("on a past day, only a target in force that day does", () => {
    expect(mark(checked("ok"), "2005-01-01", target)).toBe("ok");
    expect(mark(checked("ok"), "2012-01-01", target)).toBe("unchecked");
    expect(mark(checked("ok"), "2005-01-01")).toBe("unchecked");
    expect(mark(ref({ scope: "outside" }), "2005-01-01", target)).toBe("scope");
  });

  it("nothing is known after the data's day", () => {
    expect(mark(checked("ok"), "2030-01-01", { versions: [target.versions[0]!].map((v) => ({ ...v, span: { from: "2000-01-01" } })) })).toBe("unchecked");
  });

  it("a finding on the day comes first", () => {
    const f = { reference: "a-chl-1--r1", kind: "repealed", tier: "probable", brokenSince: { date: "2010-01-01" } } as unknown as Finding;
    expect(refMarkAt(checked("defect:repealed"), [f], target, ASOF, ASOF)).toEqual({ mark: "defect", finding: f });
  });

  it("every mark has a word and a known class", () => {
    for (const m of ["ok", "defect", "signal", "scope", "unchecked", "deliberate"] as const) {
      expect(bg.status[refMarkWord(m)]).toBeTruthy();
      expect(refMarkClass(m)).toMatch(/^mc-ref mc-ref--(ok|defect|signal|scope)$/);
    }
  });

  it("the reader draws an out-of-scope or unchecked reference as such, not as working", () => {
    for (const kernel of [{ scope: "outside" }, { unchecked: "x" }]) {
      const act = {
        summary: { slug: "a", short: "А" },
        references: [ref(kernel)],
        findings: [],
        units: [{ slug: "chl-1", path: [{ t: "art", n: 1 }], label: "чл. 1", versions: [{ span: { from: "2000-01-01" }, status: "live", cause: { type: "enacted" }, text: "По чл. 2 от Б." }] }],
      } as unknown as Act;
      const html = readerHtml(act, { day: ASOF, prefix: "", slug: "a", labels: { repealed: "отм.", voided: "противоконст.", state: (s) => `S:${s}`, tier: String, kind: String, more: String, wrote: "", original: "", seed: "", zone: String } }, ASOF);
      expect(html).toContain("data-tone='none'");
      expect(html).not.toMatch(/data-tone='live'/);
    }
  });
});
