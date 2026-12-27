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
import { cutText, hasTable, inWords, joinTexts, rowWith, sliceRuns, plainBars, fullRows, tableMarkdown, tableWidth, textBlocks, versionText, withTabs } from "@/lib/legal/text-table";
import { clipped } from "@/lib/problem-page";
import { excerptAround } from "@/lib/problem";
import { plainTextOn } from "@/lib/provision-text";
import { readerHtml, type ReaderLabels } from "@/lib/reader-html";
import { snippetOf, stem } from "@/lib/search";
import bg from "@/messages/bg.json";
import real from "./fixtures/law-tables.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

const LEAD = "При избиране скоростта на движение е забранено да превишава следните стойности на скоростта в км/ч:";
const HEAD = "Превозно средство | Населено място | Извън населено място | Скоростен път | Автомагистрала";
const ROWS = ["Категория А | 50 | 80 | 90 | 100", "Категория В | 50 | 90 | 120 | 140", "Мотокари | 40 | 40 | – | –", "Самоходни машини | 40 | 40 | – | –"];
const TEXT = [LEAD, HEAD, ...ROWS].join("\n");
const SMALL = "Превозно средство | Населено място\nКатегория А | 50\nМотокари | –";

const cells = (text: string) => textBlocks(text).map((b) => (b.kind === "prose" ? text.slice(b.start, b.end) : b.rows.map((r) => r.map((c) => text.slice(c.start, c.end)))));
const draw = (node: ReactNode) => renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "bg", messages: bg } as never, node)).replace(/ (?:col|row)Span=/g, (a) => a.toLowerCase());
const quote = (text: string, label?: string) => draw(createElement(LawQuote, { label } as never, text));
const plain = (html: string) => html.replace(/<span class="sr-only">[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "¦").replace(/¦+/g, "¦");

describe("reading the tables of a text", () => {
  it("words, then a row a line with the column names first", () => {
    expect(cells(TEXT)).toEqual([LEAD, [HEAD, ...ROWS].map((r) => r.split(" | "))]);
    expect(cells(SMALL)).toEqual([[["Превозно средство", "Населено място"], ["Категория А", "50"], ["Мотокари", "–"]]]);
    expect(cells(`${SMALL}\nСлед таблицата.`).at(-1)).toBe("След таблицата.");
  });
  it("leaves alone a lone line with a bar, bars without spaces and lines that do not match", () => {
    for (const s of ["Знакът „a | b“ стои сам.", "Първи ред.\nЕдно | две.\nТрети ред.", "a|b\nc|d", "а | б\n\nв | г", "", "Обикновен текст."]) {
      expect(hasTable(s), s).toBe(false);
      expect(cells(s).join("\n"), s).toBe(s);
    }
  });
  it("an empty line parts two tables; an empty cell is a cell", () => {
    expect(cells("а | б\n1 | 2\n\nа | б | в\n1 | 2 | 3")).toEqual([[["а", "б"], ["1", "2"]], [["а", "б", "в"], ["1", "2", "3"]]]);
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

// the texts of export-2026-12-19-52115927978 whose tables are not all alike
const text = (id: string) => Object.entries(real).find(([k]) => k.startsWith(`${id}@`))![1];
const tables = (s: string) => textBlocks(s).filter((b) => b.kind === "table");
const shape = (s: string) => tables(s).map((t) => [t.rows.length, t.rows[0]!.length, t.head]);

describe("the tables the laws have", () => {
  it("rows, columns, and whether the first row names them", () => {
    expect(Object.fromEntries(Object.entries(real).map(([k, t]) => [k.split("@")[0], shape(t)]))).toEqual({
      "ppzlod/pril-2/t-1": [[2, 2, 0]],
      "ppzlod/pril-2/t-10": [],
      "ppzlod/pril-2/t-11": [],
      "ppzlod/pril-3": [[11, 4, 1], [11, 4, 1]],
      "ppzzki/pril-20": [[2, 8, 0]],
      "ppzrasrb/pril/red-1/t-21": [[7, 7, 1]],
      "zdpnzrb/pril-2": [[4, 5, 1], [4, 2, 1], [4, 8, 1], [4, 7, 1]],
      "zmdt/pril-2/chl-19/al-4": [[10, 4, 1]],
      "zp/pril-1/t-1": [[6, 3, 1]],
      "zkpo/chl-260ya17/al-1": [[10, 2, 0]],
      "ppzdvp/chl-73/al-1": [[7, 4, 1]],
      "zpgrrl/chl-3/al-1": [],
      "zapsmp/chl-39/al-2": [],
      "zdvp/chl-21/al-1": [[11, 5, 1]],
    });
  });
  it("no word is lost, moved or made up", () => {
    const words = (s: string) => s.replaceAll("|", " ").split(/\s+/).filter(Boolean);
    for (const t of Object.values(real)) {
      expect(words(cells(t).flat(2).join(" "))).toEqual(words(t));
      expect(words(withTabs(t).replaceAll("\t", " "))).toEqual(words(t));
    }
  });
  it("a shorter row has its empty cells at the end", () => {
    const [first] = tables(text("ppzlod/pril-3"));
    const t = text("ppzlod/pril-3");
    expect(first!.rows[7]!.map((c) => t.slice(c.start, c.end))).toEqual(["Anschweissen von/Такса за ранен(а):", "", "", ""]);
  });
  it("a table of two columns with no whole row, and bars at the edges", () => {
    expect(cells("А |\n| 50")).toEqual([[["А", ""], ["", "50"]]]);
    expect(hasTable("А |\n| 50")).toBe(true);
    expect(hasTable("в сила от | януари")).toBe(false);
  });
  it("without names there is no head, in no form of it", () => {
    const t = text("zkpo/chl-260ya17/al-1");
    const html = quote(t);
    expect(html).not.toContain("<thead>");
    expect(html).toContain('<tr><th scope="row">2023</th><td>10,0 на сто</td></tr>');
    expect(tableMarkdown(t)).toContain("\n\n|  |  |\n| --- | --- |\n| 2023 | 10,0 на сто |");
    expect(inWords(t).text).toContain("години: 2023: 10,0 на сто; 2024: 9,8 на сто;");
    expect(rowWith(t, [[t.indexOf("2027"), t.indexOf("2027") + 4]])!.text).toBe("… | …\n2027 | 9,2 на сто\n… | …");
    const d = textDiff(t, t.replace("9,2", "9,0")).find((b) => "rows" in b) as { rows: { op: string }[][][]; head: number };
    expect(d.head).toBe(0);
    expect(d.rows.map((r) => r.flat().some((x) => x.op !== "same"))).toEqual([false, false, false, false, true, false, false, false, false, false]);
  });
  it("cut anywhere, a table keeps or lacks its names as before", () => {
    for (const [k, t] of Object.entries(real)) {
      const heads = tables(t).map((x) => x.head);
      if (new Set(heads).size !== 1) continue;
      for (let n = 0; n < t.length; n += 23) for (const cut of [cutText(t, 0, n + 1).text, cutText(t, n, n + 60).text]) expect(tables(cut).every((x) => x.head === heads[0]), `${k} ${n}\n${cut}`).toBe(true);
    }
  });
  it("parts with a lone bar each do not become a table together, and two tables stay two", () => {
    const lone = joinTexts([{ lead: "10.", text: text("ppzlod/pril-2/t-10") }, { lead: "11.", text: text("ppzlod/pril-2/t-11") }]);
    expect(hasTable(lone)).toBe(false);
    expect(lone.split("\n\n")).toHaveLength(2);
    expect(shape(joinTexts([{ text: SMALL }, { text: SMALL }]))).toHaveLength(2);
    expect(joinTexts([{ lead: "(1)", text: "Едно:" }, { lead: "1.", text: "две" }])).toBe("(1) Едно:\n1. две");
    const two = `${SMALL}\n\n${SMALL}`;
    expect(cutText(two, 0, two.length).text).toBe(two);
    expect(withTabs(two)).toBe(two.replaceAll(" | ", "\t"));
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
    expect(small).not.toContain("--k-lawt-w"); // no width of its own: the line over it shows only if measured
    expect(quote(TEXT)).toMatch(/data-cols="5" style="--k-lawt-w:\d+em"/);
    expect(quote("Знакът a | b.")).toBe('<div class="k-law whitespace-pre-line">Знакът a | b.</div>');
  });
  it("a struck one: every cell by itself, none of it lost", () => {
    const html = draw(createElement(Strike, { text: TEXT }));
    expect(html.match(/<td><s class="k-strike">/g)).toHaveLength(16);
    expect(html).not.toContain("k-strike--long");
    // many words around small tables: all of it grey, not some struck and some grey
    const long = draw(createElement(Strike, { text: `${"Срокове за ловуване. ".repeat(12)}\n${SMALL}\nКрай.` }));
    expect(long.match(/<s /g)).toHaveLength(long.match(/k-strike--long/g)!.length);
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
    // what React draws and this string are the same tables
    const all = (h: string) => h.match(/<div class="k-lawt".*?<\/table><\/div><\/div>/g) ?? [];
    for (const [k, t] of Object.entries({ TEXT, ...real })) {
      const own = readerHtml({ ...act, units: [unit("chl-21/al-1", t)], references: [], findings: [] } as Act, { day: "2026-01-01", prefix: "", slug: "a", labels }, "2026-01-01");
      expect(all(own.replaceAll("'", '"').replaceAll("&#39;", "&#x27;")), k).toEqual(all(quote(t, "чл. 21, ал. 1")));
      expect(all(quote(t)), k).toHaveLength(tables(t).length);
    }
    // a version with `tables`: two rows of names, a full row
    const v = { text: "Ниво | Допуск | | Вид\n| от | до |\nРаздел I | | |\nА | 1 | 2 | х", tables: [{ line: 0, rows: 4, columns: 4, header: 2 }] };
    const u = unit("chl-21/al-1", v.text);
    const own = readerHtml({ ...act, units: [{ ...u, versions: u.versions.map((x) => ({ ...x, ...v })) }], references: [], findings: [] } as Act, { day: "2026-01-01", prefix: "", slug: "a", labels }, "2026-01-01");
    const got = all(own.replaceAll("'", '"').replaceAll("&#39;", "&#x27;"));
    expect(got).toEqual(all(quote(versionText(v)!, "чл. 21, ал. 1")));
    expect(got[0]).toContain('colspan="4"');
    expect(own).not.toMatch(/[\uE000\uE001]/);
  });
});

describe("the tables a version lists", () => {
  const T = [LEAD, "Ниво | Допуск | | Вид", "| от | до |", "Раздел I | | |", "А | 1 | 2 | х", "Б | 3 | | у", "След таблицата."].join("\n");
  const listed = (header: number, t = T, line = 1, rows = 5) => versionText({ text: t, tables: [{ line, rows, columns: 4, header }] })!;

  it("the list decides what names the columns, not the guess", () => {
    for (const n of [0, 1, 2]) expect(tables(listed(n)).map((t) => [t.rows.length, t.rows[0]!.length, t.head])).toEqual([[5, 4, n]]);
    expect(cells(listed(2))).toEqual(cells(T));
    const values = "2023 | 10,0 на сто\n2024 | 9,8 на сто";
    expect(tables(versionText({ text: values, tables: [{ line: 0, rows: 2, columns: 2, header: 1 }] })!)[0]!.head).toBe(1);
    expect(tables(versionText({ text: SMALL, tables: [{ line: 0, rows: 3, columns: 2, header: 0 }] })!)[0]!.head).toBe(0);
  });
  it("without a list, or with one that does not fit, the text is as it was", () => {
    expect(versionText(undefined)).toBeUndefined();
    expect(versionText({ text: T })).toBe(T);
    expect(listed(1, T, 0)).toBe(T);
    expect(listed(1, T, 5)).toBe(T);
    expect(plainBars(listed(2))).toBe(T);
    expect(listed(2)).toHaveLength(T.length);
  });
  it("two rows of names, a merged name over its parts, a full row as one cell", () => {
    const html = quote(listed(2));
    expect(html).toContain('<thead><tr><th scope="col" rowspan="2">Ниво</th><th scope="colgroup" colspan="2">Допуск</th><th scope="col" rowspan="2">Вид</th></tr><tr><th scope="col">от</th><th scope="col">до</th></tr></thead>');
    expect(html).toContain('<tbody><tr><th scope="row" colspan="4">Раздел I</th></tr><tr><th scope="row">А</th>');
    expect(html).toContain('<tr><th scope="row">Б</th><td>3</td><td></td><td>у</td></tr>');
    expect(html).toContain("След таблицата.");
    // not known to be merged when the version does not say so
    expect(quote("а | б | в\nРаздел | |\nг | д | е")).not.toContain("colspan");
  });
  it("a blank form is not a stack of headings, and a number alone names no rows", () => {
    const full = (text: string) => { const t = versionText({ text, tables: [{ line: 0, rows: text.split("\n").length, columns: 3, header: 1 }] })!; return fullRows(tables(t)[0] as never, t); };
    expect(full("Вид услуга | Дни | Цена\n1. Трансфер | |\nОбщо: | |")).toEqual([]);
    expect(full("Вид услуга | Дни | Цена\nI. | |\nРаздел I | |\n1. | 2 | 3")).toEqual([2]);
  });
  it("a wide table asks for the room its words need, a narrow one for none", () => {
    const row = (...c: string[]) => c;
    expect(tableWidth([row("а", "б", "в"), row("1", "2", "3")], 1)).toBeUndefined();
    const small = tableWidth([row("а", "б", "в", "г"), row("1", "2", "3", "4")], 1)!;
    const big = tableWidth([row("а", "б", "в", "Подпис на лицето, че разбира значението на мерките и процедурите по сигурността на информацията"), row("1", "2", "3", "4")], 1)!;
    expect(big).toBeGreaterThan(small + 5);
    expect(big).toBeLessThan(small + 15);
    // a row over the whole width does not widen its first column
    expect(tableWidth([row("а", "б", "в", "г"), row("Раздел с много дълго наименование на превозните средства", "", "", "")], 1, [1])).toBe(small);
  });
  it("a cut and a search row keep both rows of names", () => {
    const t = listed(2);
    const at = t.indexOf("Б ");
    const c = cutText(t, at, at + 1).text;
    expect(tables(c)[0]!.head).toBe(2);
    expect(plainBars(c)).toContain("Ниво | Допуск | | Вид\n| от | до |\n");
    expect(plainBars(rowWith(t, [[at, at + 1]])!.text)).toBe("Ниво | Допуск | | Вид\n| от | до |\nБ | 3 | | у");
    for (let n = 0; n < t.length; n += 3) expect(tables(cutText(t, n, n + 20).text).every((x) => x.head === 2), String(n)).toBe(true);
  });
  it("in one line and in Markdown a column has its whole name; no mark is left", () => {
    const t = listed(2);
    expect(inWords(t).text).toContain("А: Допуск от 1, Допуск до 2, Вид х");
    expect(tableMarkdown(t)).toContain("| Ниво | Допуск от | Допуск до | Вид |\n| --- | --- | --- | --- |\n| Раздел I |  |  |  |");
    for (const s of [inWords(t).text, tableMarkdown(t), withTabs(t), quote(t)]) expect(s).not.toMatch(/[\uE000\uE001]/);
  });
  it("compared: the rows of names stay on top, a full row stays one cell", () => {
    const d = textDiff(listed(2), listed(2).replace("| 3 |", "| 4 |").replace("\uE001 3 \uE001", "\uE001 4 \uE001"));
    const b = d.find((x) => "rows" in x) as { rows: { op: string }[][][]; head: number; full?: number[] };
    expect([b.head, b.full]).toEqual([2, [2]]);
    expect(b.rows.map((r) => r.flat().some((x) => x.op !== "same"))).toEqual([false, false, false, false, true]);
    // a version from before the lists against one with them: the same words are no change
    expect(textDiff(T, listed(2)).flatMap((x) => ("runs" in x ? x.runs : x.rows.flat(2))).every((r) => r.op === "same")).toBe(true);
    expect(draw(createElement(WordDiff, { blocks: d } as never))).toContain('colspan="4"');
  });
});
