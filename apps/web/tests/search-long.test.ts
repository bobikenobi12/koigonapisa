// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A query's time must not grow with the length of one provision (docs/SEARCH.md). Приложение № 12 of
 * ППЗДДС has 47 000 characters and 17 texts; each query that met it stemmed all of them, and the p95 of
 * the golden set went over its budget. Counted here in characters stemmed, not in time.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const read = vi.hoisted(() => ({ chars: 0 }));
vi.mock("@/lib/search-text", async (original) => {
  const real = await original<typeof import("@/lib/search-text")>();
  const count = <T>(f: (s: string) => T) => (s: string) => {
    read.chars += s.length;
    return f(s);
  };
  return { ...real, fold: count(real.fold), terms: count(real.terms) };
});

import { forgetResults, LONG, search, searchIndex, type SearchIndex, type SearchOptions } from "@/lib/search";
import { openSearchIndex, SearchIndexWriter } from "@/lib/search-disk";
import { demoDataset } from "./helpers";

const ds = demoDataset();
const base = ds.acts.find((a) => a.summary.slug === "zpp")!;
const FILLER = "Данъчната основа се посочва в съответната клетка на справката за периода. ";
const TEXTS = 17;

/** An annex of `chars` characters with seventeen texts. „щъркелница“ is near the end of today's, „люлчица“ only in the oldest. */
function annex(chars: number) {
  const body = FILLER.repeat(Math.ceil(chars / FILLER.length)).slice(0, chars);
  const versions = Array.from({ length: TEXTS }, (_, i) => ({
    span: { from: `${2000 + i}-01-01`, ...(i < TEXTS - 1 ? { to: `${2001 + i}-01-01` } : {}) },
    status: "live",
    cause: { type: "enacted" },
    text: `Справка ${i}. ${body} ${i ? "" : "Стара люлчица. "}Накрая се вписва щъркелница.`,
  }));
  const unit = { slug: "pril-12", path: [{ t: "annex", n: 12 }], label: "приложение № 12", heading: "Отчетни регистри", versions };
  return { ...base, units: [unit] } as unknown as typeof base;
}

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function onDisk(act: typeof base): SearchIndex {
  const dir = mkdtempSync(path.join(tmpdir(), "search-long-"));
  dirs.push(dir);
  const w = new SearchIndexWriter(dir, ds.index.asOf);
  w.add(act);
  w.finish();
  return openSearchIndex(dir, searchIndex([act], ds.index.asOf).acts);
}

const short = annex(5_000);
const long = annex(50_000);
const QUERIES: [string, string, SearchOptions?][] = [
  ["a word at the end of today's text", "щъркелница"],
  ["a word only the oldest text has", "люлчица"],
  ["two words far from each other", "справка щъркелница"],
  ["a word of the heading alone", "отчетни"],
  ["a word of the whole text", "клетка"],
  ["a word on a day", "щъркелница", { day: "2005-06-01" }],
];

describe.each([
  ["in memory", (a: typeof base) => searchIndex([a], ds.index.asOf)],
  ["on disk", onDisk],
] as const)("a provision of 50 000 characters, the index %s", (_, open) => {
  const one = open(short);
  const ten = open(long);
  const stemmed = (index: SearchIndex, q: string, opts?: SearchOptions) => {
    forgetResults(index);
    read.chars = 0;
    const r = search(index, q, 20, 0, opts);
    return { r, chars: read.chars };
  };

  it.each(QUERIES)("%s costs no more than a few pieces of it", (_name, q, opts) => {
    const { chars } = stemmed(ten, q, opts);
    expect(chars).toBeLessThan(4 * LONG);
  });

  // whether two words stand side by side only the text can say: it is read, but only where it has both
  it("a phrase reads the texts that have all its words, not all seventeen", () => {
    const { chars } = stemmed(ten, "„люлчица клетка“");
    expect(chars).toBeLessThan(2.2 * 50_000);
    expect(stemmed(ten, "„вписва щъркелница“").r.hits[0]!.marks).toHaveLength(1);
  });

  it("gives the same answers as a short one", () => {
    for (const [, q, opts] of QUERIES) {
      const [a, b] = [stemmed(one, q, opts).r, stemmed(ten, q, opts).r];
      expect(b.total, q).toBe(a.total);
      const said = ({ hits }: typeof a) => hits.map((h) => [h.slug, h.historic, h.day, h.marks.map(([x, y]) => h.snippet.slice(x, y))]);
      expect(said(b), q).toEqual(said(a));
    }
    expect(stemmed(ten, "люлчица").r.hits[0]).toMatchObject({ historic: true, day: "2000-01-01" });
    expect(stemmed(ten, "щъркелница").r.hits[0]).toMatchObject({ historic: false });
  });
});

it("the disk index gives back every text and its words", () => {
  const [mem, disk] = [searchIndex([long], ds.index.asOf), onDisk(long)];
  expect(disk.doc(0)).toEqual(mem.doc(0));
  expect(mem.doc(0).textWords).toHaveLength(TEXTS);
  const { words, current } = mem.doc(0);
  expect(current!.startsWith("щъркелница", words!.at[words!.terms.indexOf("щъркелниц")])).toBe(true);
});
