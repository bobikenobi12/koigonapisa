// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Two units under one number, as the export gives them: ЗЕС чл. 21, ал. 6 and КСО, ДР § 1, ал. 2, т. 38,
 * where both are in force, and those where only the second still is (ЗАП, ЗБИЯЕ, ППЗАДС, ЗСПЗЗ).
 */

import type { Act, Unit, Version } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import { lawHref } from "@/components/search/address";
import { contentsHtml, contentsOf } from "@/lib/act-contents";
import { articleOf, changesInIssue } from "@/lib/legal/changes";
import { checkCitation, checkUnit } from "@/lib/legal/check";
import { provisionText } from "@/lib/legal/answer";
import { parsePathSlug, type Seg } from "@/lib/legal/path";
import { asExported, firstSlug, isSecond, secondUnder, unitHref, withSecondUnits } from "@/lib/legal/second-unit";
import { struckOn } from "@/lib/legal/unit-status";
import { fingerprint } from "@/lib/lawyer-crypto";
import { versionAt } from "@/lib/legal/timeline";
import { actMarkdown, provisionMarkdown } from "@/lib/markdown";
import { toolGetAct, toolGetProvision } from "@/lib/mcp-tools";
import { historyOf, neighbours } from "@/lib/provision-history";
import { plainTextOn } from "@/lib/provision-text";
import { articleLabel, numberOf, readerHtml, readerLayout, type ReaderLabels } from "@/lib/reader-html";
import { hitHref, search, searchIndex } from "@/lib/search";
import { unitsUnder } from "@/lib/view";
import { demoDataset } from "./helpers";

const DAY = "2026-12-28";
type Dv = [year: number, number: number, date: string];
const v = (from: string, status: Version["status"], text: string | undefined, [year, number, date]: Dv, type: Version["cause"]["type"], lineage: number, to?: string): Version => ({
  span: { from, ...(to ? { to } : {}) },
  status,
  cause: { type, dv: { year, number, date } },
  ...(text === undefined ? {} : { text }),
  lineage,
});
const unit = (slug: string, label: string, versions: Version[], parallel?: Version[]): Unit => ({
  slug,
  path: parsePathSlug(slug) as Seg[],
  label,
  ...(/\/(?:al|t|b)-/.test(slug) ? { parent: slug.slice(0, slug.lastIndexOf("/")) } : {}),
  versions,
  ...(parallel ? { parallel } : {}),
});

const base = demoDataset();
const act = (slug: string, short: string, title: string, units: Unit[]): Act => {
  const { titleEn: _, ...summary } = base.acts[0]!.summary;
  return { summary: { ...summary, slug, short, title }, timeline: [], units, references: [], findings: [] };
};

const Y2021: Dv = [2021, 20, "2021-03-09"];
const Y2025: Dv = [2025, 99, "2025-11-21"];
const Y2026: Dv = [2026, 17, "2026-02-13"];
const FIRST = "Комисията изпълнява функциите на Координатор за цифровите услуги по чл. 49, параграф 2 от Регламент (ЕС) 2022/2065.";
const SECOND = "Комисията е национален компетентен орган за субектите по чл. 4, т. 3, букви „а“ и „б“ и приложение II, т. 1 от Закона за киберсигурност.";
const zesData = act("zes", "ЗЕС", "Закон за електронните съобщения", [
  unit("chl-21", "чл. 21", [v("2021-03-12", "live", undefined, Y2021, "enacted", 1)]),
  unit("chl-21/al-5", "чл. 21, ал. 5", [v("2021-03-12", "live", "Комисията е независим орган.", Y2021, "enacted", 2)]),
  unit(
    "chl-21/al-6",
    "чл. 21, ал. 6",
    [v("2025-11-25", "live", FIRST, Y2025, "inserted", 3711)],
    [v("2026-02-13", "pending", SECOND, Y2026, "inserted", 3955, "2026-02-17"), v("2026-02-17", "live", SECOND, Y2026, "inserted", 3955)],
  ),
  unit("chl-22", "чл. 22", [v("2021-03-12", "live", "Комисията има председател.", Y2021, "enacted", 4)]),
]);
const zes = withSecondUnits(zesData);

const Y2023a: Dv = [2023, 84, "2023-10-06"];
const Y2023b: Dv = [2023, 85, "2023-10-10"];
const P = "dr/par-1/al-2";
const kso = withSecondUnits(
  act("kso", "КСО", "Кодекс за социално осигуряване", [
    unit("dr/par-1", "§ 1 от ДР", [v("2003-01-01", "live", undefined, Y2021, "enacted", 1)]),
    unit(P, "§ 1, ал. 2 от ДР", [v("2003-01-01", "live", "По смисъла на част втора:", Y2021, "enacted", 2)]),
    unit(`${P}/t-38`, "§ 1, ал. 2, т. 38 от ДР", [v("2023-10-10", "live", "„Обвързани лица“ са:", Y2023a, "inserted", 4738)], [v("2023-10-10", "live", "„Паневропейски персонален пенсионен продукт“ е понятие по смисъла на чл. 2, т. 2 от Регламент (ЕС) 2019/1238.", Y2023b, "inserted", 4800)]),
    unit(`${P}/t-38/b-a`, "§ 1, ал. 2, т. 38, б. „а“ от ДР", [v("2023-10-10", "live", "лица в група;", Y2023a, "inserted", 4739)]),
    unit(`${P}/t-38/b-b`, "§ 1, ал. 2, т. 38, б. „б“ от ДР", [v("2023-10-10", "live", "други лица.", Y2023a, "inserted", 4740)]),
    unit(`${P}/t-39`, "§ 1, ал. 2, т. 39 от ДР", [v("2023-10-10", "live", "„Дял“ е част.", Y2023b, "inserted", 4741)]),
  ]),
);

const labels = { repealed: "отм.", voided: "п.", state: String, tier: String, kind: String, more: String, wrote: "", original: "първи", seed: "", zone: String, table: String, tableHint: "" } as unknown as ReaderLabels;
const ds = { index: { ...base.index, asOf: DAY }, acts: [zes] };

describe("the second unit under a number", () => {
  it("stands after the first and its parts", () => {
    expect(zes.units.map((u) => u.slug)).toEqual(["chl-21", "chl-21/al-5", "chl-21/al-6", "chl-21/al-6--2", "chl-22"]);
    expect(kso.units.map((u) => u.slug).slice(2)).toEqual([`${P}/t-38`, `${P}/t-38/b-a`, `${P}/t-38/b-b`, `${P}/t-38--2`, `${P}/t-39`]);
    expect(plainTextOn(unitsUnder(kso, P), DAY)).toMatch(/38\. „Обвързани лица“ са:\nа\) лица в група;\nб\) други лица\.\n38\. „Паневропейски .+\n39\. „Дял“/);
  });

  it("is named by its issue, and the label still splits into its parts", () => {
    const second = zes.units[3]!;
    expect(second.label.replace("\u00a0", " ")).toBe("чл. 21, ал. 6 (ДВ, бр. 17 от 2026 г.)");
    expect([numberOf(second), articleLabel(second), articleOf(second), articleOf(kso.units[5]!)]).toEqual(["(6)", "чл. 21", "чл. 21", "§ 1 от ДР"]);
  });

  it("is not in the data given out", () => {
    expect(asExported(zes)).toEqual(zesData);
    expect(firstSlug("chl-21/al-6--2")).toBe("chl-21/al-6");
    expect(asExported(zesData)).toEqual(zesData);
  });

  it("has an address on the page of the number", () => {
    expect(unitHref("zes", "chl-21/al-6--2", "?den=2026-03-01")).toBe("/akt/zes/chl-21/al-6?den=2026-03-01#chl-21/al-6--2");
    expect(lawHref("zes", "chl-21/al-6--2")).toBe("/akt/zes/chl-21/al-6#chl-21/al-6--2");
    expect(lawHref("zes", "chl-21/al-6", "2026-03-01")).toBe("/akt/zes/chl-21/al-6?den=2026-03-01");
  });

  it("takes its own parts with it", () => {
    const one = (text: string) => [v("2020-01-01", "live", text, Y2021, "inserted", 1)];
    const both = withSecondUnits(act("x", "Х", "Закон", [unit("chl-1", "чл. 1", one("А"), one("Б")), unit("chl-1/al-1", "чл. 1, ал. 1", one("а1"), one("б1")), unit("chl-1/al-2", "чл. 1, ал. 2", one("а2")), unit("chl-2", "чл. 2", one("В"))]));
    expect(both.units.map((u) => u.slug)).toEqual(["chl-1", "chl-1/al-1", "chl-1/al-2", "chl-1--2", "chl-1--2/al-1", "chl-2"]);
    expect(both.units[4]!.parent).toBe("chl-1--2");
    expect(plainTextOn(secondUnder(both, "chl-1"), DAY)).toBe("Б\n(1) б1");
    expect(unitsUnder(both, "chl-1").some((u) => isSecond(u.slug))).toBe(false);
    expect(neighbours(both.units, both.units[0]!, DAY).next?.slug).toBe("chl-2");
  });

  it("is not shown when its text is not known", () => {
    const a = withSecondUnits(act("x", "Х", "Закон", [unit("pzr/par-19e", "§ 19е от ПЗР", [v("2006-01-01", "live", "Министерският съвет внася проектите.", Y2021, "amended", 1)], [v("2006-01-01", "live", undefined, Y2021, "inserted", 2)])]));
    expect(a.units.map((u) => u.slug)).toEqual(["pzr/par-19e"]);
  });

  it("leaves a chapter alone: its articles are not known apart", () => {
    const a = act("x", "Х", "Закон", [unit("glava-8", "глава осма", [v("2020-01-01", "live", undefined, Y2021, "inserted", 1)], [v("2020-01-01", "live", undefined, Y2021, "inserted", 2)])]);
    expect(withSecondUnits(a)).toBe(a);
  });
});

/** The number and its history, as a law of one provision after „чл. 1“. */
const law = (slug: string, short: string, title: string, u: Unit) => act(slug, short, title, [unit("chl-1", "чл. 1", [v("1991-01-01", "live", "Този закон урежда обществените отношения.", [1991, 1, "1991-01-01"], "enacted", 1)]), u]);

const only = [
  {
    name: "ЗАП чл. 6, ал. 3, т. 2",
    data: law("zap", "ЗАП", "Закон за автомобилните превози", unit(
      "chl-6/al-3/t-2",
      "чл. 6, ал. 3, т. 2",
      [v("2005-11-18", "live", "превоз на пътници и товари при бедствия, аварии и други;", [2005, 92, "2005-11-18"], "renumbered", 10, "2011-03-01"), v("2011-03-01", "live", "превоз на пътници и товари при бедствия, аварии и други;", [2011, 17, "2011-02-25"], "amended", 10, "2011-12-04")],
      [v("2011-02-25", "pending", "превоз на товари с моторни превозни средства;", [2011, 17, "2011-02-25"], "inserted", 11, "2011-03-01"), v("2011-03-01", "live", "превоз на товари с моторни превозни средства;", [2011, 17, "2011-02-25"], "inserted", 11)],
    )),
    first: "превоз на пътници и товари при бедствия, аварии и други;",
    second: "превоз на товари с моторни превозни средства;",
    /** Both in force. */
    both: "2011-06-01",
    history: ["2005-11-18 1", "2011-03-01 2"],
  },
  {
    name: "ЗБИЯЕ чл. 31, ал. 3",
    data: law("zbiyae", "ЗБИЯЕ", "Закон за безопасно използване на ядрената енергия", unit(
      "chl-31/al-3",
      "чл. 31, ал. 3",
      [v("2004-08-10", "pending", "Юридическите лица на бюджетна издръжка се освобождават от такси.", [2004, 70, "2004-08-10"], "renumbered", 20, "2005-01-01"), v("2005-01-01", "live", "Юридическите лица на бюджетна издръжка се освобождават от такси.", [2004, 70, "2004-08-10"], "renumbered", 20, "2010-10-16"), v("2010-10-16", "live", "Юридическите лица на бюджетна издръжка се освобождават от такси.", [2010, 80, "2010-10-12"], "amended", 20, "2011-01-01")],
      [v("2010-10-12", "pending", "Първоначалната лицензионна такса се заплаща еднократно.", [2010, 80, "2010-10-12"], "inserted", 21, "2010-10-16"), v("2010-10-16", "live", "Първоначалната лицензионна такса се заплаща еднократно.", [2010, 80, "2010-10-12"], "inserted", 21)],
    )),
    first: "Юридическите лица на бюджетна издръжка се освобождават от такси.",
    second: "Първоначалната лицензионна такса се заплаща еднократно.",
    both: "2010-11-01",
    history: ["2005-01-01 1", "2010-10-16 2"],
  },
  {
    name: "ППЗАДС приложение № 7е, т. 12",
    data: law("ppzads", "ППЗАДС", "Правилник за прилагане на Закона за акцизите и данъчните складове", unit(
      "pril-7e/red-2/t-12",
      "Приложение № 7е, ред „Прилагам следните документи:“, т. 12",
      [v("2013-12-21", "pending", "други документи: .", [2013, 110, "2013-12-21"], "amended", 30, "2014-01-01"), v("2014-01-01", "live", "други документи: .", [2013, 110, "2013-12-21"], "amended", 30, "2019-03-30"), v("2019-03-30", "live", "други документи във връзка с уведомлението.", [2019, 25, "2019-03-26"], "amended", 30, "2020-06-12")],
      [v("2020-06-12", "live", "декларации от собствениците, управителите и прокуристите.", [2020, 53, "2020-06-12"], "inserted", 31)],
    )),
    first: "други документи във връзка с уведомлението.",
    second: "декларации от собствениците, управителите и прокуристите.",
    both: undefined,
    history: ["2014-01-01 1", "2019-03-30 1", "2020-06-12 1"],
  },
  {
    name: "ЗСПЗЗ § 18 от ПЗР",
    data: law("zspzz", "ЗСПЗЗ", "Закон за собствеността и ползването на земеделските земи", unit(
      "pzr/par-18",
      "§ 18 от ПЗР",
      [v("1992-04-03", "pending", "Изпълнението на този закон се възлага на Министерския съвет, който издава правилник за неговото прилагане.", [1992, 28, "1992-04-03"], "renumbered", 40, "1992-04-07"), v("1992-04-07", "live", "Изпълнението на този закон се възлага на Министерския съвет, който издава правилник за неговото прилагане.", [1992, 28, "1992-04-03"], "renumbered", 40, "1993-06-08")],
      [v("1993-06-04", "pending", "„Жилищен имот“ по смисъла на чл. 10, ал. 7 е парцел, жилище и право на строеж в строителните граници на населените места.", [1993, 48, "1993-06-04"], "inserted", 41, "1993-06-08"), v("1993-06-08", "live", "„Жилищен имот“ по смисъла на чл. 10, ал. 7 е парцел, жилище и право на строеж в строителните граници на населените места.", [1993, 48, "1993-06-04"], "inserted", 41)],
    )),
    first: "Изпълнението на този закон се възлага на Министерския съвет, който издава правилник за неговото прилагане.",
    second: "„Жилищен имот“ по смисъла на чл. 10, ал. 7 е парцел, жилище и право на строеж в строителните граници на населените места.",
    both: "1993-06-05",
    history: ["1992-04-07 1", "1993-06-08 2"],
  },
];

describe.each(only)("only the second is in force: $name", ({ data, first, second, both, history }) => {
  const whole = withSecondUnits(data);
  const { slug, label, path } = data.units[1]!;
  const { slug: law, short } = data.summary;
  const here = whole.units.find((u) => u.slug === slug)!;
  const set = { index: { ...base.index, asOf: DAY }, acts: [whole] };
  const name = `${label}${label.endsWith("ПЗР") ? " на" : " от"} ${short}`;

  it("the act: the number has it, once, in force", () => {
    const html = readerHtml(whole, { day: DAY, prefix: "", slug: law, labels }, DAY);
    expect(html.split(`<div id='${slug}'`)).toHaveLength(2);
    expect(html).not.toContain("--2");
    expect(html).toContain(esc(second));
    expect(html).not.toContain(esc(first));
    expect(actMarkdown(whole, "bg", { demo: false, asOf: DAY }).split(second)).toHaveLength(2);
  });

  it("the provision: its text, not struck out and not gone", () => {
    expect(versionAt(here, DAY)).toMatchObject({ status: "live", text: second });
    expect(plainTextOn(unitsUnder(whole, slug), DAY)).toContain(second);
    expect(struckOn(unitsUnder(whole, slug), DAY).own).toBeUndefined();
    const other = secondUnder(whole, slug)[0];
    expect(other && versionAt(other, DAY)).toBeUndefined();
    const md = provisionMarkdown(whole, here, "bg", { demo: false, asOf: DAY });
    expect(md.split("## Редакции")[0]).toContain(second);
    expect(md).not.toContain("не се прилага");
  });

  it("while both were there, the first has the number and the second stands beside it", () => {
    expect(secondUnder(whole, slug)).toHaveLength(both ? 1 : 0);
    if (!both) return;
    expect(versionAt(here, both)?.text).toBe(first);
    expect(versionAt(secondUnder(whole, slug)[0]!, both)?.text).toBe(second);
  });

  it("its history does not take the second for a change of the first", () => {
    const events = historyOf([...unitsUnder(whole, slug), ...secondUnder(whole, slug)]);
    expect(events.flatMap((e) => e.parts.map((p) => `${e.day} ${isSecond(p.slug) ? 2 : 1}`)).sort()).toEqual(history);
    const made = events.flatMap((e) => e.parts).find((p) => p.after === second)!;
    expect([made.kind, made.before]).toEqual(["inserted", undefined]);
  });

  it("the checkers: in force", () => {
    expect(checkUnit(whole, path, DAY)).toMatchObject({ verdict: "ok", version: { text: second } });
    if (!name.startsWith("Приложение")) expect(checkCitation(set, name, DAY, DAY)).toMatchObject({ type: "verdict", verdict: "ok", text: second });
  });

  it("the API and MCP", () => {
    expect(asExported(whole)).toEqual(data);
    expect(toolGetProvision(set, law, slug)).toMatchObject({ status: "live", text: second, slug });
    const hit = search(searchIndex([whole], DAY), second).hits[0];
    expect(hit && [hit.slug, hitHref(hit)]).toEqual([slug, `/akt/${law}/${slug}`]);
  });

  it("the lawyers' fingerprint is over the versions of the export, as the pipeline's", () => {
    const f = { asOf: DAY, kind: "absent", tgt: { act: law, slug, path, label } } as unknown as Parameters<typeof fingerprint>[0];
    expect(fingerprint(f, undefined, here)).toBe(fingerprint(f, undefined, { slug, versions: data.units[1]!.versions }));
  });
});

describe("a text struck out and another in force under its number", () => {
  // ЗЗО чл. 40, ал. 1, т. 1, б. „г“: the first repealed in 2008, the second there until 2010
  const cause: Dv = [2007, 46, "2007-06-12"];
  const zzo = withSecondUnits(law("zzo", "ЗЗО", "Закон за здравното осигуряване", unit(
    "chl-40/al-2",
    "чл. 40, ал. 2",
    [v("2003-06-03", "live", "Първи текст.", [2003, 50, "2003-05-30"], "amended", 1, "2008-01-01"), v("2008-01-01", "repealed", undefined, cause, "repealed", 1)],
    [v("2003-06-03", "live", "Втори текст.", [2003, 50, "2003-05-30"], "inserted", 2, "2010-01-02")],
  )));
  it("is in force until the second ends too", () => {
    const on = (day: string) => [versionAt(zzo.units.find((u) => u.slug === "chl-40/al-2")!, day)?.status, checkUnit(zzo, parsePathSlug("chl-40/al-2") as Seg[], day).verdict];
    expect([on("2005-01-01"), on("2009-01-01"), on("2010-01-02")]).toEqual([["live", "ambiguous"], ["live", "ok"], ["repealed", "repealed"]]);
  });
});

describe("the older one is the second in the data", () => {
  const a = withSecondUnits(law("zzlznp", "ЗЗЛЗНП", "Закон", unit("chl-13/al-5", "чл. 13, ал. 5", [v("2021-09-28", "live", "По-нов.", [2021, 80, "2021-09-24"], "inserted", 1)], [v("2018-06-02", "live", "По-стар.", [2018, 44, "2018-05-29"], "renumbered", 2)])));
  it("stands first in the text, and a citation is still to the number", () => {
    expect(a.units.map((u) => u.slug)).toEqual(["chl-1", "chl-13/al-5--2", "chl-13/al-5"]);
    expect(checkUnit(a, a.units[2]!.path, DAY)).toMatchObject({ verdict: "ambiguous", unit: { slug: "chl-13/al-5" }, version: { text: "По-нов." } });
  });
});

describe("where the reader meets it", () => {
  it("the text of the act: both, each with its anchor, from the day the second is in force", () => {
    const html = readerHtml(zes, { day: DAY, prefix: "", slug: "zes", labels }, DAY);
    expect([...html.matchAll(/<div id='([^']+)'/g)].map((m) => m[1])).toEqual(zes.units.map((u) => u.slug));
    expect(html).toContain("href='/akt/zes/chl-21/al-6#chl-21/al-6--2'");
    expect(html.indexOf(esc(FIRST))).toBeLessThan(html.indexOf(esc(SECOND)));
    expect(readerHtml(zes, { day: "2026-02-14", prefix: "", slug: "zes", labels }, DAY)).not.toContain("al-6--2");
  });

  it("the contents: a second article beside the first", () => {
    const one = (text: string) => [v("2020-01-01", "live", text, Y2021, "inserted", 1)];
    const a = withSecondUnits(act("x", "Х", "Закон", [unit("chl-1", "чл. 1", one("А"), one("Б"))]));
    const layout = readerLayout(a, DAY);
    const html = contentsHtml(contentsOf(layout, new Map(), String), { slug: "x", day: DAY, asOf: DAY, part: 1, partOf: layout.partOf, problems: new Map(), labels: { problems: String, articles: "Членове" } });
    expect(html.replaceAll("\u00a0", " ")).toContain("<a href='#chl-1'>чл. 1</a><a href='#chl-1--2'>чл. 1 (ДВ, бр. 20 от 2021 г.)</a>");
  });

  it("the history, and what its issue did", () => {
    const events = historyOf([...unitsUnder(zes, "chl-21/al-6"), ...secondUnder(zes, "chl-21/al-6")]);
    expect(events.map((e) => [e.day, e.parts.map((p) => p.slug)])).toEqual([["2025-11-25", ["chl-21/al-6"]], ["2026-02-17", ["chl-21/al-6--2"]]]);
    expect(changesInIssue({ ...zes, timeline: [{ dv: { year: 2026, number: 17, date: "2026-02-13" }, change: "Изменен" }] }, { year: 2026, number: 17 })?.changes.map((c) => [c.unit.slug, c.kind])).toEqual([["chl-21/al-6--2", "inserted"]]);
  });

  it("search finds its words and opens the page at it", () => {
    const index = searchIndex([zes], DAY);
    const [hit] = search(index, "национален компетентен орган киберсигурност").hits;
    expect(hit && [hit.slug, hitHref(hit)]).toEqual(["chl-21/al-6--2", "/akt/zes/chl-21/al-6#chl-21/al-6--2"]);
    expect(search(index, "чл. 21, ал. 6 ЗЕС").jump?.slug).toBe("chl-21/al-6");
  });

  it("the check of a citation: the first text, then the second with its issue", () => {
    const r = checkCitation(ds, "чл. 21, ал. 6 от ЗЕС", DAY, DAY);
    expect(r).toMatchObject({ type: "verdict", verdict: "ambiguous", slug: "chl-21/al-6", href: "/akt/zes/chl-21/al-6", text: FIRST });
    expect(r.type === "verdict" && provisionText(r).replaceAll("\u00a0", " ")).toBe(`${FIRST}\nДВ, бр. 17 от 2026 г. ${SECOND}`);
    const before = checkCitation(ds, "чл. 21, ал. 6 от ЗЕС", "2026-01-15", DAY);
    expect(before).toMatchObject({ verdict: "ok", text: FIRST });
    expect(before).not.toHaveProperty("parts");
  });

  it("Markdown and MCP: both texts, and no slug of ours", () => {
    const opts = { demo: false, asOf: DAY };
    for (const md of [actMarkdown(zes, "bg", opts), provisionMarkdown(zes, zes.units[2]!, "bg", opts), provisionMarkdown(zes, zes.units[0]!, "bg", opts)]) {
      expect(md).toContain(FIRST);
      expect(md.indexOf(SECOND)).toBeGreaterThan(md.indexOf(FIRST));
    }
    const got = JSON.stringify([toolGetProvision(ds, "zes", "чл. 21, ал. 6"), toolGetAct(ds, "zes")]);
    expect(got).toContain(JSON.stringify(SECOND).slice(1, -1));
    expect(got).not.toContain("--2");
  });
});

function esc(s: string) {
  return s.replace(/[&<>']/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", "'": "#39" }[c]};`);
}
