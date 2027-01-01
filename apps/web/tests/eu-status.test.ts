// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EuAct } from "@murtvi/schema";
import { checkCitation } from "@/lib/legal/check";
import { checkDecree, checkReading, parseReading, readDecree, strippedReading } from "@/lib/legal/decree";
import { decreeFragment, readDecreeFragment } from "@/lib/legal/permalink";
import { decreeReport, reportText } from "@/lib/legal/report";
import { reportJson } from "@/lib/legal/report-json";
import { findEuCitations } from "@/lib/legal/eu-cite";
import { euAnswer, eurLexUrl, euStatus, nextDay, resolveEu } from "@/lib/legal/eu-status";
import { euActName, euDetails, euHeadline, euMeasureLine } from "@/lib/legal/eu-words";
import bg from "@/messages/bg.json";
import { demoDataset } from "./helpers";

const TAKEN = "2027-01-01";
// as CELLAR returned them on 1.01.2027 (measures and titles cut)
const GDPR = EuAct.parse({ celex: "32016R0679", kind: "R", year: 2016, number: 679, types: ["REG"], inForce: true, entryIntoForce: ["2016-05-24", "2018-05-25"], openEnded: true });
const DIR_95_46 = EuAct.parse({ celex: "31995L0046", kind: "L", year: 1995, number: 46, inForce: false, entryIntoForce: ["1995-12-13"], endOfValidity: "2018-05-24", repealedBy: ["32016R0679"] });
const NO_FLAG = EuAct.parse({ celex: "31995R0001", kind: "R", year: 1995, number: 1, eli: "http://data.europa.eu/eli/reg/1995/1/oj" });
const table = new Map([GDPR, DIR_95_46, NO_FLAG].map((a) => [a.celex, a]));
const lookup = (celex: string) => table.get(celex);

describe("euStatus", () => {
  it("in force: the flag and an open end; both entry days are kept and none is named", () => {
    expect(euStatus(GDPR, TAKEN, TAKEN)).toEqual({ state: "in-force", starts: ["2016-05-24", "2018-05-25"] });
    expect(euStatus(GDPR, "2017-01-01", TAKEN)).toEqual({ state: "in-force", starts: ["2016-05-24", "2018-05-25"] });
  });
  it("not yet in force before the first day CELLAR gives", () => {
    expect(euStatus(GDPR, "2016-05-23", TAKEN)).toEqual({ state: "not-yet", starts: ["2016-05-24", "2018-05-25"] });
  });
  it("not in force from the day after the last day, with who repealed it", () => {
    expect(euStatus(DIR_95_46, TAKEN, TAKEN)).toEqual({ state: "not-in-force", starts: ["1995-12-13"], until: "2018-05-24", since: "2018-05-25", by: ["32016R0679"] });
    expect(euStatus(DIR_95_46, "2018-05-25", TAKEN).state).toBe("not-in-force");
  });
  it("was in force on its last day and before it", () => {
    expect(euStatus(DIR_95_46, "2018-05-24", TAKEN)).toEqual({ state: "in-force", starts: ["1995-12-13"], until: "2018-05-24", by: ["32016R0679"] });
    expect(euStatus(DIR_95_46, "1995-12-12", TAKEN).state).toBe("not-yet");
  });
  it("no flag is no data, never in force", () => {
    expect(euStatus(NO_FLAG, TAKEN, TAKEN)).toEqual({ state: "no-data", reason: "no-flag" });
    expect(euStatus({ ...NO_FLAG, openEnded: true, entryIntoForce: ["1995-01-04"] }, TAKEN, TAKEN)).toEqual({ state: "no-data", reason: "no-flag", starts: ["1995-01-04"] });
  });
  it("two ends, two flags, no end, and a flag against its end are no data", () => {
    const base = { celex: "32001D0001", kind: "D" as const, year: 2001, number: 1 };
    expect(euStatus({ ...base, inForce: false, endsStated: ["2000-03-27", "9999-12-31"], conflicts: ["endOfValidity"] }, TAKEN, TAKEN).reason).toBe("two-ends");
    expect(euStatus({ ...base, conflicts: ["inForce"] }, TAKEN, TAKEN).reason).toBe("two-flags");
    expect(euStatus({ ...base, inForce: true }, TAKEN, TAKEN).reason).toBe("no-end");
    expect(euStatus({ ...base, inForce: false }, TAKEN, TAKEN).reason).toBe("no-end");
    // flagged in force, yet ended before the snapshot (32016R0079 on 1.01.2027)
    expect(euStatus({ ...base, inForce: true, endOfValidity: "2016-12-31" }, TAKEN, TAKEN).reason).toBe("disagree");
    // flagged not in force, yet no end is set
    expect(euStatus({ ...base, inForce: false, openEnded: true, entryIntoForce: ["2001-01-01"] }, TAKEN, TAKEN).reason).toBe("disagree");
  });
  it("a past day needs a first day; an end still to come is said", () => {
    const base = { celex: "32016L0774", kind: "L" as const, year: 2016, number: 774, inForce: true };
    expect(euStatus({ ...base, openEnded: true }, "2020-01-01", TAKEN)).toEqual({ state: "no-data", reason: "no-start" });
    expect(euStatus({ ...base, openEnded: true }, TAKEN, TAKEN)).toEqual({ state: "in-force" });
    expect(euStatus({ ...base, entryIntoForce: ["2016-06-08"], endOfValidity: "2028-08-31" }, TAKEN, TAKEN)).toEqual({ state: "in-force", starts: ["2016-06-08"], until: "2028-08-31" });
  });
  it("counts days across months and years", () => {
    expect(nextDay("2018-05-24")).toBe("2018-05-25");
    expect(nextDay("2020-02-28")).toBe("2020-02-29");
    expect(nextDay("2026-12-31")).toBe("2027-01-01");
  });
});

describe("resolveEu", () => {
  it("finds the act by type and number", () => {
    expect(resolveEu(findEuCitations("Директива 95/46/ЕО")[0]!, lookup)).toEqual({ found: true, act: DIR_95_46 });
    expect(resolveEu(findEuCitations("Регламент (ЕС) 2016/679")[0]!, lookup)).toMatchObject({ found: true });
  });
  it("does not know an act the table lacks", () => {
    expect(resolveEu(findEuCitations("Регламент (ЕС) 2099/1")[0]!, lookup)).toEqual({ found: false, why: "not-in-table" });
  });
  it("takes the other reading when only it exists, and chooses none when both do", () => {
    const a = EuAct.parse({ celex: "31987D0095", kind: "D", year: 1987, number: 95 });
    const b = EuAct.parse({ celex: "31995D0087", kind: "D", year: 1995, number: 87 });
    const c = findEuCitations("Решение № 87/95/ЕИО")[0]!;
    expect(resolveEu(c, (x) => (x === a.celex ? a : undefined))).toEqual({ found: true, act: a });
    expect(resolveEu(c, (x) => (x === a.celex ? a : x === b.celex ? b : undefined))).toEqual({ found: false, why: "two-readings" });
  });
  it("links to the act on EUR-Lex", () => {
    expect(eurLexUrl("32016R0679")).toBe("https://eur-lex.europa.eu/legal-content/BG/TXT/?uri=CELEX:32016R0679");
  });
});

describe("the schema of a snapshot line", () => {
  it("is the one in packages/schema/murtvi.schema.json", () => {
    const REPO = path.resolve(__dirname, "../../..");
    const json = JSON.parse(readFileSync(path.join(REPO, "packages/schema/murtvi.schema.json"), "utf8")) as { $defs: Record<string, { properties: object; required: string[] }> };
    expect(Object.keys(json.$defs.EuAct!.properties).sort()).toEqual(Object.keys(EuAct.shape).sort());
    expect(json.$defs.EuAct!.required).toEqual(["celex", "kind", "year", "number"]);
    expect(() => EuAct.parse({ celex: "32016R0679R(01)", kind: "R", year: 2016, number: 679 })).toThrow();
  });
});

describe("euAnswer", () => {
  const src = { takenAt: TAKEN, attributionBg: "Източник: Служба за публикации на Европейския съюз", get: lookup };
  it("carries the day of the snapshot, the credit and the link, always", () => {
    for (const text of ["Регламент (ЕС) 2016/679", "Директива 95/46/ЕО", "Регламент (ЕО) № 1/95", "Регламент (ЕС) 2099/1"]) {
      expect(euAnswer(findEuCitations(text)[0]!, src, TAKEN)).toMatchObject({ asOf: TAKEN, source: src.attributionBg, label: text });
    }
    expect(euAnswer(findEuCitations("Регламент (ЕС) 2016/679")[0]!, src, TAKEN)).toEqual({
      label: "Регламент (ЕС) 2016/679",
      kind: "R",
      state: "in-force",
      starts: ["2016-05-24", "2018-05-25"],
      celex: "32016R0679",
      href: "https://eur-lex.europa.eu/legal-content/BG/TXT/?uri=CELEX:32016R0679",
      asOf: TAKEN,
      source: src.attributionBg,
    });
  });
  it("names who repealed a directive, and an unflagged act has no data", () => {
    expect(euAnswer(findEuCitations("Директива 95/46/ЕО")[0]!, src, TAKEN)).toMatchObject({ state: "not-in-force", since: "2018-05-25", until: "2018-05-24", by: [{ celex: "32016R0679", href: eurLexUrl("32016R0679") }] });
    expect(euAnswer(findEuCitations("Регламент (ЕО) № 1/95")[0]!, src, TAKEN)).toMatchObject({ state: "no-data", reason: "no-flag", celex: "31995R0001" });
  });
  it("does not know an act outside the table", () => {
    const a = euAnswer(findEuCitations("Рамково решение 2008/977/ПВР")[0]!, src, TAKEN);
    expect(a).toEqual({ label: "Рамково решение 2008/977/ПВР", kind: "F", state: "unknown", why: "not-in-table", asOf: TAKEN, source: src.attributionBg });
  });
  it("lists a directive's notified measures as notified", () => {
    const m = { id: "270696", title: "Закон за изменение и допълнение на Закона за защита на личните данни", journal: "Държавен вестник", number: "17", date: "2019-02-26" };
    const dir = EuAct.parse({ celex: "32016L0680", kind: "L", year: 2016, number: 680, inForce: true, entryIntoForce: ["2016-05-05"], openEnded: true, measures: [m] });
    expect(euAnswer(findEuCitations("Директива (ЕС) 2016/680")[0]!, { ...src, get: () => dir }, TAKEN).measures).toEqual([m]);
  });
});

describe("checkCitation with the EU snapshot", () => {
  const ds = demoDataset();
  const eu = { takenAt: TAKEN, attributionBg: "Източник: Служба за публикации на Европейския съюз", get: lookup };
  const day = ds.index.asOf;
  it("says what the snapshot says about the act, never about the article", () => {
    const r = checkCitation({ ...ds, eu }, "чл. 6, параграф 1 от Регламент (ЕС) 2016/679", undefined, day);
    expect(r).toMatchObject({ type: "uncovered", eu: { state: "in-force", celex: "32016R0679", asOf: TAKEN } });
  });
  it("reads an EU act named alone", () => {
    const r = checkCitation({ ...ds, eu }, "Директива 95/46/ЕО", "2020-01-01", day);
    expect(r).toMatchObject({ type: "uncovered", actText: "Директива 95/46/ЕО", eu: { state: "not-in-force", since: "2018-05-25" } });
    expect(checkCitation({ ...ds, eu }, "Директива 95/46/ЕО", "2018-05-24", day)).toMatchObject({ eu: { state: "in-force", until: "2018-05-24" } });
  });
  it("says nothing about EU acts without a snapshot, and nothing changes for other acts", () => {
    expect(checkCitation(ds, "чл. 6 от Регламент (ЕС) 2016/679", undefined, day)).not.toHaveProperty("eu");
    expect(checkCitation(ds, "Директива 95/46/ЕО", undefined, day)).toEqual({ type: "unparsed", input: "Директива 95/46/ЕО" });
    expect(checkCitation({ ...ds, eu }, "чл. 7 от Закона за нещо друго", undefined, day)).not.toHaveProperty("eu");
    expect(checkCitation({ ...ds, eu }, "чл. 7 от ЗПП", undefined, day)).toEqual(checkCitation(ds, "чл. 7 от ЗПП", undefined, day));
  });
});

describe("the answer in words", () => {
  const words = bg.check as unknown as Record<string, string>;
  const t = (key: string, values: Record<string, string | number> = {}) => words[key]!.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k]));
  const src = { takenAt: TAKEN, attributionBg: "Източник: Служба за публикации на Европейския съюз, CELLAR, © Европейски съюз.", get: lookup };
  const line = (text: string, day = TAKEN) => euHeadline(euAnswer(findEuCitations(text)[0]!, src, day), t, "bg");
  it("is one line", () => {
    expect(line("Регламент (ЕС) 2016/679")).toBe("Регламент (ЕС) 2016/679: действа");
    expect(line("Директива 95/46/ЕО")).toBe("Директива 95/46/ЕО: не действа от 25.05.2018");
    expect(line("Директива 95/46/ЕО", "2018-05-24")).toBe("Директива 95/46/ЕО: действа до 24.05.2018");
    expect(line("Директива 95/46/ЕО", "1995-01-01")).toBe("Директива 95/46/ЕО: още не е в сила");
    expect(line("Регламент (ЕО) № 1/95")).toBe("Регламент (ЕО) № 1/95: няма данни дали действа");
    expect(line("Регламент (ЕС) 2099/1")).toBe("Регламент (ЕС) 2099/1: не разпознахме акта");
  });
  it("gives both days without naming them, who repealed it, and always the day and the source", () => {
    expect(euDetails(euAnswer(findEuCitations("Регламент (ЕС) 2016/679")[0]!, src, TAKEN), t, "bg")).toEqual(["Дати на влизане в сила: 24.05.2016, 25.05.2018.", `Данни към 01.01.2027. ${src.attributionBg}`]);
    expect(euDetails(euAnswer(findEuCitations("Директива 95/46/ЕО")[0]!, src, TAKEN), t, "bg")).toEqual(["В сила от 13.12.1995.", "Отмяна или замяна: CELEX 32016R0679.", `Данни към 01.01.2027. ${src.attributionBg}`]);
    expect(euDetails(euAnswer(findEuCitations("Регламент (ЕС) 2099/1")[0]!, src, TAKEN), t, "bg")).toEqual([`Данни към 01.01.2027. ${src.attributionBg}`]);
  });
  it("names a repealing act by its title's own words, else by CELEX", () => {
    expect(euActName({ celex: "32016R0679", title: "Регламент (ЕС) 2016/679 на Европейския парламент и на Съвета от 27 април 2016 година" })).toBe("Регламент (ЕС) 2016/679");
    expect(euActName({ celex: "32019R0001", title: "Регламент (ЕС) 2019/1 за изменение на Регламент (ЕС) 2016/679" })).toBe("Регламент (ЕС) 2019/1");
    expect(euActName({ celex: "32019R0002", title: "Регламент (ЕС) 2019/1 на Комисията" })).toBe("CELEX 32019R0002");
    expect(euActName({ celex: "31989L0665", title: "Директива на Съвета от 21 декември 1989 година" })).toBe("CELEX 31989L0665");
  });
  it("writes a measure with its ДВ issue", () => {
    expect(euMeasureLine({ id: "1", title: "Закон за Министерство на вътрешните работи", number: "66", date: "2026-07-21" }, t, "bg")).toBe("Закон за Министерство на вътрешните работи, ДВ, бр. 66 от 21.07.2026");
    expect(euMeasureLine({ id: "1", type: "Закон" }, t, "bg")).toBe("Закон");
  });
});

describe("a document that cites EU acts", () => {
  const ds = demoDataset();
  const eu = { takenAt: TAKEN, attributionBg: "Източник: Служба за публикации на Европейския съюз, CELLAR, © Европейски съюз.", get: lookup };
  const day = ds.index.asOf;
  const TEXT = "На основание чл. 7 от ЗПП и в съответствие с Регламент (ЕС) 2016/679, който отмени Директива 95/46/ЕО, както и чл. 6 от Регламент (ЕС) 2016/679.";
  const words = (ns: Record<string, unknown>) => (key: string, values: Record<string, string | number> = {}) => {
    const v = key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], ns);
    return typeof v === "string" ? v.replace(/\{(\w+)[^}]*\}/g, (_, k: string) => String(values[k] ?? "")) : key;
  };
  const tc = words(bg.check);
  const t = words(bg.decree);

  it("reads each EU act once, on the device, with how often it is cited", () => {
    const r = readDecree(TEXT, [{ slug: "zpp", short: "ЗПП", title: "Закон за примерните препратки" }])!;
    expect(r.eu).toEqual([
      { kind: "R", celex: "32016R0679", label: "Регламент (ЕС) 2016/679", count: 2 },
      { kind: "L", celex: "31995L0046", label: "Директива 95/46/ЕО", count: 1 },
    ]);
    expect(strippedReading(r).eu).toEqual(r.eu);
    expect(parseReading(JSON.parse(JSON.stringify(strippedReading(r))))).toMatchObject({ eu: r.eu });
    expect(readDecree("чл. 7 от ЗПП", [])).not.toHaveProperty("eu");
  });

  it("answers for each from the snapshot, beside the provisions and not counted in them", () => {
    const with_ = checkDecree({ ...ds, eu }, TEXT, undefined, day);
    const without = checkDecree(ds, TEXT, undefined, day);
    if (with_.type !== "decree" || without.type !== "decree") throw new Error("not checked");
    expect(with_.eu!.map((e) => [e.cited.label, e.answer.state, e.cited.count])).toEqual([
      ["Регламент (ЕС) 2016/679", "in-force", 2],
      ["Директива 95/46/ЕО", "not-in-force", 1],
    ]);
    expect(without).not.toHaveProperty("eu");
    expect(with_.counts).toEqual(without.counts);
    expect(with_.links.map((l) => l.result.type)).toEqual(without.links.map((l) => l.result.type));
  });

  it("refuses a malformed EU act in a posted reading", () => {
    const base = { citations: [], dates: [] };
    expect(parseReading({ ...base, eu: [{ kind: "R", celex: "32016R0679; DROP", label: "x" }] })).toBe("Malformed EU act.");
    expect(parseReading({ ...base, eu: [{ kind: "X", celex: "32016R0679", label: "x" }] })).toBe("Malformed EU act.");
    expect(parseReading({ ...base, eu: "all" })).toMatch(/reading\.eu/);
  });

  it("the report and its link carry them; the text says the day and the source once", () => {
    const r = checkDecree({ ...ds, eu }, TEXT, undefined, day);
    if (r.type !== "decree") throw new Error("not checked");
    const back = readDecreeFragment(decreeFragment(r))!;
    expect(back.reading.eu).toEqual(r.eu!.map((e) => e.cited));
    const again = checkReading({ ...ds, eu }, back.reading, back.date, day);
    expect(again.type === "decree" && again.eu).toEqual(r.eu);
    const rep = decreeReport(r, { lang: "bg", kind: "document" });
    const text = reportText(rep, t, tc, "bg");
    expect(text).toContain("Право на ЕС\n• Регламент (ЕС) 2016/679: действа. Дати на влизане в сила: 24.05.2016, 25.05.2018. https://eur-lex.europa.eu/legal-content/BG/TXT/?uri=CELEX:32016R0679\n• Директива 95/46/ЕО: не действа от 25.05.2018. В сила от 13.12.1995. Отмяна или замяна: CELEX 32016R0679.");
    expect(text).toContain(`Проверяваме акта, не отделния член. Данни към 01.01.2027. ${eu.attributionBg}`);
    expect(text.split(eu.attributionBg).length).toBe(2);
    expect(reportJson(r).euActs).toEqual([
      { label: "Регламент (ЕС) 2016/679", celex: "32016R0679", times: 2, state: "in-force", line: "Регламент (ЕС) 2016/679: действа", details: ["Дати на влизане в сила: 24.05.2016, 25.05.2018."], url: "https://eur-lex.europa.eu/legal-content/BG/TXT/?uri=CELEX:32016R0679", asOf: TAKEN, source: eu.attributionBg },
      { label: "Директива 95/46/ЕО", celex: "31995L0046", times: 1, state: "not-in-force", line: "Директива 95/46/ЕО: не действа от 25.05.2018", details: ["В сила от 13.12.1995.", "Отмяна или замяна: CELEX 32016R0679."], url: "https://eur-lex.europa.eu/legal-content/BG/TXT/?uri=CELEX:31995L0046", asOf: TAKEN, source: eu.attributionBg },
    ]);
    const plain = checkDecree(ds, TEXT, undefined, day);
    expect(plain.type === "decree" && reportJson(plain)).not.toHaveProperty("euActs");
  });
});

describe("two ends of validity", () => {
  const act = EuAct.parse({ celex: "31995L0026", kind: "L", year: 1995, number: 26, inForce: false, endsStated: ["9999-12-31", "2000-03-27"], conflicts: ["endOfValidity"] });
  const src = { takenAt: TAKEN, attributionBg: "Източник", get: (c: string) => (c === act.celex ? act : undefined) };
  const t = (key: string, values: Record<string, string | number> = {}) => (bg.check as Record<string, unknown>)[key]!.toString().replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

  it("shows both days and chooses none", () => {
    const a = euAnswer({ celex: act.celex, label: "Директива 95/26/ЕО", kind: "L" }, src, TAKEN);
    expect(a).toMatchObject({ state: "no-data", reason: "two-ends", ends: ["2000-03-27", "9999-12-31"] });
    expect(a).not.toHaveProperty("until");
    expect(a).not.toHaveProperty("since");
    expect(euHeadline(a, t, "bg")).toBe("Директива 95/26/ЕО: в CELLAR има два края: 27.03.2000 и без край");
  });
});
