// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Tables inside a provision's text (docs/DATA-CONTRACT.md „A version's text may hold a table“): each
 * row is a line of its own, its cells between bars. A bar has a space or the line's edge on both
 * sides; an empty cell is nothing between its bars („А | | 90“, „| 50 | 80“, „А | 50 |“).
 *
 * A version lists its tables (`tables`): which lines, and how many of them name the columns. A text
 * is joined, cut and sent to the browser many times before it is drawn, so `versionText` writes what
 * the list says into the text itself: the bars of a listed table become two private marks, one for
 * the rows that name the columns and one for the rest, a letter for a letter. Every function here
 * reads them; none reaches the reader, and `plainBars` takes them out of what leaves the site.
 *
 * An export made before 28.12.2026 has no lists, and there the tables are guessed: two or more lines
 * with a bar, one right after another, are one table; anything between them, an empty line too, ends
 * it. A lone line with a bar stays words: in an old scan it is mostly a „1“ read wrong. And:
 * - rows with fewer cells than the widest get empty ones at the end (ППЗЛОД, приложение № 3);
 * - the first row names the columns only when it can: not when it is shorter than another row
 *   (ППЗЗКИ, приложение № 20), and not when it holds values („2023 | 10,0 на сто“, ЗКПО). Such a
 *   table has no names, and none are made up for it.
 *
 * Offsets are into the text as given, so references and searched words fall inside their cells.
 * Pure. Tested in tests/text-table.test.ts.
 */

import type { Version } from "@murtvi/schema";

export const CELL_BAR = " | ";

/** The bars of a listed table (private use, in no font and no text): of the rows that name the columns, and of the rest. */
const HEAD_BAR = "\uE000";
const BODY_BAR = "\uE001";
const LISTED = /[\uE000\uE001]/g;

/** From so many columns on a table keeps a readable width and is moved sideways where it does not fit (components/ui/ui.css `.k-lawt`). */
export const WIDE = 4;

export interface Cell {
  start: number;
  end: number;
}
export interface Prose extends Cell {
  kind: "prose";
}
export interface LawTable extends Cell {
  kind: "table";
  /** All of one length. */
  rows: Cell[][];
  /** How many of the first rows name the columns; two when a name has its parts under it. */
  head: 0 | 1 | 2;
  /** Listed by the version, not guessed. */
  listed: boolean;
  /** The rows as they are written, without the cells added. */
  lines: Cell[];
}
export type TextBlock = Prose | LawTable;

/** A bar with a space, or the line's edge, on both sides. */
const BAR = /(?<=^| )[|\uE000\uE001](?= |$)/g;
const anyBar = (text: string): boolean => text.includes("|") || text.search(LISTED) >= 0;

/** A version's text with what its `tables` say written into it (see above). Without a list, or with one that does not fit the text, the text as it is. */
export function versionText(v: Pick<Version, "text" | "tables"> | undefined): string | undefined {
  if (!v?.text || !v.tables?.length) return v?.text;
  const lines = v.text.split("\n");
  for (const t of v.tables) {
    const mine = lines.slice(t.line, t.line + t.rows);
    if (mine.length < t.rows || mine.some((l) => l.search(BAR) < 0)) return v.text;
    mine.forEach((l, i) => (lines[t.line + i] = l.replace(BAR, i < t.header ? HEAD_BAR : BODY_BAR)));
  }
  return lines.join("\n");
}

/** The text as the export has it. */
export const plainBars = (text: string): string => text.replace(LISTED, "|");

/** The same words, whatever is known of their tables. */
export const sameText = (a: string | undefined, b: string | undefined): boolean => a === b || (a !== undefined && b !== undefined && plainBars(a) === plainBars(b));

function cellsOf(line: string, at: number): Cell[] {
  const cells: Cell[] = [];
  let from = 0;
  for (const to of [...[...line.matchAll(BAR)].map((m) => m.index!), line.length]) {
    const s = line.slice(from, to);
    const start = at + from + (s.length - s.trimStart().length);
    cells.push({ start: s.trim() ? start : at + from, end: s.trim() ? start + s.trim().length : at + from });
    from = to + 1;
  }
  return cells;
}

/** A cell that is a value, not a name: „50“, „– от 1 май“; „…“ is a row that cutText left out. */
const VALUE = /^(?:\d|[–-]|…$)/u;

type Kind = "head" | "body" | "guess" | undefined;
const kindOf = (line: string): Kind => (line.includes(HEAD_BAR) ? "head" : line.includes(BODY_BAR) ? "body" : line.search(BAR) >= 0 ? "guess" : undefined);

function namesColumns(text: string, rows: Cell[][]): boolean {
  const [first, ...rest] = rows;
  if (rest.some((r) => r.length > first!.length)) return false;
  const said = first!.slice(1).map((c) => text.slice(c.start, c.end)).filter(Boolean);
  return said.length > 0 && said.filter((c) => VALUE.test(c)).length * 2 < said.length;
}

/** The text in order: words and tables. The line breaks between them belong to neither. */
export function textBlocks(text: string): TextBlock[] {
  if (!text) return [];
  const whole: TextBlock[] = [{ kind: "prose", start: 0, end: text.length }];
  if (!anyBar(text)) return whole;
  const lines: { start: number; end: number; cells: Cell[]; kind: Kind }[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    lines.push({ start: at, end: at + line.length, cells: cellsOf(line, at), kind: kindOf(line) });
    at += line.length + 1;
  }
  const out: TextBlock[] = [];
  for (let i = 0; i < lines.length; ) {
    const l = lines[i]!;
    let j = i + 1;
    // listed: the rows of names, then the others; guessed: as long as there are bars
    if (l.kind === "head") while (lines[j]?.kind === "head") j++;
    const named = l.kind === "head" ? j - i : 0;
    if (l.kind) while (j < lines.length && lines[j]!.kind === (l.kind === "guess" ? "guess" : "body")) j++;
    const listed = l.kind === "head" || l.kind === "body";
    const last = out.at(-1);
    if (listed || j - i > 1) {
      const mine = lines.slice(i, j);
      const width = Math.max(...mine.map((x) => x.cells.length));
      out.push({
        kind: "table",
        start: l.start,
        end: mine.at(-1)!.end,
        rows: mine.map((x) => [...x.cells, ...Array.from({ length: width - x.cells.length }, () => ({ start: x.end, end: x.end }))]),
        head: listed ? (Math.min(2, named) as 0 | 1 | 2) : namesColumns(text, mine.map((x) => x.cells)) ? 1 : 0,
        listed,
        lines: mine.map(({ start, end }) => ({ start, end })),
      });
    } else if (l.start < l.end) {
      // empty lines at the edges of the words only keep them from a table
      if (last?.kind === "prose") last.end = l.end;
      else out.push({ kind: "prose", start: l.start, end: l.end });
    }
    i = j;
  }
  return out.some((b) => b.kind === "table") ? out : whole;
}

export const hasTable = (text: string): boolean => anyBar(text) && textBlocks(text).some((b) => b.kind === "table");

/** How the rows of names stand: a name with nothing beside it over parts that have names covers them, one with nothing under it reaches down. `filled`: which cells have words. */
export function headLayout(filled: readonly (readonly boolean[])[]): { col: number; cols: number; rows: number }[][] {
  const [top, under] = filled;
  if (!top) return [];
  if (!under) return [top.map((_, col) => ({ col, cols: 1, rows: 1 }))];
  const above: { col: number; cols: number; rows: number }[] = [];
  const below: { col: number; cols: number; rows: number }[] = [];
  for (let col = 0; col < top.length; ) {
    let end = col + 1;
    if (top[col]) while (end < top.length && !top[end] && under[end]) end++;
    const alone = end === col + 1 && !under[col];
    above.push({ col, cols: end - col, rows: alone ? 2 : 1 });
    if (!alone) for (let k = col; k < end; k++) below.push({ col: k, cols: 1, rows: 1 });
    col = end;
  }
  return [above, below];
}

/** What each column is called, in pieces: „Допуск“ and „до“. */
export function columnNames(b: LawTable): Cell[][] {
  const names: Cell[][] = b.rows[0]!.map(() => []);
  const filled = b.rows.slice(0, b.head).map((r) => r.map((c) => c.start < c.end));
  headLayout(filled).forEach((row, i) => {
    for (const { col, cols } of row) if (filled[i]![col]) for (let k = col; k < col + cols; k++) names[k]!.push(b.rows[i]![col]!);
  });
  return names;
}

const onlyFirst = (r: Cell[]): boolean => r.every((c, i) => c.start < c.end === !i);
/** „1.“, „IV“: numbers a row, and names nothing. */
const NUMBER = /^(?:\d+|[IVXІХ]+)[.)]?$/u;

/**
 * The rows of a listed table that are merged over its whole width („Раздел I | | |“): only their first cell
 * has words. The contract does not tell them from a row left empty to be filled in, so a number alone is
 * not one, and in a form, where no row has anything but its first cell, none is.
 */
export function fullRows(b: LawTable, text: string): number[] {
  if (!b.listed || b.rows.slice(b.head).every(onlyFirst)) return [];
  return b.rows.flatMap((r, i) => (i >= b.head && onlyFirst(r) && !NUMBER.test(text.slice(r[0]!.start, r[0]!.end)) ? [i] : []));
}

/**
 * The width at which a table of so many columns or more reads well, in em: each column has room for its
 * longest word and for its longest cell in a few lines. Undefined for a narrow table, which wraps.
 */
export function tableWidth(rows: readonly (readonly string[])[], head: number, full: readonly number[] = []): number | undefined {
  const cols = rows[0]!.length;
  if (cols < WIDE) return undefined;
  const names = headLayout(rows.slice(0, head).map((r) => r.map(Boolean)));
  let sum = 0;
  for (let c = 0; c < cols; c++) {
    let need = 3;
    rows.forEach((r, i) => {
      if (full.includes(i)) return;
      const s = r[c]!;
      const over = i < head ? (names[i]?.find((x) => x.col === c)?.cols ?? 1) : 1;
      const word = Math.max(0, ...s.split(/[\s/–-]+/).map((w) => w.length));
      need = Math.max(need, (i < head ? 1.12 : 1) * Math.max(word + 1, s.length / (i < head ? 5 : 4)) / over);
    });
    sum += need * 0.54 + 0.8;
  }
  return Math.ceil(sum);
}

const barred = (line: string): boolean => line.search(BAR) >= 0;

/** The texts of a provision's parts one under another, each after its number. What was apart does not become one table. */
export function joinTexts(parts: readonly { lead?: string; text: string }[]): string {
  let out = "";
  for (const { lead, text } of parts) {
    const s = lead ? `${lead}${textBlocks(text)[0]?.kind === "table" ? "\n" : " "}${text}` : text;
    if (out) out += barred(out.slice(out.lastIndexOf("\n") + 1)) && barred(s.split("\n", 1)[0]!) ? "\n\n" : "\n";
    out += s;
  }
  return out;
}

/** The pieces of ready runs (lib/legal/highlight.ts) that fall between two offsets. */
export function sliceRuns<R extends { text: string }>(runs: readonly R[], from: number, to: number): R[] {
  const out: R[] = [];
  let at = 0;
  for (const r of runs) {
    const a = Math.max(from, at);
    const b = Math.min(to, at + r.text.length);
    if (a < b) out.push(a === at && b === at + r.text.length ? r : { ...r, text: r.text.slice(a - at, b - at) });
    at += r.text.length;
  }
  return out;
}

export type Marks = [number, number][];

/** Pieces put together, with where each offset of the old text went. */
class Built {
  text = "";
  private parts: { from: number; to: number; at: number }[] = [];
  constructor(private src: string) {}
  put(from: number, to: number) {
    this.parts.push({ from, to, at: this.text.length });
    this.text += this.src.slice(from, to);
  }
  add(s: string) {
    this.text += s;
  }
  at(a: number, b: number): [number, number] | undefined {
    const p = this.parts.find((x) => a >= x.from && b <= x.to);
    return p && [p.at + a - p.from, p.at + b - p.from];
  }
  marks(all: Marks): Marks {
    return all.map(([a, b]) => this.at(a, b)).filter((x) => x !== undefined);
  }
}

/** The rows that name the columns, each with its line break. */
function putNames(out: Built, b: LawTable) {
  b.lines.slice(0, b.head).forEach((l, i) => {
    out.put(l.start, l.end);
    if (i < b.lines.length - 1) out.add("\n");
  });
}

/** Some rows of a table as lines: the column names over them, a row of „…“ for those left out. */
function putRows(out: Built, b: LawTable, first: number, last: number) {
  const gap = b.rows[0]!.map(() => "…").join(b.listed ? ` ${BODY_BAR} ` : CELL_BAR);
  const top = b.head;
  putNames(out, b);
  if (first > top) out.add(`${gap}\n`);
  for (let i = first; i <= last; i++) {
    if (i > first) out.add("\n");
    out.put(b.lines[i]!.start, b.lines[i]!.end);
  }
  if (last < b.rows.length - 1) out.add(`\n${gap}`);
}

/** Longer than any word: past it a cut goes through the letters. */
const WORD = 40;

/**
 * About the part of the text between two offsets: words are cut at a space with „…“, a table only
 * between its rows. Its column names stay, when it has them, and a row of „…“ stands for the rows left
 * out, so what comes out is still a table, with names or without as before.
 */
export function cutText(text: string, from: number, to: number): { text: string; at: (a: number, b: number) => [number, number] | undefined } {
  const out = new Built(text);
  let skipped = false;
  let open: "prose" | "table" | undefined;
  for (const b of textBlocks(text)) {
    if (b.end <= from || b.start >= to) {
      if (open) {
        out.add(open === "table" ? "\n…" : out.text.endsWith("…") ? "" : " …");
        break;
      }
      skipped = true;
      continue;
    }
    if (open) out.add(open === "table" && b.kind === "table" ? "\n\n" : "\n");
    if (b.kind === "prose") {
      let a = Math.max(b.start, from);
      let z = Math.min(b.end, to);
      if (a > b.start) {
        const sp = text.slice(a - 1, z).search(/\s/);
        if (sp >= 0 && sp < WORD) a += sp;
      }
      if (z < b.end) {
        const sp = Math.max(text.lastIndexOf(" ", z), text.lastIndexOf("\n", z));
        if (sp > a && z - sp < WORD) z = sp;
      }
      if (a > b.start || (skipped && !open)) out.add("…");
      out.put(a, z);
      if (z < b.end) out.add("…");
    } else {
      if (skipped && !open) out.add("…\n");
      const near = b.lines.map((_, i) => i).filter((i) => i >= b.head && b.lines[i]!.end > from && b.lines[i]!.start < to);
      putRows(out, b, near[0] ?? b.head, near.at(-1) ?? Math.min(b.head, b.rows.length - 1));
    }
    open = b.kind;
  }
  return { text: out.text, at: (a, b) => out.at(a, b) };
}

/** What a search shows of a text with a table: the row with most of the found words, under its column names; in a table without names, that some rows are left out. */
export function rowWith(text: string, marks: Marks): { text: string; marks: Marks } | undefined {
  let best: { b: LawTable; row: number; n: number } | undefined;
  for (const b of textBlocks(text)) {
    if (b.kind !== "table") continue;
    b.lines.forEach((r, row) => {
      const n = marks.filter(([a, z]) => a >= r.start && z <= r.end).length;
      if (n && (!best || n > best.n || (best.row < b.head && n === best.n && b === best.b))) best = { b, row, n };
    });
  }
  if (!best) return undefined;
  const out = new Built(text);
  const { b, row } = best;
  if (b.head) {
    putNames(out, b);
    const l = b.lines[Math.max(row, b.head)];
    if (l) out.put(l.start, l.end);
  } else putRows(out, b, row, row);
  return { text: out.text, marks: out.marks(marks) };
}

/**
 * The text in one line, for places with no room for a table (a row of the search box, a page's
 * description): „Категория В: Населено място 50, Извън населено място 90; …“.
 */
export function inWords(text: string, marks: Marks = []): { text: string; marks: Marks } {
  if (!hasTable(text)) return { text: text.replace(/\n/g, " "), marks };
  const out = new Built(text);
  textBlocks(text).forEach((b, k) => {
    if (k) out.add(" ");
    if (b.kind === "prose") return out.put(b.start, b.end);
    const names = columnNames(b);
    b.rows.slice(b.head).forEach((r, i) => {
      if (i) out.add("; ");
      let said = 0;
      r.forEach((c, j) => {
        if (c.start === c.end) return;
        if (j) out.add(said === 0 ? "" : said === 1 && r[0]!.start < r[0]!.end ? ": " : ", ");
        for (const h of j ? names[j]! : []) {
          out.put(h.start, h.end);
          out.add(" ");
        }
        out.put(c.start, c.end);
        said++;
      });
    });
  });
  return { text: out.text.replace(/\n/g, " "), marks: out.marks(marks) };
}

/** For the clipboard: a tab between the cells, which a word processor and a spreadsheet read as columns. */
export function withTabs(text: string): string {
  const blocks = textBlocks(text);
  return blocks
    .map((b, i) => (i ? (b.kind === "table" && blocks[i - 1]!.kind === "table" ? "\n\n" : "\n") : "") + (b.kind === "prose" ? text.slice(b.start, b.end) : b.rows.map((r) => r.map((c) => text.slice(c.start, c.end)).join("\t")).join("\n")))
    .join("");
}

/** The text in Markdown, its tables as GFM tables (one without column names has an empty head, which GFM cannot do without); `prose` writes the words between them. */
export function tableMarkdown(text: string, prose: (s: string) => string = (s) => s): string {
  return textBlocks(text)
    .map((b) => {
      if (b.kind === "prose") return prose(text.slice(b.start, b.end));
      const said = (c: Cell) => text.slice(c.start, c.end).replaceAll("|", "\\|");
      const rows = b.rows.slice(b.head).map((r) => `| ${r.map(said).join(" | ")} |`);
      const width = b.rows[0]!.length;
      return [b.head ? `| ${columnNames(b).map((n) => n.map(said).join(" ")).join(" | ")} |` : `|${"  |".repeat(width)}`, `|${" --- |".repeat(width)}`, ...rows].join("\n");
    })
    .join("\n\n");
}
