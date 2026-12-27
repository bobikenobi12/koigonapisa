// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** A checked citation as a sentence, its links, and the guard that keeps documents out of the citation field. */

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import bg from "@/messages/bg.json";
import { answerOf, dayHref, isText, provisionText } from "@/lib/legal/answer";
import { checkCitation, type CheckVerdict, type CheckVerdictResult } from "@/lib/legal/check";
import { resolveActName } from "@/lib/legal/citation";
import { partMarker } from "@/lib/legal/path";
import { looksLikeDocument, MAX_CITATION_CHARS } from "@/lib/legal/document-guard";
import { decreeQuestion } from "@/components/check/decree-question";
import { readDecree } from "@/lib/legal/decree";
import { demoDataset } from "./helpers";

const ds = demoDataset();
const t = createTranslator({ locale: "bg", messages: bg, namespace: "check" });
const base: CheckVerdictResult = {
  type: "verdict",
  input: "",
  date: "2024-05-12",
  asOf: "2026-12-19",
  act: { slug: "zzd", short: "ЗЗД", title: "Закон за задълженията и договорите" },
  path: [{ t: "art", n: 45 }],
  slug: "chl-45",
  label: "чл. 45 от ЗЗД",
  verdict: "ok",
  tier: "signal",
  href: "/akt/zzd/chl-45?den=2024-05-12",
  version: { from: "2021-06-02", to: "2025-01-01" },
};
const say = (verdict: CheckVerdict, over: Partial<CheckVerdictResult> = {}) => {
  const a = answerOf({ ...base, ...over, verdict }, "bg");
  return t.markup(`answer.${a.key}`, { ...a.values, cite: (c) => c, law: (c) => c });
};

describe("the answer in a sentence", () => {
  it("says yes, no or not yet, for every verdict, without a raw key or an English word", () => {
    expect(say("ok")).toBe("Да, чл. 45 от ЗЗД е в сила към 12.05.2024.");
    expect(say("repealed")).toBe("Не, чл. 45 от ЗЗД не е в сила към 12.05.2024. Разпоредбата е отменена от 02.06.2021.");
    expect(say("ks-voided")).toMatch(/^Не, чл\. 45 от ЗЗД не се прилага/);
    expect(say("pending")).toBe("Още не. Към 12.05.2024 чл. 45 от ЗЗД не е в сила, влиза в сила на 01.01.2025.");
    expect(say("pending", { version: { from: "2021-06-02" } })).toBe("Още не. Към 12.05.2024 чл. 45 от ЗЗД не е в сила.");
    expect(say("dangling")).toBe("Не, в ЗЗД няма чл. 45.");
    expect(say("absent")).toBe("Не, към 12.05.2024 в ЗЗД няма чл. 45.");
    expect(say("act-repealed")).toBe("Не, към 12.05.2024 целият акт е отменен: ЗЗД.");
    for (const v of ["ok", "repealed", "ks-voided", "pending", "dangling", "absent", "ambiguous", "act-repealed"] as const) {
      expect(say(v)).not.toMatch(/[a-z]|undefined|никога/i);
      expect(t(`verdict.${v}`)).not.toMatch(/[a-z]/i);
    }
  });

  it("leads to the provision on the day, also when the answer leads to the problem", () => {
    const finding = { id: "x--r1", tier: "probable" as const, kind: "repealed" as const };
    expect(dayHref(base)).toBe("/akt/zzd/chl-45?den=2024-05-12");
    expect(dayHref({ ...base, verdict: "repealed", finding, href: "/nahodka/x--r1" })).toBe("/akt/zzd/chl-45?den=2024-05-12");
    expect(dayHref({ ...base, verdict: "repealed", finding, href: "/nahodka/x--r1", date: base.asOf })).toBe("/akt/zzd/chl-45");
    expect(dayHref({ ...base, verdict: "dangling", finding, href: "/nahodka/x--r1" })).toBe("/akt/zzd?den=2024-05-12");
  });

  it("offers labels that the checker reads back: a chip never ends in „не разпознахме“", () => {
    for (const a of ds.acts) {
      for (const u of a.units.filter((x) => ["art", "sec"].includes(x.path[0]?.t ?? "")).slice(0, 60)) {
        const r = checkCitation(ds, `${u.label} от ${a.summary.short}`, undefined, ds.index.asOf);
        expect(["verdict", "ambiguous"], u.label).toContain(r.type);
        const labels = r.type === "verdict" ? [r.label] : r.type === "ambiguous" ? r.candidates.map((c) => c.label) : [];
        for (const l of labels) expect(checkCitation(ds, l, undefined, ds.index.asOf).type, l).toBe("verdict");
      }
    }
  });
});

describe("the text of the answer", () => {
  it("is only of a provision in force: a repeal has a day, not a text", () => {
    expect((["ok", "ambiguous", "repealed", "ks-voided", "pending", "dangling", "absent", "act-repealed"] as const).filter(isText)).toEqual(["ok", "ambiguous"]);
  });

  it("is the whole provision, its parts too, with the law's own markers", () => {
    const act = ds.acts.find((a) => a.units.some((u) => u.slug === "chl-5/al-2"))!;
    const r = checkCitation(ds, `чл. 5 от ${act.summary.short}`, "2024-01-01", ds.index.asOf);
    if (r.type !== "verdict") throw new Error(r.type);
    expect(r.parts?.map((p) => p.marker).slice(0, 2)).toEqual(["(1)", "(2)"]);
    expect(provisionText(r).split("\n").length).toBeGreaterThanOrEqual(2);
    expect(provisionText({ text: "Наказва се водач, който:", parts: [{ marker: "1.", text: "спре;" }] })).toBe("Наказва се водач, който:\n1. спре;");
    expect([partMarker({ t: "para", n: 2, s: 1 }), partMarker({ t: "item", n: 3 }), partMarker({ t: "letter", n: 2 })]).toEqual(["(2а)", "3.", "б)"]);
  });
});

describe("an act named with the article", () => {
  const acts = ["Наказателен кодекс", "Наказателно-процесуален кодекс", "Граждански процесуален кодекс", "Семеен кодекс", "Търговски закон", "Кодекс на труда", "Изборен кодекс", "Закон за задълженията и договорите"].map((title, i) => ({ slug: `a${i}`, short: `А${i}`, title }));
  it("is the same act", () => {
    for (const [said, slug] of [["Наказателния кодекс", "a0"], ["наказателният кодекс", "a0"], ["Наказателен кодекс", "a0"], ["Наказателно-процесуалния кодекс", "a1"], ["Гражданския процесуален кодекс", "a2"], ["Семейния кодекс", "a3"], ["Търговския закон", "a4"], ["Кодекса на труда", "a5"], ["Изборния кодекс", "a6"], ["Закона за задълженията и договорите", "a7"], ["Измисления закон", undefined]]) expect(resolveActName(said!, acts), said).toBe(slug);
  });
});

describe("a document in the citation field", () => {
  const decree = "НАКАЗАТЕЛНО ПОСТАНОВЛЕНИЕ № 21-0906\nот 12.03.2021 г.\nИван Петров, ЕГН 8001010000, е нарушил чл. 6, т. 1 от ЗДвП.";

  it("is told from a citation", () => {
    for (const s of [decree, decree.replace(/\n/g, " "), "Иван Петров, ЕГН 8001010000", "тел. 0888123456 чл. 5", "НП № 21-0906 на Иван Петров", "а".repeat(MAX_CITATION_CHARS), "Иван Петров\nул. Шипка 1\nСофия", "чл. 6, чл. 7 и чл. 8 от ЗДвП"]) expect(looksLikeDocument(s), s).toBe(true);
    for (const s of ["", "чл. 45", "чл. 45, ал. 2 от ЗЗД", "чл. 45,\nал. 2 от ЗЗД", "§ 5, ал. 1 от ПЗР на ЗППЦК", "чл. 189з ЗДвП", "глоба за скорост", "чл. 12, ал. 1, т. 3 от Закона за защита от вредното въздействие на химичните вещества и смеси", "чл. 5 от Наредба № Н-18 от 13.12.2006 г."]) expect(looksLikeDocument(s), s).toBe(false);
  });

  it("goes into a request only as citations and dates, in the body", () => {
    const reading = readDecree(`${decree} Подпис: по чл. на лицето Иван Петров.`, [])!;
    const { url, init } = decreeQuestion(reading, "2021-03-01");
    expect(url).toBe("/api/v1/check-decree");
    expect(init?.method).toBe("POST");
    expect(init?.body).toContain("2021-03-01");
    expect(init?.body).not.toMatch(/Петров|8001010000|ПОСТАНОВЛЕНИЕ|лицето/i);
  });
});
