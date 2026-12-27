// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { ageOf } from "@/lib/ui/blame";
import { bareLabel, citeWords, definiteTitle, fullCitation } from "@/lib/ui/cite-words";
import { gilbert } from "@/lib/ui/gilbert";
import { num, percent } from "@/lib/ui/num";
import { layoutMap, type MapAct } from "@/lib/ui/ref-map";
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
