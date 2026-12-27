// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { getAllFindings } from "@/lib/data";
import { sourceWords } from "@/lib/legal/source-words";

describe("the export's Bulgarian sentences on a page", () => {
  it("change types are Bulgarian", () => {
    expect(sourceWords("чл. 189, ал. 13 от ЗДвП: ks-voided, ДВ, бр. 20 от 2012 г.", "bg")).toBe("чл. 189, ал. 13 от ЗДвП: решение на КС, ДВ, бр. 20 от 2012 г.");
    expect(sourceWords("чл. 5 от ЗСВ: repealed, ДВ, бр. 1 от 2020 г.", "bg")).toBe("чл. 5 от ЗСВ: отмяна, ДВ, бр. 1 от 2020 г.");
  });

  it("one full stop after „г.“, no „seed“, dates as people write them", () => {
    expect(sourceWords("отменена с ДВ, бр. 84 от 2023 г.. Препратката е неработеща.", "bg")).toBe("отменена с ДВ, бр. 84 от 2023 г. Препратката е неработеща.");
    expect(sourceWords("консолидиран текст (Министерство на правосъдието, seed), не от ДВ", "bg")).toBe("консолидиран текст (Министерство на правосъдието), не от ДВ");
    expect(sourceWords("(по бележка в seed текста)", "bg")).toBe("(по бележка в консолидирания текст)");
    expect(sourceWords("в сила от 2016-01-01: „схеми…“", "bg")).toBe("в сила от 01.01.2016: „схеми…“");
  });

  it("leaves English as it is", () => {
    expect(sourceWords("repealed, ДВ", "en")).toBe("repealed, ДВ");
  });

  it("no finding of the export shows a pipeline word or a doubled full stop", () => {
    const bad = getAllFindings().flatMap((f) => [f.explanation.bg, ...f.anchors.map((a) => a.fact ?? "")].map((s) => sourceWords(s, "bg")).filter((s) => /\b(amended|inserted|renumbered|repealed|ks-voided|lapsed|seed)\b|г\.\.(?!\.)/.test(s)).map((s) => `${f.id}: ${s.slice(0, 120)}`));
    expect(bad).toEqual([]);
  });
});
