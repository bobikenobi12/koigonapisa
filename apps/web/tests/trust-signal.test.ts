// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { beforeHistory, trustBoundary } from "@/lib/trust";

describe("a day before our text of the act begins", () => {
  const r = { act: { short: "НК" }, label: "чл. 5", knownFrom: "2026-06-20" };
  it("says from when we have the text, and claims nothing about the law", () => {
    expect(beforeHistory(r, "bg")).toBe("Не е проверено. Имаме текста на НК от 20.06.2026 нататък. За по-ранна дата не знаем дали чл. 5 е в сила.");
    expect(beforeHistory(r, "en")).toContain("begins on 2026-06-20");
    expect(beforeHistory({ ...r, reason: "unknown-unit" }, "bg")).toContain("Нямаме първоначалния текст на НК");
  });
});

describe("trust boundary of a signal", () => {
  it("without a proof says Lean proves nothing", () => {
    expect(trustBoundary("repealed", "signal", "bg").proves).toContain("Няма машинно доказателство");
  });
  it("with a proof says what the kernel checked, and why it is still a signal", () => {
    const tb = trustBoundary("repealed", "signal", "bg", true);
    expect(tb.proves).toContain("тази разпоредба от диапазона");
    expect(tb.doesNotProve).toContain("диапазонът води и до действащи разпоредби");
    expect(trustBoundary("repealed", "signal", "en", true).proves).toContain("member of the range");
  });
  it("a proved finding of another tier is unchanged", () => {
    expect(trustBoundary("repealed", "probable", "bg", true)).toEqual(trustBoundary("repealed", "probable", "bg"));
  });
});
