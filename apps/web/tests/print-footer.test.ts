// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** A commercial database's page footer inside the law's wording: ЗА (1988), from its seed. */

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Act } from "@murtvi/schema";
import { afterAll, describe, expect, it } from "vitest";
import { createStore } from "@/lib/data";
import { cutPrintFooters } from "@/lib/legal/print-footer";
import { DEMO } from "./helpers";

const FOOTER = "Източник: Правно-информационни системи „Сиела“ 18/11/2025 г.";
const cut = (text: string) => cutPrintFooters(text).text;

describe("cutPrintFooters", () => {
  it.each([
    ["at the end, чл. 42, т. 2", `страните са съгласни производството да се прекрати; ${FOOTER}`, "страните са съгласни производството да се прекрати;"],
    ["inside a sentence, чл. 53, ал. 5", `се наказва с глоба или с ${FOOTER} имуществена санкция в размер на 2500 лв.`, "се наказва с глоба или с имуществена санкция в размер на 2500 лв."],
    ["inside a word, чл. 6в, ал. 4", `се подава в 7- ${FOOTER} дневен срок от настъпването им.`, "се подава в 7-дневен срок от настъпването им."],
    ["a line of its own", `първи ред\n${FOOTER}\nвтори ред`, "първи ред\nвтори ред"],
    ["the only line", FOOTER, ""],
    ["straight quotes, no date", 'край. Източник: Правно-информационни системи "Сиела"', "край."],
    ["another name and date", "край. Източник: Правно-информационни системи „АПИС“ 07.12.2026 г.", "край."],
    ["Лакорда", "край. Източник: Правно-информационни системи Лакорда 1/2/2026", "край."],
    ["twice", `а ${FOOTER} б ${FOOTER} в`, "а б в"],
  ])("cuts it %s", (_, text, want) => {
    expect(cut(text)).toBe(want);
  });

  it.each([
    "Източник: Правно-информационни системи",
    "Източник на средствата са правно-информационни системи „Сиела“ и други.",
    "Източник: Националният статистически институт, 18/11/2025 г.",
    "(3) (*) Работникът или служителят  има право на 7- дневен срок.",
  ])("leaves %s", (text) => {
    expect(cut(text)).toBe(text);
  });

  it("keeps the lines of a text with listed tables", () => {
    expect(cutPrintFooters(`а\n${FOOTER}\nб | в`, true).text).toBe("а\n\nб | в");
  });

  it("tells where a place in the old text is now", () => {
    const old = `виж чл. 1 и ${FOOTER} чл. 2, ал. 3`;
    const { text, at } = cutPrintFooters(old);
    for (const q of ["чл. 1", "чл. 2, ал. 3"]) expect(text.slice(at(old.indexOf(q)), at(old.indexOf(q) + q.length))).toBe(q);
  });
});

describe("an act read with a footer in it", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "koigonapisa-footer-"));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it("has it in no text, no search answer, and its citations in their places", () => {
    const dir = path.join(scratch, "export");
    cpSync(DEMO, dir, { recursive: true });
    const file = path.join(dir, "acts", "zpp.json");
    const act = JSON.parse(readFileSync(file, "utf8")) as Act;
    const texts = new Map<string, string>();
    for (const u of act.units)
      for (const v of u.versions) {
        if (!v.text) continue;
        texts.set(`${u.slug} ${v.span.from}`, v.text);
        v.text = `${FOOTER} ${v.text}`;
      }
    const places = act.references.map((r) => [r.start, r.end]);
    for (const r of act.references) if (r.start !== undefined && r.end !== undefined) [r.start, r.end] = [r.start + FOOTER.length + 1, r.end + FOOTER.length + 1];
    writeFileSync(file, JSON.stringify(act));

    const s = createStore({ dir, cacheDir: path.join(scratch, "cache") });
    const read = s.act("zpp")!;
    for (const u of read.units) for (const v of u.versions) if (v.text) expect(v.text).toBe(texts.get(`${u.slug} ${v.span.from}`));
    expect(read.references.map((r) => [r.start, r.end])).toEqual(places);
    expect(JSON.stringify(read)).not.toContain("Правно-информационни");
    const docs = s.search();
    for (let i = 0; i < docs.size; i++) expect(JSON.stringify(docs.doc(i))).not.toContain("Правно-информационни");
  });
});
