// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { ageOf } from "@/lib/ui/blame";
import { bareLabel, citeWords, definiteTitle, fullCitation, joined, shortCitation } from "@/lib/ui/cite-words";
import { gilbert } from "@/lib/ui/gilbert";
import { num, percent } from "@/lib/ui/num";
import { indexHeadline } from "@/lib/buckets";
import { getIndex } from "@/lib/data";
import { layoutMap, onName, type MapAct } from "@/lib/ui/ref-map";
import { curatedMap, inText } from "@/lib/ui/ref-map-data";
import { axisYears, place } from "@/lib/ui/strip";

describe("„Без съкращения“", () => {
  it("writes the parts of a citation in words", () => {
    expect(citeWords("чл. 45, ал. 2, т. 3, б. „а“")).toBe("член 45, алинея 2, точка 3, буква „а“");
    expect(citeWords("чл. 189з")).toBe("член 189з");
    expect(citeWords("§ 5 ПЗР")).toBe("параграф 5 от преходните и заключителните разпоредби");
    expect(citeWords("чл. 189, ал. 1 – 3 и ал. 13 – 16")).toBe("член 189, алинея 1 – 3 и алинея 13 – 16");
  });

  it("gives the title of an act its article", () => {
    const cases: Record<string, string> = {
      "Закон за задълженията и договорите": "Закона за задълженията и договорите",
      "Кодекс на труда": "Кодекса на труда",
      "Търговски закон": "Търговския закон",
      "Наказателен кодекс": "Наказателния кодекс",
      "Семеен кодекс": "Семейния кодекс",
      "Наказателно-процесуален кодекс": "Наказателно-процесуалния кодекс",
      "Граждански процесуален кодекс": "Гражданския процесуален кодекс",
      "Данъчно-осигурителен процесуален кодекс": "Данъчно-осигурителния процесуален кодекс",
      "Административнопроцесуален кодекс": "Административнопроцесуалния кодекс",
      "Конституция на Република България": "Конституцията на Република България",
      "Правилник за прилагане на Закона за данък върху добавената стойност": "Правилника за прилагане на Закона за данък върху добавената стойност",
      "Наредба № 5 от 1999 г. за касовите апарати": "Наредба № 5 от 1999 г. за касовите апарати",
    };
    for (const [title, definite] of Object.entries(cases)) expect(definiteTitle(title)).toBe(definite);
  });

  it("takes the label with or without the act", () => {
    const act = { short: "ЗЗД", title: "Закон за задълженията и договорите" };
    expect(bareLabel("чл. 45 от ЗЗД", "ЗЗД")).toBe("чл. 45");
    for (const l of ["чл. 45", "чл. 45 ЗЗД", "чл. 45 от ЗЗД"]) expect(fullCitation(l, act)).toBe("член 45 от Закона за задълженията и договорите");
  });
});

describe("a part and its act", () => {
  const act = { short: "ЗПП", title: "Закон за правната помощ" };
  it("joins every kind of part with its own word", () => {
    for (const [label, short, full] of [
      ["чл. 45, ал. 2", "чл. 45, ал. 2 ЗПП", "член 45, алинея 2 от Закона за правната помощ"],
      ["§ 5", "§ 5 ЗПП", "параграф 5 от Закона за правната помощ"],
      ["§ 5 от ЗПП", "§ 5 ЗПП", "параграф 5 от Закона за правната помощ"],
      ["§ 1, т. 1 от ДР", "§ 1, т. 1 от ДР на ЗПП", "параграф 1, точка 1 от допълнителните разпоредби на Закона за правната помощ"],
      ["§ 1 от ДР на ЗПП", "§ 1 от ДР на ЗПП", "параграф 1 от допълнителните разпоредби на Закона за правната помощ"],
      ["§ 28, ал. 2 от ПЗР на ЗПП", "§ 28, ал. 2 от ПЗР на ЗПП", "параграф 28, алинея 2 от преходните и заключителните разпоредби на Закона за правната помощ"],
      ["§ 2 от ДЗР", "§ 2 от ДЗР на ЗПП", "параграф 2 от допълнителните и заключителните разпоредби на Закона за правната помощ"],
      ["Приложение № 1", "Приложение № 1 към ЗПП", "Приложение № 1 към Закона за правната помощ"],
      ["глава втора, раздел I", "глава втора, раздел I от ЗПП", "глава втора, раздел I от Закона за правната помощ"],
      ["ЗПП", "ЗПП", "Закон за правната помощ"],
    ] as const) {
      expect(shortCitation(label, act.short), label).toBe(short);
      expect(fullCitation(label, act), label).toBe(full);
    }
  });
  it("ties a number to its word and nothing else", () => {
    expect(joined("чл. 5, ал. 2, б. „а“ от Закона")).toBe("чл.\u00a05, ал.\u00a02, б.\u00a0„а“ от Закона");
    expect(joined("§ 9 от ПЗР на ЗПП")).toBe("§\u00a09 от ПЗР на ЗПП");
  });
});

describe("the map", () => {
  it("walks over every cell once, a step at a time", () => {
    for (const [w, h] of [[8, 6], [20, 8], [6, 14]] as const) {
      const walk = [...gilbert(w, h)];
      expect(new Set(walk).size).toBe(w * h);
      for (let i = 1; i < walk.length; i++) {
        const [a, b] = [walk[i - 1]!, walk[i]!];
        expect(Math.abs((a % w) - (b % w)) + Math.abs(Math.floor(a / w) - Math.floor(b / w))).toBe(1);
      }
    }
  });

  const act = (slug: string, refs: number, at: number[] = []): MapAct => ({ slug, short: slug, title: slug, refs, problems: at.map((n) => ({ id: `${slug}-${n}`, at: n, tier: "probable", label: "" })) });

  it("gives every act the area of its references and every problem a cell of its act", () => {
    const m = layoutMap([act("а", 400, [0, 399]), act("б", 900, [450]), act("в", 0)], 0.36);
    expect(m.patches.map((p) => p.act.slug)).toEqual(["а", "б"]);
    // the area inside an outline of unit steps, by the shoelace sum
    const area = (d: string) => {
      let sum = 0;
      for (const loop of d.split("z").filter(Boolean)) {
        let [x, y] = loop.match(/^M(\d+) (\d+)/)!.slice(1).map(Number) as [number, number];
        for (const s of loop.matchAll(/([hv])(-?\d+)/g)) {
          const n = Number(s[2]);
          if (s[1] === "h") {
            sum -= n * y;
            x += n;
          } else y += n;
        }
      }
      return sum;
    };
    expect(m.patches.map((p) => area(p.path))).toEqual([400, 900]);
    expect(m.hits).toHaveLength(3);
    for (const h of m.hits) expect(h.x < m.w && h.y < m.h).toBe(true);
    expect(m.w * m.h - 1300).toBeLessThan(60);
  });

  // the invented demo acts declare other counts than they hold; CI has the certified export
  it.skipIf(getIndex().demo)("adds up to the headline: the references in the text today, and every problem once", () => {
    const { totals } = getIndex();
    const acts = curatedMap();
    expect(acts.reduce((n, a) => n + a.refs, 0)).toBe(totals.references);
    const tiers = acts.flatMap((a) => a.problems).filter((p) => p.tier === "signal").length;
    const head = indexHeadline(getIndex());
    expect([acts.reduce((n, a) => n + a.problems.length, 0) - tiers, tiers]).toEqual([head.defects, head.signals]);
  });

  it("counts a reference from its first day to the day before its last", () => {
    const on = (from: string, to?: string) => inText({ live: { from, ...(to ? { to } : {}) } }, "2026-12-19");
    expect([on("2020-01-01"), on("2026-12-19"), on("2027-01-01"), on("2020-01-01", "2026-12-19"), on("2020-01-01", "2027-01-01")]).toEqual([true, true, false, false, true]);
  });

  it("never lays a square over a name or outside the picture, whatever the sizes", () => {
    const dense = ["КСО", "ЗПФИ", "АПК", "ЗООС"].map((s, i) => act(s, 900 + i * 700, Array.from({ length: 30 }, (_, k) => k * 25)));
    // other sizes and places every time, the same on every run
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const some = Array.from({ length: 8 }, () =>
      Array.from({ length: 12 + rnd(30) }, (_, i) => {
        const refs = 40 + rnd(900);
        return act("ЗАКОНИТЕ".slice(0, 2 + rnd(6)) + i, refs, Array.from({ length: rnd(60) }, () => rnd(refs)));
      }),
    );
    for (const [acts, ratio] of [dense, curatedMap(), ...some].flatMap((a) => [[a, 0.36], [a, 1.15]] as const)) {
      const m = layoutMap(acts, ratio);
      expect(m.hits).toHaveLength(acts.reduce((n, a) => n + a.problems.length, 0));
      for (const p of m.patches) if (p.name) for (const h of m.hits) expect(onName({ ...p.name, letters: p.act.short.length }, h.x, h.y, m.side * 0.8), `${h.id} on ${p.act.short}`).toBe(false);
      for (const h of m.hits) expect(h.x + 0.5 - m.side / 2 >= -1e-9 && h.x + 0.5 + m.side / 2 <= m.w + 1e-9 && h.y + 0.5 - m.side / 2 >= -1e-9 && h.y + 0.5 + m.side / 2 <= m.h + 1e-9).toBe(true);
    }
  });
});

describe("small helpers", () => {
  it("places days and round years", () => {
    expect(place("2010-01-01", "2000-01-01", "2020-01-01")).toBeCloseTo(50, 1);
    expect(place("1990-01-01", "2000-01-01", "2020-01-01")).toBe(0);
    expect(axisYears("1999-04-02", "2026-12-19").map((y) => y.year)).toEqual([2000, 2005, 2010, 2015, 2020].filter((y) => y > 1999));
  });
  it("grades age and writes numbers", () => {
    const days = ["1999-01-01", "2005-01-01", "2012-01-01", "2025-01-01"];
    expect(days.map((d) => ageOf(d, days))).toEqual([1, 2, 3, 4]);
    expect(num(5528).replace(/\s/g, " ")).toBe("5 528");
    expect(percent(4, 1000)).toBe("0,4 %");
    expect(percent(14, 100)).toBe("14 %");
  });
});
