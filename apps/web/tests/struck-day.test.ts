// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** A text struck before ours begins: no page gives the first day of our text as the day it was struck. */

import type { Act, Cause, Unit, Version } from "@murtvi/schema";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { answerOf } from "@/lib/legal/answer";
import { checkCitation, type CheckVerdictResult } from "@/lib/legal/check";
import { parsePathSlug, type Seg } from "@/lib/legal/path";
import { struckDay, struckIssue, struckWords } from "@/lib/legal/unit-status";
import { provisionMarkdown } from "@/lib/markdown";
import { toolGetProvision } from "@/lib/mcp-tools";
import bg from "@/messages/bg.json";
import { demoDataset } from "./helpers";

const DAY = "2026-12-28";
const FROM = "2026-11-03";
const RULING = "Решение № 7/2012 на Конституционния съд по к.д. № 2/2012 (ДВ, бр. 49/2012)";
const dv = (number: number, date: string) => ({ year: Number(date.slice(0, 4)), number, date });
const v = (from: string, status: Version["status"], cause: Cause, to?: string): Version => ({ span: { from, ...(to ? { to } : {}) }, status, cause, text: "Текст." });
const unit = (slug: string, label: string, ...versions: Version[]): Unit => ({ slug, path: parsePathSlug(slug) as Seg[], label, versions });
const voided = (number: number, date: string, ruling: string): Cause => ({ type: "ks-voided", dv: dv(number, date), ruling });

// КТ: our first copy is of 03.11.2026
const old = unit("chl-35", "чл. 35", v(FROM, "voided", voided(49, "2012-06-29", `${RULING}.`)));
const copied = unit("chl-36", "чл. 36", v(FROM, "voided", { type: "seed", dv: dv(99, "2026-10-30"), ruling: `${RULING}.` }));
const repealed = unit("chl-12", "чл. 12", v(FROM, "repealed", { type: "repealed", dv: dv(100, "1992-12-10") }));
// the ruling that our first copy is made of, and one after it
const same = unit("chl-355", "чл. 355", v(FROM, "voided", voided(99, "2026-10-30", "Решение № 17/2026")));
const later = unit("chl-189", "чл. 189", v("2011-01-01", "live", { type: "enacted" }, "2012-07-03"), v("2012-07-03", "voided", voided(49, "2012-06-29", RULING)));

// the same with the day in the data
const dated = unit("chl-37", "чл. 37", { ...old.versions[0]!, struckFrom: "2012-07-03" });

const base = demoDataset();
const kt: Act = { ...base.acts[0]!, summary: { ...base.acts[0]!.summary, slug: "kt", short: "КТ", title: "Кодекс на труда", status: "in-force" }, references: [], findings: [], timeline: [], units: [repealed, old, copied, dated, later, same] };
const ds = { index: { ...base.index, asOf: DAY }, acts: [kt] };
const t = createTranslator({ locale: "bg", messages: bg }) as unknown as (key: string, values: Record<string, string>) => string;
const say = (ns: string, u: Unit) => t(`${ns}.${u.versions.at(-1)!.status}`, struckWords(u, u.versions.at(-1)!));
const md = (u: Unit) => provisionMarkdown(kt, u, "bg", { demo: false, asOf: DAY }).split("\n").find((l) => l.startsWith("**Този текст"));

describe("the day a text was struck", () => {
  it("is known when the data holds it", () => {
    expect([later, same].map((u) => struckDay(u, u.versions.at(-1)!))).toEqual(["2012-07-03", FROM]);
    expect(say("provision.struck", later)).toBe("Този текст не се прилага: обявен е за противоконституционен от 03.07.2012.");
    expect(say("provision.rowState", later)).toBe("не се прилага, обявен за противоконституционен от 03.07.2012");
    expect(md(later)).toContain("противоконституционен, от 2012-07-03 (");
  });

  it("is not the first day of our text", () => {
    expect([old, copied, repealed].map((u) => struckDay(u, u.versions[0]!))).toEqual([undefined, undefined, undefined]);
    expect(say("provision.struck", old)).toBe("Този текст не се прилага: обявен е за противоконституционен.");
    expect(say("provision.struck", repealed)).toBe("Този текст не се прилага: отменен е.");
  });

  it("the ruling and its issue stand in its place", () => {
    for (const u of [old, copied]) expect(say("provision.rowState", u)).toBe(`не се прилага, обявен за противоконституционен, ${RULING}`);
    expect(say("provision.struckPart", repealed)).toBe("отменена, ДВ, бр. 100/1992");
    expect(md(old)).toBe(`**Този текст не се прилага: обявен за противоконституционен: ${RULING}.**`);
    // the issue of our copy is not the issue of the ruling
    expect(struckIssue(copied.versions[0]!)).toBeUndefined();
  });

  it("is the one the data gives, when it gives one", () => {
    expect(struckDay(dated, dated.versions[0]!)).toBe("2012-07-03");
    expect(say("provision.struck", dated)).toBe(say("provision.struck", later));
    expect(say("provision.struckPart", dated)).toBe("обявена за противоконституционна от 03.07.2012");
    expect(md(dated)).toContain("противоконституционен, от 2012-07-03 (");
    const r = checkCitation(ds, "чл. 37 КТ", DAY, DAY) as CheckVerdictResult;
    expect(r.version).toEqual({ from: FROM, struckFrom: "2012-07-03" });
    expect(answerOf(r, "bg").values.from).toBe("03.07.2012");
    const p = toolGetProvision(ds, "kt", "chl-37");
    expect(p).toMatchObject({ struckFrom: "2012-07-03", versionSpan: { from: FROM } });
    expect(p).not.toHaveProperty("struckBeforeHistory");
  });

  it("the checker and MCP", () => {
    const say = (c: string) => {
      const a = answerOf(checkCitation(ds, c, DAY, DAY) as CheckVerdictResult, "bg");
      return a.values.from;
    };
    expect([say("чл. 12 КТ"), say("чл. 355 КТ")]).toEqual(["none", "03.11.2026"]);
    expect(toolGetProvision(ds, "kt", "chl-35")).toMatchObject({ struckBeforeHistory: `not known since when; our text starts on ${FROM}. Struck by: ${RULING}` });
    expect(toolGetProvision(ds, "kt", "chl-189")).not.toHaveProperty("struckBeforeHistory");
  });
});
