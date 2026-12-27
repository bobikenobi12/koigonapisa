// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** Tables inside a provision's text (docs/DATA-CONTRACT.md): read, cut, compared and drawn. The rows are the pipeline's own examples (tests/test_tables_and_headings.py). */

import type { Act, Finding, Reference, Unit } from "@murtvi/schema";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TextOnDay, type MarkedRef } from "@/components/provision/text";
import { Found } from "@/components/search/marked";
import { LawQuote } from "@/components/ui/law";
import { RingedText, Strike } from "@/components/ui/marks";
import { WordDiff } from "@/components/ui/word-diff";
import { parsePathSlug } from "@/lib/legal/path";
import { textDiff } from "@/lib/legal/text-diff";
import { cutText, hasTable, inWords, rowWith, sliceRuns, tableMarkdown, textBlocks, withTabs } from "@/lib/legal/text-table";
import { clipped } from "@/lib/problem-page";
import { excerptAround } from "@/lib/problem";
import { plainTextOn } from "@/lib/provision-text";
import { readerHtml, type ReaderLabels } from "@/lib/reader-html";
import { snippetOf, stem } from "@/lib/search";
import bg from "@/messages/bg.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

const LEAD = "При избиране скоростта на движение е забранено да превишава следните стойности на скоростта в км/ч:";
const HEAD = "Превозно средство | Населено място | Извън населено място | Скоростен път | Автомагистрала";
const ROWS = ["Категория А | 50 | 80 | 90 | 100", "Категория В | 50 | 90 | 120 | 140", "Мотокари | 40 | 40 | – | –", "Самоходни машини | 40 | 40 | – | –"];
const TEXT = [LEAD, HEAD, ...ROWS].join("\n");
const SMALL = "Превозно средство | Населено място\nКатегория А | 50\nМотокари | –";

const cells = (text: string) => textBlocks(text).map((b) => (b.kind === "prose" ? text.slice(b.start, b.end) : b.rows.map((r) => r.map((c) => text.slice(c.start, c.end)))));
const draw = (node: ReactNode) => renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "bg", messages: bg } as never, node));
const quote = (text: string, label?: string) => draw(createElement(LawQuote, { label } as never, text));
const plain = (html: string) => html.replace(/<span class="sr-only">[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "¦").replace(/¦+/g, "¦");

describe("reading the tables of a text", () => {
  it("words, then a row a line with the column names first", () => {
    expect(cells(TEXT)).toEqual([LEAD, [HEAD, ...ROWS].map((r) => r.split(" | "))]);
    expect(cells(SMALL)).toEqual([[["Превозно средство", "Населено място"], ["Категория А", "50"], ["Мотокари", "–"]]]);
    expect(cells(`${SMALL}\nСлед таблицата.`).at(-1)).toBe("След таблицата.");
  });
  it("leaves alone a lone line with a bar, bars without spaces and lines that do not match", () => {
    for (const s of ["Знакът „a | b“ стои сам.", "Първи ред.\nЕдно | две.\nТрети ред.", "a|b\nc|d", "а | б\nа | б | в", "", "Обикновен текст."]) {
      expect(hasTable(s), s).toBe(false);
      expect(cells(s).join("\n"), s).toBe(s);
    }
  });
  it("two tables of different width are two; an empty cell is a cell", () => {
    expect(cells("а | б\n1 | 2\nа | б | в\n1 | 2 | 3")).toEqual([[["а", "б"], ["1", "2"]], [["а", "б", "в"], ["1", "2", "3"]]]);
    for (const [head, row] of [[" | Град | Път", "А |  | 90"], ["| Град | Път", "А | | 90"]]) expect(cells(`${head}\n${row}`)).toEqual([[["", "Град", "Път"], ["А", "", "90"]]]);
  });
  it("a numbered part that begins with a table keeps its number apart", () => {
    const u = (slug: string, text?: string) => ({ slug, path: parsePathSlug(slug), label: slug, versions: [{ span: { from: "2020-01-01" }, status: "live", ...(text ? { text } : {}) }] }) as unknown as Unit;
    expect(plainTextOn([u("chl-1"), u("chl-1/al-1", SMALL)], "2021-01-01")).toBe(`(1)\n${SMALL}`);
    expect(plainTextOn([u("chl-1"), u("chl-1/al-1", TEXT)], "2021-01-01")).toBe(`(1) ${TEXT}`);
  });
  it("runs are cut at the cells", () => {
    expect(sliceRuns([{ text: "абв", mark: 1 }, { text: "где" }], 1, 5)).toEqual([{ text: "бв", mark: 1 }, { text: "гд" }]);
  });
});

describe("cutting a text with a table", () => {
  it("never inside a row, with the column names and a row for what is left out", () => {
    for (let n = 1; n < TEXT.length; n += 7) {
      const { text } = cutText(TEXT, 0, n);
      if (n > LEAD.length + 1) {
        const [, table] = cells(text);
        expect(Array.isArray(table), String(n)).toBe(true);
        expect((table as string[][]).every((r) => r.length === 5 && (r.every((c) => c === "…") || TEXT.includes(r.join(" | "))))).toBe(true);
      } else expect(hasTable(text)).toBe(false);
    }
    expect(cutText(TEXT, 0, TEXT.length).text).toBe(TEXT);
    expect(clipped(TEXT, 200)).toBe([LEAD, HEAD, ROWS[0], "… | … | … | … | …"].join("\n"));
    expect(clipped(TEXT, 1000)).toBeNull();
  });
  it("around words in a cell: the row and the names, the words found again", () => {
    const text = TEXT.replace("Мотокари", "Мотокари по чл. 5");
    const e = excerptAround(text, "чл. 5", 10);
    expect(e.match).toBe("чл. 5");
    expect(cells(e.before + e.match + e.after)).toEqual(["…", [HEAD.split(" | "), Array(5).fill("…"), ["Мотокари по чл. 5", "40", "40", "–", "–"], Array(5).fill("…")]]);
  });
  it("around words before the table", () => {
    const e = excerptAround(TEXT, "скоростта", 12);
    expect(e.match).toBe("скоростта");
    expect(e.before + e.match + e.after).not.toContain("|");
  });
  it("an ordinary text is cut as before", () => {
    expect(excerptAround("Едно две чл. 5 три\nчетири", "чл. 5")).toEqual({ before: "Едно две ", match: "чл. 5", after: " три четири" });
  });
});

describe("in a line, in Markdown, on the clipboard", () => {
  it("each row is told by the names of its columns, the found words kept", () => {
    const at = SMALL.indexOf("50");
    const said = inWords(`Скорост:\n${SMALL}`, [[at + 9, at + 11]]);
    expect(said.text).toBe("Скорост: Категория А: Населено място 50; Мотокари: Населено място –");
    expect(said.marks.map(([a, b]) => said.text.slice(a, b))).toEqual(["50"]);
    expect(inWords("Едно.\nДве.").text).toBe("Едно. Две.");
  });
  it("a GFM table, and tabs", () => {
    expect(tableMarkdown(`Скорост:\n${SMALL}`)).toBe("Скорост:\n\n| Превозно средство | Населено място |\n| --- | --- |\n| Категория А | 50 |\n| Мотокари | – |");
    expect(tableMarkdown("Текст с a | b.")).toBe("Текст с a | b.");
    expect(withTabs(`Скорост:\n${SMALL}`)).toBe("Скорост:\nПревозно средство\tНаселено място\nКатегория А\t50\nМотокари\t–");
  });
});

describe("search", () => {
  const want = (...w: string[]) => new Set(w.map(stem));
  it("a hit in the table shows its row under the column names", () => {
    const { snippet, marks } = snippetOf(TEXT, want("мотокари"));
    expect(snippet).toBe(`${HEAD}\n${ROWS[2]}`);
    expect(marks.map(([a, b]) => snippet.slice(a, b))).toEqual(["Мотокари"]);
    const html = draw(createElement(Found, { text: snippet, marks, label: "чл. 21, ал. 1" }));
    expect(html).toContain('<th scope="row"><mark class="font-semibold">Мотокари</mark></th>');
    expect(html).not.toContain(" | ");
  });
  it("a hit in the words beside it shows the words; in a column's name, the first row", () => {
    const words = snippetOf(TEXT, want("избиране"));
    expect(words.snippet).not.toContain("|");
    expect(words.marks.map(([a, b]) => words.snippet.slice(a, b))).toEqual(["избиране"]);
    expect(snippetOf(TEXT, want("автомагистрала")).snippet).toBe(`${HEAD}\n${ROWS[0]}`);
    expect(rowWith("Без таблица.", [[0, 3]])).toBeUndefined();
  });
});

describe("two wordings", () => {
  const table = (before: string, after: string) => {
    const b = textDiff(before, after).find((x) => "rows" in x);
    return (b as { rows: { op: string; text: string }[][][] }).rows.map((r) => r.map((c) => c.map((x) => (x.op === "same" ? x.text : `${x.op === "del" ? "-" : "+"}${x.text.trim()}`)).join("")));
  };
  it("a changed value is marked in its cell, the rest is the same", () => {
    const d = table(TEXT, TEXT.replace("120 | 140", "120 | 130"));
    expect(d[2]).toEqual(["Категория В", "50", "90", "120", "-140+130"]);
    expect(d.filter((_, i) => i !== 2).flat().join("")).not.toMatch(/[-+]/);
  });
  it("a new row, a dropped row, a new column", () => {
    expect(table(SMALL, SMALL.replace("Мотокари", "Трамваи | 50\nМотокари"))).toEqual([["Превозно средство", "Населено място"], ["Категория А", "50"], ["+Трамваи", "+50"], ["Мотокари", "–"]]);
    expect(table(SMALL, "Превозно средство | Населено място\nМотокари | –")[1]).toEqual(["-Категория А", "-50"]);
    expect(table(SMALL, "Превозно средство | Населено място | Път\nКатегория А | 50 | 90\nМотокари | – | 40")).toEqual([["Превозно средство", "Населено място", "+Път"], ["Категория А", "50", "+90"], ["Мотокари", "–", "+40"]]);
  });
  it("both texts can be read out of the difference", () => {
    const pairs: [string, string][] = [[TEXT, SMALL], [SMALL, TEXT], [TEXT, `${TEXT}\nКрай.`], [LEAD, TEXT], [TEXT, ""], [TEXT, TEXT.replace(ROWS[1]!, "Категория Д | 1 | 2 | 3 | 4")]];
    for (const [a, b] of pairs) {
      const said = (skip: string) => textDiff(a, b).flatMap((x) => ("runs" in x ? [x.runs] : x.rows.flat())).map((r) => r.filter((y) => y.op !== skip).map((y) => y.text).join("")).join(" ").split(/\s+/).filter(Boolean).sort();
      const words = (s: string) => cells(s).flat(2).join(" ").split(/\s+/).filter(Boolean).sort();
      expect(said("ins"), a).toEqual(words(a));
      expect(said("del"), b).toEqual(words(b));
    }
  });
  it("drawn: the marks stand inside the cell", () => {
    const html = draw(createElement(WordDiff, { before: SMALL, after: SMALL.replace("50", "40"), label: "чл. 21" }));
    expect(html).toMatch(/<td><span><del>.*50<\/del> <\/span><span><ins>.*40<\/ins><\/span><\/td>/);
    expect(html).toContain("Таблица в чл. 21");
    expect(draw(createElement(WordDiff, { before: "едно", after: "две" }))).toMatch(/^<p class="k-diff/);
  });
});

const citing = TEXT.replace("Мотокари", "Мотокари по чл. 5");
const unit = (slug: string, text: string): Unit => ({ slug, path: parsePathSlug(slug), label: "чл. 21, ал. 1", versions: [{ span: { from: "2020-01-01" }, status: "live", text, cause: { type: "enacted" } }] }) as unknown as Unit;
const ref = (id: string): Reference => ({ id, quote: "чл. 5", src: { act: "a", slug: "chl-21/al-1", label: "", path: [] }, tgt: { act: "a", slug: "chl-5", label: "чл. 5", path: [] }, live: { from: "2020-01-01" }, start: citing.indexOf("чл. 5"), end: citing.indexOf("чл. 5") + 5 }) as unknown as Reference;
const finding = { id: "F-1", reference: "r2", kind: "repealed", tier: "probable", src: { slug: "chl-21/al-1", label: "чл. 21, ал. 1" }, tgt: { act: "a", slug: "chl-5", label: "чл. 5" } } as unknown as Finding;

describe("drawn", () => {
  it("a quoted text: a table named by its provision, scrolled by itself when wide", () => {
    const html = quote(TEXT, "чл. 21, ал. 1 от ЗДвП");
    expect(html).toContain('<caption class="sr-only">Таблица в чл. 21, ал. 1 от ЗДвП</caption>');
    expect(html.match(/<th scope="col">/g)).toHaveLength(5);
    expect(html.match(/<th scope="row">/g)).toHaveLength(4);
    expect(html).toContain('data-cols="5"');
    expect(html).toContain('role="group" aria-label="Таблица в чл. 21, ал. 1 от ЗДвП" tabindex="0"');
    expect(html).toContain(bg.ui.law.tableHint);
    const small = quote(SMALL);
    expect(small).not.toContain("tabindex");
    expect(small).not.toContain(bg.ui.law.tableHint);
    expect(quote("Знакът a | b.")).toBe('<div class="k-law whitespace-pre-line">Знакът a | b.</div>');
  });
  it("a struck one: every cell by itself, none of it lost", () => {
    const html = draw(createElement(Strike, { text: TEXT }));
    expect(html.match(/<td><s class="k-strike">/g)).toHaveLength(16);
    expect(html).not.toContain("k-strike--long");
  });
  it("the ring stands in its cell", () => {
    expect(draw(createElement(RingedText, excerptAround(citing, "чл. 5")))).toMatch(/<th scope="row">Мотокари по <mark class="k-ring[^>]*>чл\. 5/);
    expect(plain(draw(createElement(RingedText, { before: "а ", match: "чл. 5", after: " б" })))).toBe("а ¦чл. 5¦ б");
  });
  it("the provision page: the reference in a cell is a link with its worst state, and no table is in a paragraph", () => {
    const refs: MarkedRef[] = [
      { ref: ref("r1"), mark: "live" as MarkedRef["mark"], href: "/akt/a/chl-5" },
      { ref: ref("r2"), mark: "defect", finding, href: "/akt/a/chl-5" },
    ];
    const html = draw(createElement(TextOnDay, { act: { summary: { slug: "a" } } as Act, units: [unit("chl-21/al-1", citing)], day: "2026-01-01", refs }));
    expect(html).toMatch(/<th scope="row">Мотокари по <a [^>]*data-tone="dead"[^>]*>чл\. 5/);
    expect(html).not.toMatch(/<p>(?:(?!<\/p>).)*<table/);
  });
  it("the act's text: the same table as a string", () => {
    const labels: ReaderLabels = { repealed: "", voided: "", state: (s) => s, tier: (t) => t, kind: (k) => k, more: String, wrote: "", original: "", seed: "", zone: (z) => z, table: (l) => `Таблица в ${l}`, tableHint: bg.ui.law.tableHint };
    const act = { summary: { slug: "a", short: "А" }, units: [unit("chl-21/al-1", citing), unit("chl-22", "Знакът a | b.")], references: [ref("r1"), ref("r2")], findings: [finding], timeline: [] } as unknown as Act;
    const html = readerHtml(act, { day: "2026-01-01", prefix: "", slug: "a", labels }, "2026-01-01");
    expect(html).toContain("<caption class='sr-only'>Таблица в чл. 21, ал. 1</caption>");
    expect(html).toMatch(/<th scope='row'>Мотокари по <(?:a|span) [^>]*class='k-cite' data-tone='dead'|<th scope='row'>Мотокари по <(?:a|span) class='k-cite' data-tone='dead'/);
    expect(html.match(/<table/g)).toHaveLength(1);
    expect(html).toMatch(/<p class='at-t'>(?:(?!<\/p>).)*Знакът a \| b\.<\/p>/);
    expect(html).toContain("<div class='at-t'>");
    // what React draws and this string are one table
    const react = quote(TEXT, "чл. 21, ал. 1").match(/<div class="k-lawt".*<\/table><\/div><\/div>/)![0];
    const own = readerHtml({ ...act, units: [unit("chl-21/al-1", TEXT)], references: [], findings: [] } as Act, { day: "2026-01-01", prefix: "", slug: "a", labels }, "2026-01-01").match(/<div class='k-lawt'.*<\/table><\/div><\/div>/)![0];
    expect(own.replaceAll("'", '"')).toBe(react);
  });
});
