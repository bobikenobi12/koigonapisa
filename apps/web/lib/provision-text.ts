// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A provision's text on a day, as it is printed: the article's own words, then its алинеи, точки and
 * букви, each with its number. The export keeps every part as a unit of its own, and an article made
 * of алинеи has no words itself; it is never „без текст“ for that. The page, its Markdown twin and
 * the inspector all read it from here.
 *
 * Pure. Tested in tests/provision-text.test.ts.
 */

import type { Unit, Version } from "@murtvi/schema";
import { latinLookalikes } from "./legal/homoglyph";
import { letterOf, segmentLabel, superscript, type Seg } from "./legal/path";
import { textBlocks } from "./legal/text-table";
import { versionAt } from "./legal/timeline";

/** The number as it stands before the words: „(3)“, „12а.“, „б)“. Empty for an article or a §. */
export function markerOf(path: readonly Seg[]): string {
  const seg = path.at(-1);
  if (!seg) return "";
  const no = `${seg.n}${seg.s ? letterOf(seg.s) : ""}${seg.sup ? superscript(seg.sup) : ""}`;
  if (seg.t === "para") return `(${no})`;
  if (seg.t === "item") return `${no}.`;
  if (seg.t === "letter") return `${letterOf(seg.n)}${seg.s ? letterOf(seg.s) : ""})`;
  if (seg.t === "part" || seg.t === "division" || seg.t === "chapter" || seg.t === "section") return `${segmentLabel(seg)}.`;
  return "";
}

const DIVISIONS = new Set(["part", "division", "chapter", "section"]);

/** A част, дял, глава or раздел of the act: it holds provisions, it is not one. Those of an annex are text. */
export const isDivision = (u: Pick<Unit, "path">): boolean => DIVISIONS.has(u.path.at(-1)?.t ?? "") && u.path[0]?.t !== "annex";

export interface Part {
  unit: Unit;
  /** The version of the day; none when the part did not exist then. */
  version?: Version;
  /** Its number before the words. */
  marker: string;
  /** 0 the provision itself, 1 its алинеи (or точки), and so on. */
  depth: number;
}

/** The provision (the first unit) and its parts on the day, in the order of the text; parts that did not exist are left out. */
export function partsOn(units: readonly Unit[], day: string): Part[] {
  const [self, ...rest] = units;
  if (!self) return [];
  const parts: Part[] = [{ unit: self, version: versionAt(self, day), marker: "", depth: 0 }];
  for (const unit of rest) {
    const version = versionAt(unit, day);
    if (version) parts.push({ unit, version, marker: markerOf(unit.path), depth: unit.path.length - self.path.length });
  }
  return parts;
}

/** Words that applied or will apply: repealed and voided ones are not the text of the day. */
export const wordsOf = (v: Version | undefined): string | undefined => (v?.text && (v.status === "live" || v.status === "pending") ? latinLookalikes(v.text) : undefined);

/** The text of the day in plain lines, each part with its number; undefined when there is none. */
export function plainTextOn(units: readonly Unit[], day: string): string | undefined {
  const lines = partsOn(units, day)
    .map((p) => ({ p, text: wordsOf(p.version) }))
    .filter((x) => x.text)
    .map(({ p, text }) => (!p.marker ? text! : `${p.marker}${textBlocks(text!)[0]?.kind === "table" ? "\n" : " "}${text}`));
  return lines.length ? lines.join("\n") : undefined;
}

/** The last words a provision had by the day, for one that is repealed or voided, and the day they ended. */
export function lastTextBy(units: readonly Unit[], day: string): { text: string; until: string } | undefined {
  const starts = [...new Set(units.flatMap((u) => u.versions.map((v) => v.span.from)))].filter((d) => d <= day).sort();
  for (let i = starts.length - 1; i >= 0; i--) {
    const text = plainTextOn(units, starts[i]!);
    if (text) return { text, until: starts[i + 1] ?? day };
  }
  return undefined;
}

export interface TextTable {
  columns: string[];
  rows: { key: string; cells: string[] }[];
}

/**
 * An annex whose rows and columns the data marks (`pril/kol-6`, `pril/t-5/kol-6`, `pril/red-2/kol-1`):
 * the cells of the day in their places. Undefined when there are no cells.
 */
export function tableOn(units: readonly Unit[], day: string): TextTable | undefined {
  const self = units[0];
  if (!self) return undefined;
  const deep = self.path.length;
  const cells = units.filter((u) => u.path.at(-1)?.t === "col" && u.path.length === deep + 2);
  if (!cells.length) return undefined;
  const text = (u: Unit | undefined) => (u && wordsOf(versionAt(u, day))) || "";
  const no = (u: Unit) => u.path.at(-1)!.n;
  const heads = new Map(units.filter((u) => u.path.at(-1)?.t === "col" && u.path.length === deep + 1).map((u) => [no(u), u]));
  const cols = [...new Set([...heads.keys(), ...cells.map(no)])].sort((a, b) => a - b);
  const bySlug = new Map(units.map((u) => [u.slug, u]));
  const rowSlugs = [...new Set(cells.map((c) => c.slug.slice(0, c.slug.lastIndexOf("/"))))];
  const rows = rowSlugs
    .map((slug) => {
      const row = bySlug.get(slug);
      const own = [row ? markerOf(row.path) : "", text(row)].filter(Boolean).join(" ");
      return { key: slug, cells: [own, ...cols.map((n) => text(bySlug.get(`${slug}/kol-${n}`)))] };
    })
    .filter((r) => r.cells.some(Boolean));
  if (!rows.length) return undefined;
  const named = rows.some((r) => r.cells[0]);
  const columns = ["", ...cols.map((n) => text(heads.get(n)) || segmentLabel({ t: "col", n }))];
  return named ? { columns, rows } : { columns: columns.slice(1), rows: rows.map((r) => ({ ...r, cells: r.cells.slice(1) })) };
}
