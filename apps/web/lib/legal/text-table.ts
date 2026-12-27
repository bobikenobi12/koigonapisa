// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Tables inside a provision's text (docs/DATA-CONTRACT.md „A version's text may hold a table“): each
 * row is a line of its own, its cells between „ | “, the first such line the column names (the speed
 * limits of чл. 21, ал. 1 ЗДвП). Everything that shows, cuts or compares a text reads the tables
 * from here; a table is two or more lines one after another with the same number of bars, so a
 * lone line with a bar stays words. An empty cell leaves its bar beside another bar or at the edge.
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
  /** The column names first; every row has as many cells as they. */
  rows: Cell[][];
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

/** The text in order: words and tables. The line breaks between them belong to neither. */
export function textBlocks(text: string): TextBlock[] {
  if (!text) return [];
  if (!text.includes(CELL_BAR)) return [{ kind: "prose", start: 0, end: text.length }];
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
    if (l.cells.length > 1) while (j < lines.length && lines[j]!.cells.length === l.cells.length) j++;
    const end = lines[j - 1]!.end;
    const last = out.at(-1);
    if (j - i > 1) out.push({ kind: "table", start: l.start, end, rows: lines.slice(i, j).map((x) => x.cells) });
    else if (last?.kind === "prose") last.end = end;
    else out.push({ kind: "prose", start: l.start, end });
    i = j;
  }
  return out;
}

export const hasTable = (text: string): boolean => text.includes(CELL_BAR) && textBlocks(text).some((b) => b.kind === "table");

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

/** Longer than any word: past it a cut goes through the letters. */
const WORD = 40;

/**
 * About the part of the text between two offsets: words are cut at a space with „…“, a table only
 * between its rows. Its column names stay, and a row of „…“ stands for the rows left out, so what
 * comes out is still a table.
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
    if (open) out.add("\n");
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
      const line = (r: Cell[]) => {
        r.forEach((c, i) => {
          if (i) out.add(CELL_BAR);
          out.put(c.start, c.end);
        });
      };
      const gap = `\n${b.rows[0]!.map(() => "…").join(CELL_BAR)}`;
      const near = b.rows.map((r, i) => i).filter((i) => i && b.rows[i]!.at(-1)!.end > from && b.rows[i]![0]!.start < to);
      const first = near[0] ?? 1;
      const last = near.at(-1) ?? 1;
      line(b.rows[0]!);
      if (first > 1) out.add(gap);
      for (let i = first; i <= last; i++) {
        out.add("\n");
        line(b.rows[i]!);
      }
      if (last < b.rows.length - 1) out.add(gap);
    }
    open = b.kind;
  }
  return { text: out.text, at: (a, b) => out.at(a, b) };
}

/** What a search shows of a text with a table: the row with most of the found words, under its column names; or the words around the table. */
export function rowWith(text: string, marks: Marks): { text: string; marks: Marks } | undefined {
  let best: { b: LawTable; row: number; n: number } | undefined;
  for (const b of textBlocks(text)) {
    if (b.kind !== "table") continue;
    b.rows.forEach((r, row) => {
      const n = marks.filter(([a, z]) => a >= r[0]!.start && z <= r.at(-1)!.end).length;
      if (n && (!best || n > best.n || (best.row === 0 && n === best.n && b === best.b))) best = { b, row, n };
    });
  }
  if (!best) return undefined;
  const out = new Built(text);
  const { b, row } = best;
  [b.rows[0]!, b.rows[row || 1]!].forEach((r, k) => {
    if (k) out.add("\n");
    r.forEach((c, i) => {
      if (i) out.add(CELL_BAR);
      out.put(c.start, c.end);
    });
  });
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
    const [head, ...rows] = b.rows;
    rows.forEach((r, i) => {
      if (i) out.add("; ");
      let said = 0;
      r.forEach((c, j) => {
        if (c.start === c.end) return;
        if (j) out.add(said === 0 ? "" : said === 1 && r[0]!.start < r[0]!.end ? ": " : ", ");
        const h = head![j]!;
        if (j && h.start < h.end) {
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
  return textBlocks(text)
    .map((b) => (b.kind === "prose" ? text.slice(b.start, b.end) : b.rows.map((r) => r.map((c) => text.slice(c.start, c.end)).join("\t")).join("\n")))
    .join("\n");
}

/** The text in Markdown, its tables as GFM tables; `prose` writes the words between them. */
export function tableMarkdown(text: string, prose: (s: string) => string = (s) => s): string {
  return textBlocks(text)
    .map((b) => {
      if (b.kind === "prose") return prose(text.slice(b.start, b.end));
      const [head, ...rows] = b.rows.map((r) => `| ${r.map((c) => text.slice(c.start, c.end).replaceAll("|", "\\|")).join(" | ")} |`);
      return [head, `|${" --- |".repeat(b.rows[0]!.length)}`, ...rows].join("\n");
    })
    .join("\n\n");
}
