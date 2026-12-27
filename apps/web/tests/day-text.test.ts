// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { checkDay, isoDays, readDay, writeDay } from "@/lib/ui/day-text";
import { fragment } from "@/lib/ui/fragment";
import { leaves } from "@/lib/ui/going";

describe("a day as it is written", () => {
  it("is read in every usual form", () => {
    for (const s of ["12.05.2020", "12.5.2020", "12.05.2020 г.", "12. 5. 2020", "12/05/2020", "12-05-2020", "12052020", "2020-05-12", "12 май 2020", "12 Май 2020 г."]) expect(readDay(s), s).toBe("2020-05-12");
    expect(readDay("1 септември 2019")).toBe("2019-09-01");
    expect(readDay("3 юли 2019")).toBe("2019-07-03");
  });
  it("is nothing when the calendar has no such day or it is not a day", () => {
    for (const s of ["31.02.2026", "2026-02-31", "12.13.2020", "12.05.20", "май 2020", "2020", "", "x"]) expect(readDay(s), s).toBeUndefined();
  });
  it("is written back with dots", () => {
    expect(writeDay("2020-05-12")).toBe("12.05.2020");
    expect(writeDay("вчера")).toBe("вчера");
  });
  it("says what is wrong", () => {
    expect(checkDay(" ")).toEqual({ day: "" });
    expect(checkDay("12.05")).toEqual({ problem: "format" });
    expect(checkDay("30.02.2020")).toEqual({ problem: "impossible" });
    expect(checkDay("01.01.1900", "1991-07-13")).toEqual({ problem: "min" });
    expect(checkDay("01.01.2100", undefined, "2026-12-19")).toEqual({ problem: "max" });
    expect(checkDay("12.05.2020", "2020-05-12", "2020-05-12")).toEqual({ day: "2020-05-12" });
  });
  it("in a query has one address", () => {
    expect(isoDays(new URLSearchParams("q=чл. 5&den=12.05.2020"))?.get("den")).toBe("2020-05-12");
    expect(isoDays(new URLSearchParams("ot=1.1.2019&do=2020-05-12"))?.toString()).toBe("ot=2019-01-01&do=2020-05-12");
    for (const s of ["", "den=2020-05-12", "den=2026-02-31", "ot=1990&do=2010", "q=12.05.2020"]) expect(isoDays(new URLSearchParams(s)), s).toBeNull();
  });
});

describe("the address", () => {
  it("with a malformed escape names no place", () => {
    expect(fragment("#%")).toBe("");
    expect(fragment("#50%")).toBe("");
    expect(fragment("#%D0%B0")).toBe("а");
  });
  it("of the same page is not another page", () => {
    const here = "https://x.bg/aktove?q=a#b";
    expect(leaves("/aktove?q=a#c", here)).toBe(false);
    expect(leaves("/aktove?q=b", here)).toBe(true);
    expect(leaves("/komisii", here)).toBe(true);
  });
});
