// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import type { Finding } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import { actHeadline, aiChecked, allDeliberate, countedOnce, indexHeadline, onePerRange, problemCounts, signalRanges, timingText } from "@/lib/buckets";
import { inHeadline } from "@/lib/curation";
import { eachAct, getActsLight, getIndex } from "@/lib/data";

const base: Omit<Finding, "id" | "tier"> = {
  act: "zpp",
  reference: "r",
  src: { act: "zpp", path: [], label: "чл. 1", slug: "chl-1" },
  tgt: { act: "zpp", path: [], label: "чл. 2", slug: "chl-2" },
  kind: "repealed",
  asOf: "2026-12-14",
  anchors: [],
  explanation: { bg: "", en: "" },
};
const f = (id: string, tier: Finding["tier"], range?: string): Finding => ({ ...base, id, tier, ...(range ? { range } : {}) });

describe("headline counts (docs/PEERS.md C)", () => {
  it("counts a range of signals once, and a signal outside a range alone", () => {
    const fs = [f("a", "signal", "chl-1@3-20"), f("b", "signal", "chl-1@3-20"), f("c", "signal"), f("d", "probable")];
    expect(signalRanges(fs)).toBe(2);
    expect(onePerRange(fs).map((x) => x.id)).toEqual(["a", "c"]);
  });

  it("states the export's ranges and deliberate references apart from the findings", () => {
    const index = getIndex();
    const head = indexHeadline(index);
    const counted = getActsLight().filter((a) => inHeadline(a.summary));
    expect(head.acts).toBe(counted.length);
    expect(head.defects).toBe(counted.flatMap((a) => a.findings).filter((x) => x.tier !== "signal").length);
    for (const a of eachAct()) {
      const h = actHeadline(a.summary);
      if (!a.summary.coverage) continue;
      expect(h.signals).toBe(signalRanges(a.findings));
      expect(h.deliberate).toBe(a.deliberate?.length ?? 0);
      const c = a.summary.coverage;
      expect(c.extracted).toBe(a.references.length);
      expect(c.inScope + c.outside + c.wholeAct + (c.spent ?? 0)).toBe(c.extracted);
      // a deliberate reference is never a finding, and keeps its kernel verdict
      const found = new Set(a.findings.map((x) => x.reference));
      for (const d of a.deliberate ?? []) {
        expect(found.has(d.reference)).toBe(false);
        const v = a.references.find((r) => r.id === d.reference)?.kernel?.verdict;
        if (v) expect(v.startsWith("defect:")).toBe(true);
      }
    }
    if (counted.every((a) => a.summary.coverage)) expect(allDeliberate(counted)).toHaveLength(head.deliberate);
  });
});

describe("how the counts relate (/danni#broene)", () => {
  it("adds up to every published problem", () => {
    const index = getIndex();
    const all = getActsLight().flatMap((a) => a.findings);
    const p = problemCounts(index);
    expect(p.total).toBe(all.length);
    expect(p.confirmed + p.probable + p.listed + p.others.problems).toBe(p.total);
    const counted = getActsLight().filter((a) => inHeadline(a.summary)).flatMap((a) => a.findings);
    expect(countedOnce(counted)).toHaveLength(p.confirmed + p.probable + p.signals);
  });

  it("tells the AI's checks in all the acts from those in the headline's", () => {
    const review = { by: "ai" as const, verdict: "holds" as const, model: "m", date: "2026-12-14", rationale: "" } as unknown as NonNullable<Finding["review"]>;
    const fs = [{ ...f("a", "probable"), review }, { ...f("b", "signal"), act: "auto", review }, { ...f("c", "probable"), review: { ...review, verdict: "rejected" } as never }, f("d", "probable")];
    expect(aiChecked(fs, new Set(["auto"]))).toEqual({ all: 2, total: 4, counted: 1, twice: false });
    // a range is one problem, and holds when each of its members does
    const twice = { ...review, reads: 2 };
    const range = [{ ...f("a", "signal", "r"), review: twice }, { ...f("b", "signal", "r"), review: twice }, { ...f("c", "signal", "s"), review: twice }, f("d", "signal", "s")];
    expect(aiChecked(range, new Set())).toEqual({ all: 1, total: 2, counted: 1, twice: true });
    const six = range.map((x) => (x.review ? { ...x, review: { ...x.review, reads: 6 } } : x));
    expect(aiChecked(six, new Set())).toEqual({ all: 1, total: 2, counted: 1, twice: true });
  });
});

describe("one headline on every page", () => {
  it("counts the references of the text today, not every verdict checked", () => {
    const a = getIndex().acts.find(inHeadline)!;
    expect(indexHeadline({ acts: [{ ...a, health: { ...a.health, references: 7 }, kernel: { checked: 11 } as never }] }).references).toBe(7);
  });

  // /za-proekta once said 86 277 beside the home page's 62 604: it read `totals.checked` itself
  it("is where the home page, „За проекта“ and the share card take their figures from", () => {
    for (const file of ["app/[locale]/page.tsx", "app/[locale]/problemi/page.tsx", "app/[locale]/za-proekta/page.tsx", "lib/og-card.tsx"]) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      expect(source, file).toContain("indexHeadline(");
      expect(source, file).not.toMatch(/totals\b/);
    }
  });

  // it also counts references to whole acts and to acts we do not have, which nobody checked
  it("never calls that count checked", () => {
    for (const file of ["messages/bg.json", "lib/og-card.tsx", "app/[locale]/dizain/page.tsx"]) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      expect(source, file).not.toMatch(/проверен[аи] препратк|references\} проверени|references checked/);
    }
  });
});

describe("timing in plain words (docs/PEERS.md B)", () => {
  it("says when the target broke against the citing words", () => {
    const born = { ...f("x", "probable"), timing: { case: "born-broken" as const, enacted: "2011-08-05" } };
    expect(timingText(born, "bg")).toContain("не е работила още при приемането или изменението на текста");
    expect(timingText(born, "bg")).toContain("05.08.2011");
    expect(timingText(born, "en")).toContain("drafting slip");
    expect(timingText({ ...f("y", "probable"), timing: { case: "undetermined" } }, "bg")).not.toContain("{since}");
    expect(timingText(f("z", "probable"), "bg")).toBeNull();
  });

  it("never says that a provision which never existed once applied", () => {
    for (const c of ["born-broken", "ended-after-source", "before-coverage"] as const) {
      const s = timingText({ ...f("x", "probable"), kind: "dangling", timing: { case: c, enacted: "2011-08-05" } }, "bg")!;
      expect(s, c).not.toMatch(/не е действала|е отпаднала|Спряла е/);
      expect(s, c).toContain("05.08.2011");
    }
    // still the general sentence where it is true
    expect(timingText({ ...f("x", "probable"), kind: "repealed", timing: { case: "ended-after-source" } }, "bg")).toContain("Спряла е по-късно");
  });

  it("gives every finding of a certified export a timing case, a basis and a Lexifina kind", () => {
    const all = getActsLight().flatMap((a) => a.findings);
    if (!all.some((x) => x.timing)) return; // an export from before these fields
    for (const x of all) {
      // an act repealed as a whole is not in the corpus: no version of its text to time, no proof
      if (x.kind === "act-repealed") expect([x.timing, x.proof, x.tier], x.id).toEqual([undefined, undefined, "signal"]);
      else expect(x.timing, x.id).toBeDefined();
      expect(x.lexifinaKind).toBeDefined();
      if (x.proof) expect(x.basis).toBe("proved");
    }
  });
});
