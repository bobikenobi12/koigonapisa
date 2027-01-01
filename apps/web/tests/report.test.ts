// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The court-ready report's model (#50): what the printed page and the copied text both say. */

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Index } from "@murtvi/schema";
import { checkDecree, type DecreeCheck } from "@/lib/legal/decree";
import { documentFragment, readDecreeFragment } from "@/lib/legal/permalink";
import { reportJson } from "@/lib/legal/report-json";
import { compareHref, decreeReport, headline, reportSources, reportText, type Words } from "@/lib/legal/report";
import { createTranslator } from "next-intl";
import bg from "@/messages/bg.json";
import { problemLine } from "@/lib/legal/answer";
import { demoDataset, REPO, readJson } from "./helpers";

const ds = demoDataset();
const bgCheck = createTranslator({ locale: "bg", messages: bg, namespace: "check" }) as unknown as Words;
const asOf = ds.index.asOf;
const decree = (s: string, date?: string) => checkDecree(ds, s, date, asOf) as DecreeCheck;
/** A message stub: the key, and its values when there are any. */
const w: Words = (k, v) => (v ? `${k}${JSON.stringify(v)}` : k);

describe("the report of a document", () => {
  const text = "по чл. 7 от ЗПП и чл. 6 от ЗДвП; отново чл. 7 от ЗПП";
  const r = { ...decree(text, "2021-01-01"), unread: [{ at: 0, raw: "чл. от Иван" }, { at: 9, raw: "чл. на" }], missed: 2, truncated: true };

  it("has its own address and words, and says nothing of a violation", () => {
    const rep = decreeReport(r, { lang: "bg", covered: 3, kind: "document" });
    expect(rep.permalink).toBe(rep.reportUrl);
    expect(rep.reportUrl).toMatch(/\/proveri\/doklad#np=/);
    const said = reportText(rep, createTranslator({ locale: "bg", messages: bg, namespace: "decree" }) as unknown as Words, bgCheck, "bg");
    expect(said).toContain("Доклад за документа");
    expect(said).not.toMatch(/нарушен|постановлен|глоб/u);
  });

  it("its link keeps the day, the citations, and how many were not read, never the words of those", () => {
    const link = readDecreeFragment(`#${documentFragment(r)}`)!;
    expect(link.date).toBe("2021-01-01");
    expect(link.reading).toMatchObject({ missed: 2, truncated: true, unread: [], dates: [] });
    expect(link.reading.citations).toHaveLength(3);
    expect(Buffer.from(documentFragment(r).slice(3), "base64url").toString()).not.toContain("Иван");
  });

  it("is given by the API in a shape of its own", () => {
    const j = reportJson(r);
    expect(j).toMatchObject({ version: 1, date: "2021-01-01", asOf, title: "Доклад за документа", unread: 2, truncated: true });
    expect(j.provisions).toHaveLength(1);
    expect(j.provisions[0]).toMatchObject({ times: 2, inForce: true, verdict: "ok", state: "в сила" });
    expect(j.notChecked).toEqual([{ label: j.notChecked[0]!.label, times: 1, why: "не проверяваме този акт" }]);
  });
});

describe("decreeReport", () => {
  it("has a row per cited provision, with its verdict on the day: those without an answer before those in force", () => {
    const r = decree("нарушение на чл. 7 от ЗПП и чл. 6 от ЗДвП; отново чл. 7 от ЗПП", "2021-01-01");
    const rep = decreeReport(r, { lang: "bg", covered: 3 });
    expect(rep.rows).toHaveLength(r.links.length);
    expect(rep.rows[1]).toMatchObject({ status: "ok", outcome: { type: "verdict", verdict: "ok" }, count: 2 });
    expect(rep.rows[1]!.provisionUrl).toMatch(/^https?:\/\/[^/]+\/.+/);
    expect(rep.rows[0]).toMatchObject({ status: "unchecked", outcome: { type: "uncovered" }, certified: false });
    expect(rep.counts).toEqual(r.counts);
    expect(rep.date).toBe("2021-01-01");
    expect(rep.dateSource).toBe("given");
  });

  it("marks a defect on the day as not „ok“, and keeps the later change", () => {
    const ok = decreeReport(decree("Постановление № 1 от 01.02.2023. На 10.01.2021 г. е нарушил чл. 7 от ЗПП."), { lang: "bg" });
    expect(ok.rows[0]!.status).toBe("ok");
    expect(ok.rows[0]!.later.map((x) => [x.when, x.verdict])).toEqual([["decree", "repealed"]]);
    const bad = decreeReport(decree("чл. 7 от ЗПП", "2023-06-01"), { lang: "bg" });
    expect(bad.rows[0]!.outcome).toEqual({ type: "verdict", verdict: "repealed" });
    expect(["defect", "signal"]).toContain(bad.rows[0]!.status);
  });

  it("opens the two texts of the cited provision, not every change of the act", () => {
    const row = decreeReport(decree("нарушение на чл. 7 от ЗПП", "2021-01-01"), { lang: "bg" }).rows[0]!;
    expect(row.slug).toBe("chl-7");
    expect(compareHref(row, "2021-01-01", asOf)).toBe(`/akt/zpp/izmenenia/mezhdu?ot=2021-01-01&do=${asOf}&tekst=chl-7`);
  });

  it("names the ДВ issue and the Lean theorem exactly as the check does", () => {
    const r = decree("нарушение на чл. 7 от ЗПП", "2021-01-01");
    const res = r.links[0]!.result;
    expect(res.type).toBe("verdict");
    if (res.type !== "verdict") return;
    const row = decreeReport(r, { lang: "bg" }).rows[0]!;
    expect(row.source?.dv).toEqual(res.source?.dv);
    expect(row.source?.url).toBe(res.source?.url);
    expect(row.theorem?.id).toBe(res.kernel?.agrees ? res.kernel.theorem : undefined);
    expect(row.certified).toBe(Boolean(res.kernel?.agrees || res.finding));
  });

  it("never shows a theorem the site disagrees with", () => {
    const r = decree("нарушение на чл. 7 от ЗПП", "2021-01-01");
    const res = r.links[0]!.result;
    if (res.type !== "verdict") throw new Error("expected a verdict");
    const forged: DecreeCheck = {
      ...r,
      links: [{ ...r.links[0]!, result: { ...res, finding: undefined, kernel: { theorem: "t_x", lemma: "l", lean: "4.0", verdict: "repealed", agrees: false } } }],
    };
    const rep = decreeReport(forged, { lang: "bg" });
    expect(rep.rows[0]!.theorem).toBeUndefined();
    expect(rep.rows[0]!.certified).toBe(false);
    expect(rep.lean).toBeUndefined();
    expect(rep.proved).toBe(0);
    expect(reportText(rep, w, w, "bg")).not.toContain("t_x");
  });

  it("links to the check and to this report with the same fragment, which re-reads to the same citations", () => {
    const r = decree("На 10.01.2021 г. е нарушил чл. 7 от ЗПП и чл. 6 от ЗДвП.");
    const rep = decreeReport(r, { lang: "bg" });
    expect(rep.permalink.endsWith(`/proveri/np#${rep.fragment}`)).toBe(true);
    expect(rep.reportUrl.endsWith(`/proveri/np/doklad#${rep.fragment}`)).toBe(true);
    expect(readDecreeFragment(`#${rep.fragment}`)?.reading.citations.length).toBe(r.links.reduce((n, l) => n + l.count, 0));
    expect(decreeReport(r, { lang: "en" }).permalink).toContain("/en/proveri/np#");
  });

  it("says in the headline exactly what the rows say", () => {
    const rep = decreeReport(decree("чл. 7 от ЗПП и чл. 6 от ЗДвП", "2021-01-01"), { lang: "bg" });
    expect(rep.tally).toEqual({ total: 2, ok: 1, bad: 0, rest: 1 });
    expect(headline(rep, w, "bg")).toBe('headSome{"ok":1,"total":2,"date":"01.01.2021"} headRest{"count":1}');
    const say = (ok: number, bad: number, rest: number) => headline({ date: "2021-01-01", tally: { total: ok + bad + rest, ok, bad, rest } }, (k) => k, "bg");
    expect([say(2, 0, 0), say(0, 2, 0), say(3, 1, 0), say(0, 1, 1), say(1, 1, 1), say(0, 0, 2)]).toEqual(["headAll", "headBad", "headSome headSomeBad", "headBadSome headRest", "headSome headSomeBad headRest", "headNone"]);
  });
});

describe("reportText", () => {
  const r = decree("Постановление № 1 от 01.02.2023. На 10.01.2021 г., Иван Петров нарушил чл. 7 от ЗПП и чл. 6 от ЗДвП; по чл. от същия.");
  const rep = decreeReport(r, { lang: "bg", covered: 3 });

  it("carries the verdicts, the permalink, coverage and the disclaimer", () => {
    const text = reportText(rep, w, w, "bg", "123/2023");
    expect(text.split("\n")[0]).toBe("reportTitle");
    expect(text).toContain('decreeNo{"no":"123/2023"}');
    expect(text).toContain("verdict.ok");
    expect(text).toContain("uncovered");
    expect(text).toContain(rep.permalink);
    expect(text).toContain("coverage{");
    expect(text).toContain("disclaimer");
    expect(text).toContain("unread{");
  });

  it("never carries a word of the decree beyond the citations", () => {
    expect(reportText(rep, w, w, "bg")).not.toContain("Петров");
    expect(JSON.stringify(rep)).not.toContain("Петров");
  });

  it("leaves the decree number out unless it is given", () => {
    expect(reportText(rep, w, w, "bg")).not.toContain("decreeNo");
  });
});

describe("the report on real decrees", () => {
  const DIR = path.join(REPO, "apps/web/tests/fixtures/np");
  const index = readJson(path.join(REPO, "data/export/index.json")) as Index;
  const real = { index, acts: index.acts.map((a) => readJson(path.join(REPO, "data/export/acts", `${a.slug}.json`))) } as Parameters<typeof checkDecree>[0];
  const ids = readdirSync(DIR).filter((f) => f.endsWith(".txt")).map((f) => f.slice(0, -4)).sort();

  it("чл. 189е, ал. 13 от ЗДвП is in force and refers to an алинея the Constitutional Court voided", () => {
    const at = (s: string, day?: string) => checkDecree(real, `Нарушен е ${s} от ЗДвП.`, day, index.asOf) as DecreeCheck;
    const problem = "zdvp-chl-189e-al-13--r4";
    const rep = decreeReport(at("чл. 189е, ал. 13"), { lang: "bg" });
    const [row] = rep.rows;
    expect(row).toMatchObject({ status: "ok", outcome: { type: "verdict", verdict: "ok" } });
    expect(row!.problems).toContainEqual(expect.objectContaining({ id: problem, own: true, kind: "ks-voided" }));
    expect(problemLine(row!.problems, bgCheck)).toMatch(/^В този текст има .*(?:препратка, която не работи|проблема)/);
    expect(reportText(rep, w, bgCheck, "bg")).toContain(`/nahodka/${problem}`);
    const { list, numbers } = reportSources(rep, "bg");
    expect(list.map((s) => s.kind)).toEqual(expect.arrayContaining(["dv", "problem"]));
    expect(numbers[0]).toEqual(list.map((_, i) => i + 1));
    // elsewhere in the article: said as such; before the article was there: nothing
    const other = decreeReport(at("чл. 189е, ал. 1"), { lang: "bg" }).rows[0]!;
    if (other.problems.every((p) => !p.own)) expect(problemLine(other.problems, bgCheck)).toMatch(/^Другаде в този член/);
    expect(decreeReport(at("чл. 189е, ал. 13", "2018-06-01"), { lang: "bg" }).rows[0]!.problems).toEqual([]);
  });

  for (const id of ids) {
    it(`${id}: every row is a verdict with its source, or says why it is not checked`, () => {
      const r = checkDecree(real, readFileSync(path.join(DIR, `${id}.txt`), "utf8"), undefined, index.asOf) as DecreeCheck;
      const rep = decreeReport(r, { lang: "bg" });
      expect(rep.rows.length).toBe(r.links.length);
      for (const row of rep.rows) {
        if (row.outcome.type === "verdict") {
          expect(row.status === "unchecked").toBe(row.outcome.verdict === "ambiguous");
          expect(row.source?.dv).toBeDefined();
          if (row.status === "ok") expect(row.outcome.verdict).toBe("ok");
        } else {
          expect(row.status).toBe("unchecked");
          expect(row.certified).toBe(false);
        }
      }
      expect(rep.tally.ok).toBe(r.counts.ok);
      expect(rep.tally.ok + rep.tally.bad + rep.tally.rest).toBe(rep.rows.length);
    });
  }
});
