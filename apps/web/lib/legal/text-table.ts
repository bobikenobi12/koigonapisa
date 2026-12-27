// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Tables inside a provision's text (docs/DATA-CONTRACT.md „A version's text may hold a table“): each
 * row is a line of its own, its cells between bars. A bar has a space or the line's edge on both
 * sides; an empty cell is nothing between its bars („А | | 90“, „| 50 | 80“, „А | 50 |“).
 *
 * Two or more lines with a bar, one right after another, are one table; anything between them, an
 * empty line too, ends it. A lone line with a bar stays words: in an old scan it is mostly a „1“
 * read wrong. What the contract promises and the texts do not always keep:
 * - rows with fewer cells than the widest get empty ones at the end (ППЗЛОД, приложение № 3);
 * - the first row names the columns only when it can: not when it is shorter than another row
 *   (ППЗЗКИ, приложение № 20), and not when it holds values („2023 | 10,0 на сто“, ЗКПО). Such a
 *   table has no names, and none are made up for it.
 *
 * Offsets are into the text as given, so references and searched words fall inside their cells.
 * Pure. Tested in tests/text-table.test.ts.
 */

export const CELL_BAR = " | ";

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
  /** The first row names the columns. */
  head: boolean;
  /** The rows as they are written, without the cells added. */
  lines: Cell[];
}
export type TextBlock = Prose | LawTable;

/** A bar with a space, or the line's edge, on both sides. */
const BAR = /(?<=^| )\|(?= |$)/g;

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
  if (!text.includes("|")) return whole;
  const lines: { start: number; end: number; cells: Cell[] }[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    lines.push({ start: at, end: at + line.length, cells: cellsOf(line, at) });
    at += line.length + 1;
  }
  const out: TextBlock[] = [];
  for (let i = 0; i < lines.length; ) {
    const l = lines[i]!;
    let j = i + 1;
    if (l.cells.length > 1) while (j < lines.length && lines[j]!.cells.length > 1) j++;
    const last = out.at(-1);
    if (j - i > 1) {
      const mine = lines.slice(i, j);
      const width = Math.max(...mine.map((x) => x.cells.length));
      out.push({
        kind: "table",
        start: l.start,
        end: mine.at(-1)!.end,
        rows: mine.map((x) => [...x.cells, ...Array.from({ length: width - x.cells.length }, () => ({ start: x.end, end: x.end }))]),
        head: namesColumns(text, mine.map((x) => x.cells)),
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

export const hasTable = (text: string): boolean => text.includes("|") && textBlocks(text).some((b) => b.kind === "table");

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

/** Some rows of a table as lines: the column names over them, a row of „…“ for those left out. */
function putRows(out: Built, b: LawTable, first: number, last: number) {
  const gap = b.rows[0]!.map(() => "…").join(CELL_BAR);
  const top = b.head ? 1 : 0;
  if (b.head) {
    out.put(b.lines[0]!.start, b.lines[0]!.end);
    out.add("\n");
  }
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
      const near = b.lines.map((_, i) => i).filter((i) => (i || !b.head) && b.lines[i]!.end > from && b.lines[i]!.start < to);
      putRows(out, b, near[0] ?? 1, near.at(-1) ?? 1);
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
      if (n && (!best || n > best.n || (b.head && best.row === 0 && n === best.n && b === best.b))) best = { b, row, n };
    });
  }
  if (!best) return undefined;
  const out = new Built(text);
  const { b, row } = best;
  if (b.head) {
    out.put(b.lines[0]!.start, b.lines[0]!.end);
    out.add("\n");
    out.put(b.lines[row || 1]!.start, b.lines[row || 1]!.end);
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
    const head = b.head ? b.rows[0] : undefined;
    (head ? b.rows.slice(1) : b.rows).forEach((r, i) => {
      if (i) out.add("; ");
      let said = 0;
      r.forEach((c, j) => {
        if (c.start === c.end) return;
        if (j) out.add(said === 0 ? "" : said === 1 && r[0]!.start < r[0]!.end ? ": " : ", ");
        const h = head?.[j];
        if (j && h && h.start < h.end) {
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
      const rows = b.rows.map((r) => `| ${r.map((c) => text.slice(c.start, c.end).replaceAll("|", "\\|")).join(" | ")} |`);
      const width = b.rows[0]!.length;
      return [b.head ? rows.shift() : `|${"  |".repeat(width)}`, `|${" --- |".repeat(width)}`, ...rows].join("\n");
    })
    .join("\n\n");
}
