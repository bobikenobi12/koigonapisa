// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { celexOf, findEuCitations, parseEuAct } from "@/lib/legal/eu-cite";

interface Case {
  text: string;
  from: string;
  acts: { kind: string; year: number; number: number; celex: string; alt?: string }[];
}
const REPO = path.resolve(__dirname, "../../..");
const { cases } = JSON.parse(readFileSync(path.join(REPO, "data/citation-cases/eu.json"), "utf8")) as { cases: Case[] };

describe("EU acts as our own acts cite them (data/citation-cases/eu.json)", () => {
  it("has the cases", () => {
    expect(cases.length).toBeGreaterThan(40);
  });
  it.each(cases.map((c) => [c.from, c.text, c] as const))("%s: %s", (_from, _text, c) => {
    const found = findEuCitations(c.text).map(({ kind, year, number, celex, alt }) => ({ kind, year, number, celex, ...(alt ? { alt } : {}) }));
    expect(found).toEqual(c.acts);
  });
});

describe("findEuCitations", () => {
  it("says where each act is and writes it under its own noun", () => {
    const text = "за изменение на директиви 97/7/ЕО, 98/27/ЕО и 2002/65/ЕО на Европейския парламент";
    const found = findEuCitations(text);
    expect(found.map((f) => f.label)).toEqual(["Директива 97/7/ЕО", "Директива 98/27/ЕО", "Директива 2002/65/ЕО"]);
    expect(found.map((f) => text.slice(f.start, f.end))).toEqual(["97/7/ЕО", "98/27/ЕО", "2002/65/ЕО"]);
  });

  it("reads the year wherever it stands when only one number can be a year", () => {
    expect(findEuCitations("Регламент (ЕС) № 2016/679")[0]).toMatchObject({ celex: "32016R0679" });
    expect(findEuCitations("Регламент (ЕС) 679/2016")[0]).toMatchObject({ celex: "32016R0679" });
    expect(findEuCitations("Регламент (ЕС) 2016/679")[0]).not.toHaveProperty("alt");
  });

  it("keeps the other reading when both numbers can be a year", () => {
    expect(findEuCitations("Решение № 87/95/ЕИО")[0]).toMatchObject({ celex: "31995D0087", alt: "31987D0095" });
    expect(findEuCitations("Решение 87/95/ЕИО")[0]).toMatchObject({ celex: "31987D0095", alt: "31995D0087" });
    // a regulation is year/number only from 2015, and number/year only until 2014
    expect(findEuCitations("Регламент (ЕС) 2016/2031")[0]).toEqual(expect.objectContaining({ celex: "32016R2031" }));
    expect(findEuCitations("Регламент (ЕС) 2016/2031")[0]).not.toHaveProperty("alt");
    expect(findEuCitations("Регламент (ЕС) № 2016/2031")[0]).toMatchObject({ celex: "32016R2031" });
    expect(findEuCitations("Регламент (ЕО) № 1999/2000")[0]).toMatchObject({ celex: "32000R1999" });
    expect(findEuCitations("Регламент (ЕО) № 1999/2000")[0]).not.toHaveProperty("alt");
    // a directive has always been year/number
    expect(findEuCitations("Директива 95/96/ЕО")[0]).toMatchObject({ celex: "31995L0096" });
    expect(findEuCitations("Директива 95/96/ЕО")[0]).not.toHaveProperty("alt");
  });

  it("reads inflected and capital forms, Latin look-alike letters, and a framework decision", () => {
    expect(findEuCitations("на Регламента (ЕС) 2016/679 и на директивата (ЕС) 2016/680").map((f) => f.celex)).toEqual(["32016R0679", "32016L0680"]);
    expect(findEuCitations("РЕГЛАМЕНТ (EC) 2016/679")[0]?.celex).toBe("32016R0679");
    expect(findEuCitations("Директива 95/12/EО")[0]?.celex).toBe("31995L0012");
    expect(findEuCitations("и за отмяна на Рамково решение 2008/977/ПВР на Съвета")).toMatchObject([{ kind: "F", celex: "32008F0977", label: "Рамково решение 2008/977/ПВР" }]);
  });

  it("does not take a Bulgarian decision, a date or a quantity for an EU act", () => {
    for (const text of [
      "Решение № 5/2010 на Министерския съвет",
      "Решение № 12 от 2010 г. на Конституционния съд",
      "Регламент 1/2003",
      "Директива 12/34",
      "регламент (ЕС) 0/2016",
      "Регламент (ЕС) № 123/456",
      "Регламент (ЕС) 2016/679/5",
      "с решение 2010/261 от протокол",
    ]) {
      expect(findEuCitations(text), text).toEqual([]);
    }
  });

  it("stops a list at something that is not an EU act", () => {
    expect(findEuCitations("Директива 2004/18/ЕО и 5/2010").map((f) => f.celex)).toEqual(["32004L0018"]);
    expect(findEuCitations("Регламент (ЕС) 2016/679 използва").map((f) => f.celex)).toEqual(["32016R0679"]);
  });
});

describe("parseEuAct", () => {
  it("reads the act part of a citation", () => {
    expect(parseEuAct("Регламент (ЕО) № 1/2003 на Съвета")).toMatchObject({ kind: "R", year: 2003, number: 1, celex: "32003R0001", label: "Регламент (ЕО) № 1/2003" });
    expect(parseEuAct("„Регламент (ЕИО) № 2137/85“")).toMatchObject({ celex: "31985R2137" });
    expect(parseEuAct("Закона за данък върху добавената стойност и Директива 2006/112/ЕО")).toBeNull();
  });
  it("makes CELEX numbers", () => {
    expect(celexOf("L", 1995, 46)).toBe("31995L0046");
  });
});
