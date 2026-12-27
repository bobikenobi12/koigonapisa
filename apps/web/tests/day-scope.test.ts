// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { dayGap, dayKnowledge, defaultDay, firstDay } from "@/lib/legal/day-scope";
import { checkDecree } from "@/lib/legal/decree";
import { provisionMarkdown } from "@/lib/markdown";
import { toolGetAct, toolGetProvision, toolListFindings, toolResolveCitation, toolValidateCitations } from "@/lib/mcp-tools";
import { demoDataset } from "./helpers";

const ds = demoDataset();
const asOf = ds.index.asOf;
const seeded = { ...ds, knownFrom: (a: string) => (a === "zpp" ? "2021-01-01" : undefined) };
const zpp = ds.acts.find((a) => a.summary.slug === "zpp")!;
type R = Record<string, unknown>;

describe("what the data can say about a day", () => {
  it("knows the data's day and the days before it, nothing after it", () => {
    expect(dayKnowledge("2026-12-19", { asOf: "2026-12-19" }).kind).toBe("as-of");
    expect(dayKnowledge("2015-01-01", { asOf: "2026-12-19", first: "1999-09-01" }).kind).toBe("past");
    expect(dayGap("2026-12-20", { asOf: "2026-12-19" })).toEqual({ kind: "after-data", nearest: "2026-12-19" });
  });

  it("tells a day before our first text from a day before the act", () => {
    expect(dayGap("1960-01-01", { asOf: "2026-12-19", knownFrom: "2021-06-02", first: "2021-06-02" })).toEqual({ kind: "before-coverage", nearest: "2021-06-02" });
    expect(dayGap("1960-01-01", { asOf: "2026-12-19", first: "1999-09-01" })).toEqual({ kind: "before-act", nearest: "1999-09-01" });
    expect(dayGap("2021-06-02", { asOf: "2026-12-19", knownFrom: "2021-06-02" })).toBeUndefined();
  });

  it("the first day is the earliest version's; a check without a date never passes the data's day", () => {
    const starts = zpp.units.flatMap((u) => u.versions.map((v) => v.span.from)).sort();
    expect(firstDay(zpp)).toBe(starts[0]);
    expect(defaultDay("2027-01-05", "2026-12-19")).toBe("2026-12-19");
    expect(defaultDay("2026-12-01", "2026-12-19")).toBe("2026-12-01");
  });
});

describe("a day out of range is never answered as clean", () => {
  it("MCP: unknown, with no text and no findings", () => {
    for (const [set, day] of [[ds, "2099-01-01"], [seeded, "2019-01-01"]] as const) {
      for (const r of [toolGetAct(set, "zpp", day), toolGetProvision(set, "zpp", "chl-5", day), toolResolveCitation(set, "чл. 5 от ЗПП", day)] as R[]) {
        expect(r.status).toBe("unknown");
        expect(r.note).toBeTruthy();
        expect(r.text ?? null).toBeNull();
        expect(r).not.toHaveProperty("findings");
      }
    }
    expect(toolListFindings(ds, { date: "2099-01-01" })).toHaveProperty("error");
    const v = toolValidateCitations(ds, "чл. 5 от ЗПП", "2099-01-01") as { citations: { flag: string; reason?: string }[] };
    expect(v.citations[0]).toMatchObject({ flag: "unchecked", reason: "after-data" });
  });

  it("MCP: a past day says that fixed problems are missing", () => {
    expect(toolGetAct(ds, "zpp", "2021-01-01")).toHaveProperty("findingsNote");
    expect(toolGetAct(ds, "zpp")).not.toHaveProperty("findingsNote");
  });

  it("a decree dated after the data is unchecked, and one without a date uses the data's day", () => {
    const later = checkDecree(ds, "нарушение на чл. 5 от ЗПП", "2099-01-01", "2099-02-01");
    expect(later.type === "decree" && later.counts).toMatchObject({ ok: 0, defects: 0, unchecked: 1 });
    const none = checkDecree(ds, "нарушение на чл. 5 от ЗПП", undefined, "2099-02-01");
    expect(none.type === "decree" && none.date).toBe(asOf);
  });

  it("the Markdown twin says the text is not known", () => {
    const unit = zpp.units.find((u) => u.slug === "chl-5")!;
    for (const o of [{ day: "2099-01-01" }, { day: "2010-01-01", knownFrom: "2021-01-01" }]) {
      const md = provisionMarkdown(zpp, unit, "bg", { demo: false, asOf, ...o });
      expect(md).toContain(`Текст към ${o.day}`);
      expect(md).toContain("Не знаем текста към тази дата.");
    }
  });
});
