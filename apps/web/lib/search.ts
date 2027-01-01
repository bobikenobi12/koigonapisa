// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Full-text search over every version of every provision (#43, docs/SEARCH.md). Bulgarian words
 * are reduced with a light suffix-stripping stemmer in the manner of Savoy's light stemmer for
 * Bulgarian (articles, plurals, final vowels), so „договорите“, „договора“ и „договор“ meet.
 * Each word typed may also match by prefix (as you type), by its transliteration („dogovor“), by
 * the other words of its family („превишена“ ~ „превиши“), by the law's words for it
 * (data/search-lexicon.json) and, when nothing matches it exactly, with one or two typos.
 * Ranking (lib/search-rank.ts) is BM25 over stemmed terms, read an article at a time: a provision's
 * paragraphs share the words of their article, chapter and act. The top of the list is re-ranked on
 * the text itself. A query that reads as a citation („чл. 45 ЗЗД“, „189з здвп“) jumps to the provision.
 *
 * The index is built once per dataset: in memory here (tests, small datasets), or on disk by
 * lib/search-disk.ts for the site. Pure apart from the caches.
 */

import type { Act, Unit } from "@murtvi/schema";
import type { ActEntry } from "./search-acts";
import { pathLabel, pathSlug, type Seg } from "./legal/path";
import { latinLookalikes } from "./legal/homoglyph";
import { unitHref } from "./legal/second-unit";
import { versionAt } from "./legal/timeline";
import { parseLooseCitation } from "./search-cite";
import { MetaBuilder, searchable, type SearchMeta } from "./search-meta";
import { cutText, hasTable, rowWith, textBlocks, versionText } from "./legal/text-table";
import { phraseAt, rank, type Filter } from "./search-rank";
import { fold, stem, terms, WORD } from "./search-text";

export { forgetResults } from "./search-rank";
export { searchable, stem, terms };

/** One provision as the index keeps it: what a hit shows, and every text it ever had. */
export interface SearchDoc {
  act: string;
  short: string;
  slug: string;
  label: string;
  heading?: string;
  /** Text in force on the dataset's date, if any. */
  current?: string;
  /** Every distinct text the provision ever had. */
  texts: string[];
  /** Per text, the last day up to the dataset's date it came into force; null when it never did by then. */
  days: (string | null)[];
  /** When each text was in force: `[index in texts, from, to?]`, `to` not included. */
  spans: [number, string, string?][];
  /** Its status on the dataset's date, when it is not in force: `repealed`, `pending`, … or `absent`. */
  status?: string;
  /** The terms of `current` when it is longer than {@link LONG}: a query need not stem it again. */
  words?: LongWords;
  /** The same for each of `texts`; null for a short one. Only when one of them is long. */
  textWords?: (LongWords | null)[];
}

/** The terms of a long text, each once, and where each first stands in it. */
export interface LongWords {
  terms: string[];
  at: number[];
}

/**
 * A text of more characters than this is long (an annex; an article almost never is). The time a
 * query takes must not grow with it: which words it has is written in the index ({@link termsIn}),
 * and what is read of the text itself is a piece of this length.
 */
export const LONG = 8000;

type Texts = Pick<SearchDoc, "current" | "words" | "texts" | "textWords">;
const longWords = (d: Texts, text: string): LongWords | undefined =>
  text.length > LONG ? ((text === d.current ? d.words : d.textWords?.[d.texts.indexOf(text)]) ?? undefined) : undefined;

/** The terms of one of a document's texts: from the index for a long one. */
export const termsIn = (d: Texts, text: string): Set<string> => new Set(longWords(d, text)?.terms ?? terms(text));

/** Where the first of the words stands in a long text, as the index knows; undefined when it has none of them. 0 for a short text. */
function firstAt(d: Texts, text: string, want: ReadonlySet<string>): number | undefined {
  const known = longWords(d, text);
  if (!known) return 0;
  let first: number | undefined;
  known.terms.forEach((t, i) => {
    if (want.has(t) && (first === undefined || known.at[i]! < first)) first = known.at[i]!;
  });
  return first;
}

/** The end of the piece of a long text that starts at `from`: between two words. */
export function pieceEnd(text: string, from = 0): number {
  if (text.length - from <= LONG) return text.length;
  const at = Math.max(text.lastIndexOf(" ", from + LONG), text.lastIndexOf("\n", from + LONG));
  return at > from ? at : from + LONG;
}

/** A term's postings: document ids ascending, and the term's weight in each, in units of 1/{@link UNIT}. */
export interface Postings {
  ids: Uint32Array;
  tf: Uint32Array;
}

/** An act's searchable units in document order: ids `first`, `first + 1`, … */
export interface ActUnits {
  first: number;
  /** `[slug, label, heading?]` per unit. */
  list: [string, string, string?][];
}

/**
 * What {@link search} reads. Built in memory by {@link searchIndex}, or read from disk by
 * lib/search-disk.ts so the texts and postings stay out of memory.
 */
export interface SearchIndex {
  /** Number of documents. */
  size: number;
  /** Mean document length (BM25), in the units of {@link SearchIndex.length}. */
  avgLength: number;
  /** A document's length in terms, in units of 1/{@link UNIT}. */
  length(id: number): number;
  postings(term: string): Postings | undefined;
  /** In how many documents a term occurs (0 when it does not): no disk read. */
  df(term: string): number;
  /** Every term, sorted (prefix and typo lookups). */
  vocabulary(): readonly string[];
  /** The commonest written forms of a term (up to three, commonest first), for „did you mean“; empty when there is no such term. */
  forms(term: string): string[];
  doc(id: number): SearchDoc;
  acts: ActEntry[];
  units(act: string): ActUnits | undefined;
  /** The first document of each act, in document order. */
  firsts: readonly (readonly [string, number])[];
  /** Where each document stands and how often it is cited. */
  meta: SearchMeta;
}

/** An address on the day the query names („чл. 5 здвп към 2015“), when it names one. */
export const onDay = (href: string, day?: string): string => (day ? `${href}?den=${day}` : href);

/** The text a provision had on a day, if it was in force. */
export const textOn = (d: Pick<SearchDoc, "texts" | "spans">, day: string): string | undefined => {
  const s = d.spans.find(([, from, to]) => from <= day && (to === undefined || day < to));
  return s && d.texts[s[0]];
};

/** Where a hit opens: the provision, on the day that has the matched words when they are not in force now. */
export const hitHref = (h: Pick<SearchHit, "act" | "slug" | "day">): string => unitHref(h.act, h.slug, h.day ? `?den=${h.day}` : "");

/**
 * A word of the text in force weighs this many units in the index, a word only an earlier (or a
 * coming) text has one: half. So a provision amended often is not taken for a long one, which BM25
 * would rank lower for texts nobody reads today (#276), and its old words still find it.
 */
export const UNIT = 2;

/** A provision's document and its term weights in units of 1/{@link UNIT} (heading words count three times). */
export function searchDoc(a: Pick<Act, "summary">, u: Unit, asOf: string): { doc: SearchDoc; weights: Map<string, number>; surfaces: Map<string, Set<string>> } {
  const texts = [...new Set(u.versions.map(versionText).filter((t): t is string => !!t).map(latinLookalikes))];
  const days = texts.map((t) => {
    const from = u.versions.filter((v) => v.text && v.status === "live" && v.span.from <= asOf && latinLookalikes(versionText(v)!) === t).map((v) => v.span.from);
    return from.sort().at(-1) ?? null;
  });
  const spans: SearchDoc["spans"] = [];
  for (const v of u.versions) {
    if (!v.text || v.status !== "live") continue;
    const i = texts.indexOf(latinLookalikes(versionText(v)!));
    spans.push(v.span.to === undefined ? [i, v.span.from] : [i, v.span.from, v.span.to]);
  }
  const version = versionAt(u, asOf);
  const now = versionText(version);
  const current = now ? latinLookalikes(now) : undefined;
  const doc: SearchDoc = { act: a.summary.slug, short: a.summary.short, slug: u.slug, label: u.label, ...(u.heading ? { heading: u.heading } : {}), ...(current ? { current } : {}), texts, days, spans, ...(version?.status === "live" ? {} : { status: version?.status ?? "absent" }) };
  const weights = new Map<string, number>();
  // The written forms of each term (one count per document for „did you mean“).
  const surfaces = new Map<string, Set<string>>();
  const count = (text: string, w: number, at?: Map<string, number>) => {
    const counts = new Map<string, number>();
    for (const m of fold(text).matchAll(WORD)) {
      const word = m[0];
      if (word.length < 2 && !/\d/.test(word)) continue;
      const t = stem(word);
      if (at && !at.has(t)) at.set(t, m.index);
      counts.set(t, (counts.get(t) ?? 0) + w);
      const s = surfaces.get(t);
      if (s) s.add(word);
      else surfaces.set(t, new Set([word]));
    }
    return counts;
  };
  // Of the versions, the one that says a word most: a provision amended ten times is not ten times
  // more about it.
  const textWords = texts.map((t) => {
    const at = t.length > LONG ? new Map<string, number>() : undefined;
    for (const [k, n] of count(t, 1, at)) weights.set(k, Math.max(weights.get(k) ?? 0, n));
    return at ? { terms: [...at.keys()], at: [...at.values()] } : null;
  });
  if (textWords.some((w) => w)) doc.textWords = textWords;
  const words = current === undefined ? undefined : textWords[texts.indexOf(current)];
  if (words) doc.words = words;
  // What today's text says counts again: in full, against half for the rest. A provision with no
  // text today is read by its last one.
  for (const [k, n] of count(current ?? texts.at(-1) ?? "", UNIT - 1)) weights.set(k, weights.get(k)! + n);
  for (const [k, n] of count(u.heading ?? "", 3 * UNIT)) weights.set(k, (weights.get(k) ?? 0) + n);
  return { doc, weights, surfaces };
}

/** Sum of a document's weights: its length for BM25. */
export const docLength = (weights: Map<string, number>) => {
  let n = 0;
  for (const w of weights.values()) n += w;
  return n;
};

/** Count, per term, the documents each written form occurs in. */
export function countForms(counts: Map<string, Map<string, number>>, term: string, forms: Iterable<string>): void {
  let c = counts.get(term);
  if (!c) counts.set(term, (c = new Map()));
  // The first few forms met are enough to know the common one; more would only cost memory.
  for (const f of forms) if (c.has(f) || c.size < 4) c.set(f, (c.get(f) ?? 0) + 1);
}

/** The commonest written forms of each term (up to three, shorter first on a tie), space-separated. */
export function commonestForms(counts: Map<string, Map<string, number>>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [t, c] of counts)
    out.set(
      t,
      [...c]
        .sort((x, y) => y[1] - x[1] || x[0].length - y[0].length)
        .slice(0, 3)
        .map(([f]) => f)
        .join(" "),
    );
  return out;
}

let cached: { key: object; index: SearchIndex } | undefined;

/** Build (or reuse) an in-memory index for a dataset; `key` identifies the dataset (its acts array). */
export function searchIndex(acts: Act[], asOf: string): SearchIndex {
  if (cached && cached.key === acts) return cached.index;
  const docs: SearchDoc[] = [];
  const lengths: number[] = [];
  const postings = new Map<string, [number[], number[]]>();
  const formCounts = new Map<string, Map<string, number>>();
  const units = new Map<string, ActUnits>();
  const meta = new MetaBuilder(asOf);
  for (const a of acts) {
    meta.add(a);
    const mine: ActUnits = { first: docs.length, list: [] };
    units.set(a.summary.slug, mine);
    for (const u of a.units) {
      if (!searchable(u)) continue;
      const id = docs.length;
      const { doc, weights, surfaces: s } = searchDoc(a, u, asOf);
      docs.push(doc);
      mine.list.push(u.heading ? [u.slug, u.label, u.heading] : [u.slug, u.label]);
      lengths.push(docLength(weights));
      for (const [t, w] of weights) {
        let p = postings.get(t);
        if (!p) postings.set(t, (p = [[], []]));
        p[0].push(id);
        p[1].push(w);
      }
      for (const [t, forms] of s) countForms(formCounts, t, forms);
    }
  }
  const surfaces = commonestForms(formCounts);
  const typed = new Map<string, Postings>([...postings].map(([t, [ids, tf]]) => [t, { ids: Uint32Array.from(ids), tf: Uint32Array.from(tf) }]));
  let vocab: string[] | undefined;
  const total = lengths.reduce((s, n) => s + n, 0);
  const index: SearchIndex = {
    size: docs.length,
    avgLength: docs.length ? total / docs.length : 1,
    length: (id) => lengths[id]!,
    postings: (t) => typed.get(t),
    df: (t) => typed.get(t)?.ids.length ?? 0,
    vocabulary: () => (vocab ??= [...typed.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))),
    forms: (t) => (typed.has(t) ? (surfaces.get(t) ?? t).split(" ") : []),
    doc: (id) => docs[id]!,
    acts: acts.map((a) => ({ slug: a.summary.slug, short: a.summary.short, title: a.summary.title, kind: a.summary.kind, ...(a.summary.curation === "automatic" ? { automatic: true } : {}), ...(a.summary.status === "repealed" ? { repealed: true } : {}) })),
    units: (slug) => units.get(slug),
    firsts: [...units].map(([slug, u]) => [slug, u.first] as const),
    meta: meta.finish([...units].map(([slug, u]) => ({ slug, first: u.first, units: u.list.map(([x]) => x) }))),
  };
  cached = { key: acts, index };
  return index;
}

export interface SearchHit {
  act: string;
  short: string;
  slug: string;
  label: string;
  heading?: string;
  /** A window of text around the matches, from the text in force when it matches. */
  snippet: string;
  /** „ал. 2“: the snippet is of this part, because the provision itself has only a heading. */
  part?: string;
  /** `[start, end)` offsets of the matched words in {@link snippet}. */
  marks: [number, number][];
  /** True when the words occur only in an earlier (or later) version, not the current one. */
  historic: boolean;
  /** A day the snippet's text was in force, when it is not today's: open the provision on it. */
  day?: string;
  /** Its status today, when it is not in force: `repealed`, `ks-voided`, `pending`, `absent` … */
  status?: string;
  /** Where it stands: its part, chapter and section, then its article (outermost first). */
  trail: { slug: string; label: string; heading?: string }[];
  /** With `group: "article"`: how many more provisions of the same article match. */
  more?: number;
  /**
   * The law's phrase that found it, when the provision does not say what was typed: „трудово
   * възнаграждение“ for „заплата“. A hit without it says every word of the query.
   */
  via?: string;
  score: number;
}

export interface SearchJump {
  act: string;
  slug: string;
  label: string;
  heading?: string;
  /** False when the exact provision is not in the act and the jump goes to the closest one above it. */
  exact: boolean;
}

export interface SearchResult {
  query: string;
  /** The query as searched, when it was read differently (transliterated from Latin letters). */
  understood?: string;
  /** Set when the query reads as a citation of a covered act. */
  jump?: SearchJump;
  hits: SearchHit[];
  total: number;
  /** True when no provision has every word and the hits are the closest matches. */
  partial?: boolean;
  /** A spelling that would find more, when a word matched only with typos or not at all. */
  suggestion?: string;
  /** The law's words also searched for an everyday one („свидетелство за управление“). */
  also?: string[];
  /** The best hits found only by the words of `also`, when the first of `hits` all say what was typed. */
  alsoHits?: SearchHit[];
  /** The acts with most matches, for a filter: before `within`, with their counts. */
  inActs: { act: string; short: string; count: number }[];
  /** With `day`: the acts of `inActs` whose texts start after it, and when. */
  later?: { act: string; short: string; from: string }[];
}

export interface SearchOptions {
  /** Complete the last word as a prefix (typing in the search box). */
  prefix?: boolean;
  /** Only provisions of this act. */
  within?: string;
  /** Only these acts, or only texts in force today (or only those no longer in force). */
  filter?: Filter;
  /** One hit per article, its best provision, with `more` for the others. */
  group?: "article";
  /** Only what was in force on this day, with the text it had then. */
  day?: string;
}

/** The citation jump for a query, if it reads as one: the provision, or the closest one above it. */
export function citationJump(index: SearchIndex, query: string): SearchJump | undefined {
  const cited = parseLooseCitation(query, index.acts);
  if (!cited) return undefined;
  const { act, path } = cited;
  const units = index.units(act.slug);
  if (!units) return { act: act.slug, slug: pathSlug(path), label: pathLabel(path, act.short), exact: false };
  const find = (p: Seg[]) => units.list.find(([slug]) => slug === pathSlug(p));
  let hit = find(path);
  // „§ 5 ЗППЦК“ without its zone: the § 5 the act has, if it has only one.
  if (!hit && path.some((s) => s.t === "sec" && !s.zone)) {
    const want = pathSlug(path);
    const zoned = units.list.filter(([slug]) => slug.replace(/^[a-z]+\//, "") === want);
    if (zoned.length === 1) hit = zoned[0];
  }
  let exact = !!hit;
  let p = path;
  while (!hit && p.length > 1) {
    p = p.slice(0, -1);
    hit = find(p);
    exact = false;
  }
  if (!hit && path[0]?.t === "art") {
    // „чл. 29б“ where there is none: чл. 29, or the first article with its number.
    const same = new RegExp(`^chl-${/\d+/.exec(pathSlug(path))![0]}[a-z]*\\d*$`);
    hit = units.list.find(([slug]) => same.test(slug));
    exact = false;
  }
  if (!hit) return { act: act.slug, slug: pathSlug(path), label: pathLabel(path, act.short), exact: false };
  const [slug, label, heading] = hit;
  return { act: act.slug, slug, label: `${label} от ${act.short}`, ...(heading ? { heading } : {}), exact };
}

/** Matched words of `text`: offsets of every word whose stem is one of `want`. */
function marksIn(text: string, want: ReadonlySet<string>): [number, number][] {
  const out: [number, number][] = [];
  if (!want.size) return out;
  for (const m of text.matchAll(WORD)) {
    const w = fold(m[0]);
    if (want.has(stem(w))) out.push([m.index!, m.index! + m[0].length]);
  }
  return out;
}

/** Folding may move a letter by the accents before it; so much earlier is looked. */
const BEFORE = 100;

/** The same in a long text, as far as the first piece that has any: an excerpt shows one place. `at`: where the first is. */
function firstMarks(text: string, want: ReadonlySet<string>, beyond: number, at: number): [number, number][] {
  for (let from = at > BEFORE ? text.indexOf(" ", at - BEFORE) + 1 : 0; from < text.length; ) {
    const to = pieceEnd(text, from);
    // and a little further, for an excerpt that starts at the end of the piece
    const found = marksIn(text.slice(from, to + beyond), want);
    if (found.length) return found.map(([a, b]) => [a + from, b + from]);
    from = to;
  }
  return [];
}

/** In a text with a table: the found row under its column names, or the words beside the table; undefined without one. */
function besideTable(text: string, marks: [number, number][], width: number): { snippet: string; marks: [number, number][] } | undefined {
  if (!hasTable(text)) return undefined;
  const row = rowWith(text, marks);
  if (row) return { snippet: row.text, marks: row.marks };
  const at = marks[0]?.[0] ?? 0;
  const words = textBlocks(text).find((b) => b.kind === "prose" && at <= b.end);
  if (!words) return { snippet: cutText(text, 0, width).text, marks: [] };
  const from = Math.max(words.start, at - 70);
  const cut = cutText(text.slice(0, words.end), from, from + width);
  return { snippet: cut.text, marks: marks.map(([a, b]) => cut.at(a, b)).filter((x) => x !== undefined) };
}

/** A window of `text` around one place in it (a phrase), marked whole. */
function snippetAt(text: string, [a, b]: [number, number], width = 240): { snippet: string; marks: [number, number][] } {
  const beside = besideTable(text, [[a, b]], width);
  if (beside) return beside;
  let start = Math.max(0, a - 70);
  if (start > 0) start = Math.min(a, text.indexOf(" ", start) + 1 || a);
  let end = Math.min(text.length, Math.max(b, start + width));
  if (end < text.length) end = Math.max(b, text.lastIndexOf(" ", end));
  const lead = start > 0 ? "…" : "";
  return { snippet: `${lead}${text.slice(start, end)}${end < text.length ? "…" : ""}`, marks: [[a - start + lead.length, b - start + lead.length]] };
}

/**
 * A window of `text` with the most matched words in it, and their offsets inside the window; of a long
 * text, of the piece where the first of them is (`at`, when the index knows it).
 */
export function snippetOf(text: string, want: ReadonlySet<string>, width = 240, at = 0): { snippet: string; marks: [number, number][] } {
  const all = text.length > LONG ? firstMarks(text, want, width, at) : marksIn(text, want);
  const beside = besideTable(text, all, width);
  if (beside) return beside;
  if (!all.length) {
    const s = text.slice(0, width);
    return { snippet: s + (text.length > width ? "…" : ""), marks: [] };
  }
  let best = 0;
  let bestCount = 0;
  for (let i = 0, j = 0; i < all.length; i++) {
    while (j < all.length && all[j]![1] - all[i]![0] <= width - 80) j++;
    if (j - i > bestCount) {
      bestCount = j - i;
      best = i;
    }
  }
  let start = Math.max(0, all[best]![0] - 70);
  if (start > 0) {
    const sp = text.lastIndexOf(" ", start);
    if (sp >= 0 && all[best]![0] - sp < 100) start = sp + 1;
  }
  let end = Math.min(text.length, start + width);
  if (end < text.length) {
    const sp = text.lastIndexOf(" ", end);
    if (sp > all[best]![1]) end = sp;
  }
  const lead = start > 0 ? "…" : "";
  const marks = all.filter(([a, b]) => a >= start && b <= end).map(([a, b]) => [a - start + lead.length, b - start + lead.length] as [number, number]);
  return { snippet: `${lead}${text.slice(start, end)}${end < text.length ? "…" : ""}`, marks };
}

const NONE: SearchResult["hits"] = [];
const NO_WORDS: ReadonlySet<string> = new Set();

/** So many parts of an article are read for its text. */
const PARTS = 24;

/**
 * The text of an article that has none of its own because it is in its paragraphs: the part that says
 * most of `want`, else the first one. Read from the parts at the time of the question, so the
 * index keeps no text twice.
 */
export function textBelow(index: SearchIndex, id: number, d: SearchDoc, want: ReadonlySet<string>, day?: string): { text: string; part: string; of: SearchDoc } | undefined {
  const units = index.units(d.act);
  if (!units) return undefined;
  let best: { text: string; part: string; of: SearchDoc } | undefined;
  let top = -1;
  for (let i = id - units.first + 1, n = 0; i < units.list.length && n < PARTS; i++) {
    const [slug, label] = units.list[i]!;
    if (!slug.startsWith(`${d.slug}/`)) break;
    const below = index.doc(units.first + i);
    const text = day ? textOn(below, day) : below.current;
    if (!text) continue;
    n++;
    const said = want.size ? [...termsIn(below, text)].filter((t) => want.has(t)).length : 0;
    if (said > top) {
      top = said;
      best = { text, of: below, part: label.startsWith(`${d.label}, `) ? label.slice(d.label.length + 2) : label };
    }
    if (!want.size) break;
  }
  return best;
}

/** The units above a document, outermost first (its article last), without the document itself. */
function trailOf(index: SearchIndex, id: number, units: ActUnits | undefined): SearchHit["trail"] {
  const out: SearchHit["trail"] = [];
  for (let p = index.meta.parent[id]!; p >= 0 && out.length < 8; p = index.meta.parent[p]!) {
    const u = units?.list[p - units.first];
    if (u) out.unshift({ slug: u[0], label: u[1], ...(u[2] ? { heading: u[2] } : {}) });
  }
  return out;
}

/** Search: ranked provisions with a snippet each, or the jump when the query is a citation. */
export function search(index: SearchIndex, query: string, limit = 20, offset = 0, opts: SearchOptions = {}): SearchResult {
  const q = query.trim().slice(0, 200);
  const out: SearchResult = { query: q, hits: NONE, total: 0, inActs: [] };
  if (!q) return out;
  const jump = opts.within ? undefined : citationJump(index, q);
  // A citation is answered by the jump; its numbers would only match noise in the text.
  if (jump) return { ...out, jump };
  const r = rank(index, opts.prefix ? query.slice(0, 200).replace(/^\s+/, "") : q, opts);
  if (r.understood) out.understood = r.understood;
  if (r.partial) out.partial = true;
  if (r.suggestion) out.suggestion = r.suggestion;
  if (r.also.length) out.also = r.also;
  out.inActs = r.inActs;
  if (opts.day) {
    const later = r.inActs.flatMap(({ act, short }) => (index.meta.since[act]! > opts.day! ? [{ act, short, from: index.meta.since[act]! }] : []));
    if (later.length) out.later = later;
  }
  out.total = r.list.length;
  const show = ([id, score, more]: (typeof r.list)[number]): SearchHit => {
    const d = index.doc(id);
    const { text, day, historic } = r.textOf(id, d);
    const at = r.phrases?.map((p) => phraseAt(text, p)).find((x) => x);
    const via = r.via.get(id);
    const excerpt = (of: SearchDoc, t: string) => {
      const first = firstAt(of, t, r.want);
      return first === undefined ? snippetOf(t, NO_WORDS) : snippetOf(t, r.want, undefined, first);
    };
    let { snippet, marks } = at ? snippetAt(text, at) : excerpt(d, text);
    // Found by its heading, or by its parts: the text is in them. An old text of its own that does not
    // say the words is no answer either.
    const inParts = opts.day ? !text : !d.status && d.current === undefined && !marks.length;
    const below = inParts ? textBelow(index, id, d, r.want, opts.day) : undefined;
    if (below) {
      const inside = r.phrases?.map((p) => phraseAt(below.text, p)).find((x) => x);
      ({ snippet, marks } = inside ? snippetAt(below.text, inside) : excerpt(below.of, below.text));
    }
    return {
      act: d.act,
      short: d.short,
      slug: d.slug,
      label: d.label,
      ...(d.heading ? { heading: d.heading } : {}),
      snippet,
      marks,
      ...(below ? { part: below.part } : {}),
      historic: historic && !below,
      ...((historic && !below) || opts.day ? (day ? { day } : {}) : {}),
      ...(d.status ? { status: d.status } : {}),
      trail: trailOf(index, id, index.units(d.act)),
      ...(more ? { more } : {}),
      ...(via ? { via } : {}),
      score: Math.round(score * 100) / 100,
    };
  };
  out.hits = r.list.slice(offset, offset + limit).map(show);
  if (!offset && r.alsoTop.length) out.alsoHits = r.alsoTop.map(show);
  return out;
}
