// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Ranking of the full-text search (docs/SEARCH.md).
 *
 * A query is a list of **concepts**: a word with what it may match (its form, its completions, its
 * family, its typos), or an everyday phrase with the law's phrases for it (lib/search-lexicon.ts).
 * A Bulgarian article says a thing over several paragraphs and points („Водач, който превиши
 * скоростта, се наказва:“ / „т. 2 … с глоба 50 лв.“), so a provision is scored with its article:
 * its own words count in full, those of the paragraph and article it is part of, of its chapter's
 * heading and of the act's title count less. What an article covers of the query matters more than
 * how often a word is repeated. Then what the document is: in force, cited often, in an act the
 * query's words are typical of. The best are re-read as text: the words in force today, together,
 * at the start.
 */

import { Lru } from "./lru";
import { NICKNAMES, type ActEntry } from "./search-acts";
import { LONG, pieceEnd, termsIn, textOn, UNIT, type SearchDoc, type SearchIndex } from "./search";
import { CORE_ACTS, inLexicon, lexiconMatches, lexiconWords, lexKey, type LexiconEntry } from "./search-lexicon";
import { ANNEX, LIVE, STRUCTURE, TRANSITIONAL } from "./search-meta";
import { readSyntax, type Syntax } from "./search-query";
import { derivedFrom, editDistance, family, fold, hasLatin, stem, terms, toCyrillic, typoBudget, WORD } from "./search-text";

export interface Filter {
  acts?: ReadonlySet<string>;
  /** `true`: only what is in force today; `false`: only what is not. */
  live?: boolean;
  /** Only these articles, by their document, and a name for the set (the cache's key). */
  articles?: { name: string; ids: ReadonlySet<number> };
}

export interface RankOptions {
  prefix?: boolean;
  within?: string;
  filter?: Filter;
  group?: "article";
  /** Only what was in force on this day, by the text it had then. */
  day?: string;
}

/** Function words, and the words of a citation („чл.“, „ал.“), a query may contain but should not be required to match. */
const STOP = new Set(
  "и или на за в във с със от до по при към като че се да не е са съм сме сте ако след преди без между чрез този тази тези това той тя то те му им ги го ѝ си ли нито но а когато който която които което кой коя кое кои чл член ал алинея т точка б буква пар параграф".split(" "),
);
/** The words of a question. */
const ASKING = new Set(
  "колко какъв каква какво какви как кога къде защо дали мога може можем можеш могат трябва нужно ми ме ти ни ви аз ние вие имам имаш има имат искам ще бъде бъда моля според относно някой нещо става стане прави направя".split(" "),
);
/** Words of nearly every question about the law: they count, but little. */
const FAINT = new Set(["право", "закон", "законът", "закона", "наказание", "условия", "ред", "случай", "лева", "лв", "евро"].map(stem));

const K1 = 1.2;
const B = 0.75;
const RERANK = 80;
/** At most this many provisions are read to check a phrase or a day. */
const READ = 1500;
/** So many articles of a chapter named by the query are candidates without its words. */
const TOPIC_ARTICLES = 6;
/**
 * The weights, set by hand. Tuning them on the evaluation set's open queries raised those and
 * lowered the holdout, so the tuned ones were not kept: check the holdout's rate after any change.
 */
export const T = { doc: 0.3, art: 1, cites: 0.1, act: 0.04, first: 1.3, need: 0.62, titled: 0.6, core: 1.12, lead: 0.5, head: 0.3, lex: 1.45, typical: 0.35, wholeAct: 0.25, near: 1.45, sib: 0.45, alt: 0.95, auto: 0.88, cover: 0.85, only: 0.2, defines: 1.5, topic: 2, order: 0.3, number: 2, told: 0.8, early: 1.15, start: 1.2, says: 0.3 };
const PREFIX_TERMS = 12;
const FAMILY_TERMS = 10;
const FUZZY_TERMS = 4;
/** More concepts than this say nothing more; the commonest are left out. */
const MAX_CONCEPTS = 8;

// --- words → terms ------------------------------------------------------------------------------

/** The vocabulary range of terms starting with `p` (binary search). */
export function prefixRange(vocab: readonly string[], p: string): [number, number] {
  let lo = 0;
  let hi = vocab.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (vocab[mid]! < p) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < vocab.length && vocab[end]!.startsWith(p)) end++;
  return [lo, end];
}

/** Buckets of the vocabulary by first letter and by second letter, for the typo scan. */
const buckets = new WeakMap<readonly string[], Map<string, number[]>>();
function bucketsOf(vocab: readonly string[]): Map<string, number[]> {
  let b = buckets.get(vocab);
  if (!b) {
    b = new Map();
    for (let i = 0; i < vocab.length; i++) {
      const t = vocab[i]!;
      if (t.length < 3 || /\d/.test(t)) continue;
      for (const k of [`1${t[0]}`, `2${t[1]}`]) {
        let l = b.get(k);
        if (!l) b.set(k, (l = []));
        l.push(i);
      }
    }
    buckets.set(vocab, b);
  }
  return b;
}

/** Letters people write for each other because they sound alike; in a three-letter word only these are typos. */
const ALIKE = new Set(["шщ", "оу", "аъ", "еи", "дт", "бп", "вф", "гк", "зс", "жш", "ий"].flatMap((p) => [p, `${p[1]}${p[0]}`]));
function soundsLike(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const at = [...a].findIndex((c, i) => c !== b[i]);
  return at >= 0 && ALIKE.has(`${a[at]}${b[at]}`) && a.slice(at + 1) === b.slice(at + 1);
}

/** Terms within the typo budget of `s`, nearest and commonest first. */
function fuzzyTerms(index: SearchIndex, s: string, cheap: boolean, minDf = 1): [string, number][] {
  const short = s.length === 3;
  const budget = short ? 1 : cheap ? Math.max(1, typoBudget(s.length)) : typoBudget(s.length);
  if (!budget || s.length < 3 || /\d/.test(s)) return [];
  const vocab = index.vocabulary();
  const b = bucketsOf(vocab);
  const seen = new Set<number>();
  const found: [string, number, number][] = [];
  for (const k of [`1${s[0]}`, `2${s[1]}`]) {
    for (const i of b.get(k) ?? []) {
      if (seen.has(i)) continue;
      seen.add(i);
      const t = vocab[i]!;
      if (Math.abs(t.length - s.length) > budget || (short && !cheap && !soundsLike(s, t))) continue;
      const d = editDistance(s, t, budget, cheap);
      if (d > budget) continue;
      const df = index.df(t);
      // A misspelling printed once or twice in ДВ is not what was meant when a common word is as near.
      if (df >= minDf) found.push([t, d - Math.min(0.9, Math.log10(df) / 5), df]);
    }
  }
  found.sort((x, y) => x[1] - y[1] || y[2] - x[2]);
  return found.slice(0, FUZZY_TERMS).map(([t, d]) => [t, d <= 0.1 ? 0.8 : d < 1 ? 0.6 : 0.4]);
}

/** How a query word matched the index: each term it reached and the weight given to it. */
interface Group {
  terms: [string, number][];
  /** The written form it was corrected to. */
  typo?: string;
}

const latinWord = (w: string) => /[a-z]/.test(w) && !/[а-я]/.test(w);

/** A word in no more provisions than this may as well be a misspelling of a common one. */
const RARE = 12;

/** What a typed word reaches: itself, its transliteration, its completions, its family, its near spellings. */
function groupOf(index: SearchIndex, word: string, complete: boolean): Group {
  const out = new Map<string, number>();
  const put = (t: string, w: number) => out.set(t, Math.max(out.get(t) ?? 0, w));
  const latin = latinWord(word);
  const variants: [string, boolean][] = [[word, false]];
  if (latin) variants.push([toCyrillic(word), true]);
  let df = 0;
  for (const [v] of variants) {
    const s = stem(v);
    if (index.df(s)) {
      put(s, 1);
      df = Math.max(df, index.df(s));
    }
  }
  const vocab = index.vocabulary();
  for (const [v] of variants) {
    const s = stem(v);
    // The word's family: „превишена“ → „превиши“, „превишаване“.
    const f = family(s);
    if (f.length >= 4 && !/\d/.test(f)) {
      const kin: [string, number][] = [];
      const [lo, hi] = prefixRange(vocab, f);
      for (let i = lo; i < hi && i < lo + 400; i++) if (vocab[i] !== s && family(vocab[i]!) === f) kin.push([vocab[i]!, index.df(vocab[i]!)]);
      for (const [t, n] of kin.sort((x, y) => y[1] - x[1]).slice(0, FAMILY_TERMS)) {
        put(t, 0.75);
        df = Math.max(df, n);
      }
    }
    if (!(complete || !df) || v.length < 3) continue;
    // Completions: terms that start with what was typed or with its stem („постановлени“ →
    // „постановлени(е)“, „договорит“ → „договор“).
    const more = new Map<string, number>();
    for (const p of new Set([v, s])) {
      if (p.length < 3) continue;
      const [lo, hi] = prefixRange(vocab, p);
      for (let i = lo; i < hi && i < lo + 2000; i++) more.set(vocab[i]!, index.df(vocab[i]!));
    }
    for (const [t, n] of [...more].sort((x, y) => y[1] - x[1]).slice(0, PREFIX_TERMS)) {
      put(t, 0.8);
      df = Math.max(df, n);
    }
  }
  let typo: string | undefined;
  // Nothing matches, or only a misspelling the texts have too.
  if (!out.size)
    // A word the texts do not have in this form: „клеветник“ → „клевет(а)“.
    for (const [v] of variants) {
      const s = stem(v);
      const made = derivedFrom(s);
      const roots = made.filter((t) => index.df(t) > 2).slice(0, 3);
      if (!roots.length) roots.push(...made.filter((t) => index.df(t)).slice(0, 1));
      if (roots.length) {
        for (const root of roots) put(root, 0.75);
        df = Math.max(df, 3); // a word of the law, not a misspelling
      } else for (let k = s.length - 1; k >= 6 && k >= s.length - 3; k--) if (index.df(s.slice(0, k)) > 2) put(s.slice(0, k), 0.6);
    }
  if (df <= 2 && !(complete && df)) {
    for (const [v, cheap] of variants) for (const [t, w] of fuzzyTerms(index, stem(v), cheap, df ? 40 : 1)) put(t, w);
    const best = [...out].filter(([t]) => index.df(t) > df).sort((x, y) => y[1] - x[1] || index.df(y[0]) - index.df(x[0]))[0];
    if (best) {
      // The written form nearest to what was typed: „постановлние“ → „постановление“, not „постановления“.
      const forms = index.forms(best[0]);
      const typed = variants.at(-1)![0];
      typo = forms.sort((x, y) => editDistance(typed, x, 9) - editDistance(typed, y, 9))[0] ?? best[0];
      if (typo === word) typo = undefined;
    }
  }
  if (!typo && !complete && !latin && word.length >= 5 && df > 2 && df <= RARE)
    // A word of the law, but a rare one, and a slip away from one it says all the time: „стоеж“ is
    // the level of a river (КТК) and what is typed for „строеж“. Both are looked for.
    for (const [t] of fuzzyTerms(index, stem(word), false, df * 50))
      if (index.forms(t).some((x) => x.slice(-2) === word.slice(-2) && editDistance(word, x, 1) === 1)) put(t, 0.6);
  if (!typo && !complete && !latin && word.length > 5 && !index.df(stem(word)))
    // Found by its family alone, and one slip inside the word away from a form the law has:
    // „обжалвне“. A different ending („превишени“) is a form, not a slip.
    typo = fuzzyTerms(index, stem(word), false, 40).flatMap(([t]) => index.forms(t)).find((x) => x.slice(-2) === word.slice(-2) && editDistance(word, x, 1) === 1);
  return { terms: [...out], ...(typo ? { typo } : {}) };
}

// --- concepts -----------------------------------------------------------------------------------

/** One way to say a concept: words that go together. */
interface Alternative {
  groups: Group[];
  weight: number;
  /** The law's phrase of the lexicon this is, when it is not what was typed. */
  via?: string;
}

interface Concept {
  alts: Alternative[];
  /** How much it says: the idf of its rarest words. */
  weight: number;
  /** An entry of the lexicon: the words typed, and the law's phrase to name when none fits better. */
  typed?: string[];
}

export interface Ranked {
  /** Document id, score and, grouped by article, how many more provisions of it match. Best first. */
  list: [number, number, number?][];
  understood?: string;
  partial?: boolean;
  suggestion?: string;
  also: string[];
  /** Every term searched: what a snippet marks. */
  want: Set<string>;
  /** The words between quotes, folded, when provisions have them side by side. */
  phrases?: string[][];
  /** Hits that do not say what was typed, and the law's phrase that found each. */
  via: Map<number, string>;
  /** The best of those, when none is among the first hits. */
  alsoTop: [number, number, number?][];
  inActs: { act: string; short: string; count: number }[];
  /** The text a hit shows: today's when it matches, else the latest that does, with a day it was in force. */
  textOf(id: number, doc: SearchDoc): { text: string; day?: string | undefined; historic: boolean };
}

const contentWords = (q: string) => (fold(q).match(WORD) ?? []).filter((w) => w.length > 1 || /\d/.test(w));

/** Whether a text or its heading has a phrase of each set. */
const saysPhrases = (sets: string[][][], text: string, heading?: string) => sets.every((any) => any.some((p) => phraseAt(text, p) || (heading && phraseAt(heading, p))));

/** The same of one of a document's texts. A long one is read only when it has every word of a phrase. */
function textSays(sets: string[][][], d: SearchDoc, text: string): boolean {
  if (text.length > LONG) {
    const have = termsIn(d, text);
    const may = (p: string[]) => p.every((w) => (w.length < 2 && !/\d/.test(w)) || have.has(stem(w)));
    if (!sets.every((any) => any.some((p) => may(p) || (d.heading && phraseAt(d.heading, p))))) return false;
  }
  return saysPhrases(sets, text, d.heading);
}

/** The documents that have all the words of a phrase of each set. */
function withPhrases(index: SearchIndex, sets: string[][][]): Set<number> {
  let out: Set<number> | undefined;
  for (const any of sets) {
    const mine = new Set<number>();
    for (const p of any) {
      const lists = [...new Set(p.filter((w) => w.length > 1 || /\d/.test(w)).map(stem))].map((t) => index.postings(t)?.ids ?? new Uint32Array()).sort((a, b) => a.length - b.length);
      if (!lists.length) continue;
      let ids: Iterable<number> = lists[0]!;
      for (const l of lists.slice(1)) {
        const have = new Set(l);
        ids = [...ids].filter((id) => have.has(id));
      }
      for (const id of ids) if (!out || out.has(id)) mine.add(id);
    }
    out = mine;
  }
  return out ?? new Set();
}

/** Offsets of a phrase (its words by stem, in order, side by side) in a text. */
export function phraseAt(text: string, phrase: readonly string[]): [number, number] | undefined {
  const want = phrase.map(stem);
  const seq = [...text.matchAll(WORD)];
  const got = seq.map((m) => stem(fold(m[0])));
  outer: for (let i = 0; i + want.length <= got.length; i++) {
    for (let k = 0; k < want.length; k++) if (got[i + k] !== want[k]) continue outer;
    const last = seq[i + want.length - 1]!;
    return [seq[i]!.index!, last.index! + last[0].length];
  }
  return undefined;
}

// --- scratch ------------------------------------------------------------------------------------

/** Per-document columns reused between queries (one query runs at a time: nothing awaits). */
const pool = new WeakMap<SearchIndex, { score: Float32Array[]; has: Uint8Array[]; seen: Uint8Array; own: Uint8Array }>();
function columns(index: SearchIndex, n: number) {
  let p = pool.get(index);
  if (!p) pool.set(index, (p = { score: [], has: [], seen: new Uint8Array(index.size), own: new Uint8Array(index.size) }));
  while (p.score.length < n) {
    p.score.push(new Float32Array(index.size));
    p.has.push(new Uint8Array(index.size));
  }
  for (let i = 0; i < n; i++) {
    p.score[i]!.fill(0);
    p.has[i]!.fill(0);
  }
  p.seen.fill(0);
  p.own.fill(0);
  return p;
}

/** The length of each article in terms (its provisions' together), by the article's document. */
const articleLengths = new WeakMap<SearchIndex, { of: Float32Array; avg: number }>();
function articleLength(index: SearchIndex) {
  let a = articleLengths.get(index);
  if (!a) {
    const of = new Float32Array(index.size);
    let n = 0;
    let sum = 0;
    for (let id = 0; id < index.size; id++) {
      const r = index.meta.root[id]!;
      if (!of[r]) n++;
      of[r]! += index.length(id);
      sum += index.length(id);
    }
    articleLengths.set(index, (a = { of, avg: sum / Math.max(1, n) }));
  }
  return a;
}

/** From this share (of 100) on a provision says a word itself: in some form, or one of its family, not a typo of it. */
const SAID = 74;

/** How many articles stand before each document: where an article is in its chapter. */
const articleCounts = new WeakMap<SearchIndex, Uint32Array>();
function articlesBefore(index: SearchIndex): Uint32Array {
  let a = articleCounts.get(index);
  if (!a) {
    a = new Uint32Array(index.size + 1);
    const { root, flags } = index.meta;
    for (let id = 0; id < index.size; id++) a[id + 1] = a[id]! + (root[id] === id && !(flags[id]! & (STRUCTURE | ANNEX)) ? 1 : 0);
    articleCounts.set(index, a);
  }
  return a;
}

const idfOf = (n: number, df: number) => Math.log(1 + (n - df + 0.5) / (df + 0.5));

/** Fill a concept's columns: how well (0–1) and how completely (0–100) each document says it. */
function fill(index: SearchIndex, c: Concept, score: Float32Array, has: Uint8Array, seen: Uint8Array, own: Uint8Array, bit: number): void {
  const avg = index.avgLength || 1;
  for (const { groups, weight, via } of c.alts) {
    const live = groups.filter((g) => g.terms.length);
    if (!live.length) continue;
    const idfs = live.map((g) => idfOf(index.size, Math.max(...g.terms.map(([t]) => index.df(t)))));
    const all = groups.length > live.length ? Infinity : idfs.reduce((s, x) => s + x, 0);
    if (all === Infinity) continue; // a phrase with a word the corpus lacks
    const single = live.length === 1;
    const sum = single ? undefined : new Map<number, [number, number, number]>();
    live.forEach((g, k) => {
      const share = idfs[k]! / all;
      for (const [t, w] of g.terms) {
        const p = index.postings(t);
        if (!p) continue;
        for (let i = 0; i < p.ids.length; i++) {
          const id = p.ids[i]!;
          const tf = p.tf[i]! / UNIT;
          const v = (w * tf) / (tf + K1 * (1 - B + (B * index.length(id)) / avg));
          if (sum) {
            // Per word of the phrase its best term; words are filled one after the other.
            const e = sum.get(id);
            if (!e) {
              if (k < 2 || live.length < 4) sum.set(id, [v * share, w * share, k]);
            } else if (e[2] !== k) {
              e[0] += v * share;
              e[1] += w * share;
              e[2] = k;
            }
          } else {
            const s = v * weight;
            if (s > score[id]!) score[id] = s;
            const h = Math.round(100 * w * weight);
            if (h > has[id]!) has[id] = h;
            if (!via && h >= SAID) own[id]! |= bit;
            seen[id] = 1;
          }
        }
      }
    });
    if (sum)
      for (const [id, [v, h]] of sum) {
        if (h < 0.5) continue; // half a phrase says nothing
        const s = v * h * h * weight;
        if (s > score[id]!) score[id] = s;
        const c2 = Math.round(100 * h * h * weight);
        if (c2 > has[id]!) has[id] = c2;
        if (!via && h * 100 >= SAID) own[id]! |= bit;
        seen[id] = 1;
      }
  }
}

// --- the query ----------------------------------------------------------------------------------

interface Read {
  concepts: Concept[];
  unknown: number;
  understood?: string;
  suggestion?: string;
  also: string[];
  acts: Set<string>;
  pins: string[];
}

function readQuery(index: SearchIndex, q: string, prefix: boolean, syntax: Syntax): Read {
  const out: Read = { concepts: [], unknown: 0, also: [], acts: new Set(), pins: [] };
  if (hasLatin(q)) {
    const cyr = toCyrillic(fold(q));
    if (cyr !== fold(q)) out.understood = cyr;
  }
  // Words for the lexicon keep „без“ and „не“: „работа без договор“ is not „договор“.
  const raw = contentWords(q);
  const lastWord = raw.at(-1);
  const complete = prefix && !/\s$/.test(q);
  const kept = [...new Set(raw)].filter((w) => w === "без" || w === "не" || !(STOP.has(w) || ASKING.has(w)));
  if (!kept.some((w) => w !== "без" && w !== "не")) return out;

  const typos = new Map<string, string>();
  const joined = new Set(syntax.either.flat());
  const keys = kept.map((w) => {
    if (syntax.exact.has(w) || joined.has(w)) return "";
    const v = latinWord(w) && !index.df(stem(w)) ? toCyrillic(w) : w;
    let k = lexKey(v);
    if (!inLexicon(k) && !index.df(stem(v)) && v.length > 4 && !(complete && w === lastWord)) {
      // A typo in an everyday word the texts do not have: „шофьорска кнжка“.
      const near = lexiconWords().filter((x) => editDistance(v, x, typoBudget(v.length), latinWord(w)) <= typoBudget(v.length)).sort((x, y) => editDistance(v, x, 3) - editDistance(v, y, 3))[0];
      if (near) {
        k = lexKey(near);
        if (v !== near) typos.set(w, near);
      }
    }
    return k;
  });
  const matches = lexiconMatches(keys, complete ? kept.length - 1 : -1);
  const inPhrase = new Map<number, LexiconEntry>();
  for (const m of matches) {
    for (let i = 0; i < m.length; i++) inPhrase.set(m.at + i, m.entry);
    for (const s of m.entry.source) out.acts.add(s.split("/")[0]!);
    out.pins.push(...(m.entry.pin ?? []));
  }
  const phraseGroups = (s: string): Group[] => [...new Set(contentWords(s).filter((w) => !STOP.has(w)))].map((w) => groupOfCached(index, w));
  const groupFor = (w: string) => {
    if (syntax.exact.has(w)) return { terms: index.df(stem(w)) ? [[stem(w), 1]] : [] } as Group;
    const g = groupOf(index, typos.get(w) ?? w, complete && w === lastWord);
    const typo = typos.get(w) ?? g.typo;
    if (typo) typos.set(w, typo);
    return g;
  };
  const weigh = (gs: Group[]) => {
    const xs = gs.filter((g) => g.terms.length).map((g) => idfOf(index.size, Math.max(1, ...g.terms.map(([t]) => index.df(t)))));
    return xs.length ? Math.max(...xs) + 0.25 * (xs.reduce((s, x) => s + x, 0) - Math.max(...xs)) : 0;
  };
  for (const m of matches) {
    const words = kept.slice(m.at, m.at + m.length).filter((w) => w !== "без" && w !== "не");
    // „капаро“ is a word of its own, not „камара“ misspelt, though no act has it.
    const own = words.map((w) => {
      const meant = typos.get(w);
      const g = groupFor(w);
      if (meant || !g.typo) return g;
      typos.delete(w);
      return { terms: [] } as Group;
    });
    const alts: Alternative[] = [];
    if (own.length && own.every((g) => g.terms.length)) alts.push({ groups: own, weight: 1 });
    else if (m.partial) for (const w of words) typos.delete(w);
    for (const to of m.entry.to) {
      const gs = phraseGroups(to);
      if (gs.length && gs.every((g) => g.terms.length)) alts.push({ groups: gs, weight: T.alt, via: to });
    }
    out.also.push(...m.entry.to.filter((t) => fold(t) !== fold(words.join(" "))));
    if (alts.length) out.concepts.push({ alts, typed: words, weight: Math.min(12, Math.max(...alts.map((a) => weigh(a.groups)))) });
    else out.unknown++;
  }
  for (const any of syntax.either) {
    const alts = any.filter((w) => kept.includes(w)).map((w) => ({ groups: [groupFor(w)], weight: 1 })).filter((a) => a.groups[0]!.terms.length);
    if (alts.length) out.concepts.push({ alts, weight: Math.max(...alts.map((a) => weigh(a.groups))) });
    else out.unknown++;
  }
  // „закон“ and „кодекс“ are in every act: beside other words they say nothing and cost the most.
  const telling = kept.some((w, i) => !inPhrase.has(i) && !GENERIC.has(stem(typos.get(w) ?? w)) && !STOP.has(w));
  kept.forEach((w, i) => {
    if (inPhrase.has(i) || w === "без" || w === "не" || joined.has(w)) return;
    if (!syntax.exact.has(w) && (telling || out.concepts.length) && GENERIC.has(stem(latinWord(w) ? toCyrillic(w) : w))) return;
    const g = groupFor(w);
    if (!g.terms.length) {
      out.unknown++;
      return;
    }
    out.concepts.push({ alts: [{ groups: [g], weight: 1 }], weight: weigh([g]) * (FAINT.has(stem(w)) ? 0.35 : 1) });
  });
  if (out.concepts.length > MAX_CONCEPTS) out.concepts = [...out.concepts].sort((a, b) => b.weight - a.weight).slice(0, MAX_CONCEPTS);
  if (typos.size) {
    let sug = fold(q).replace(/\s+/g, " ").trim();
    for (const [w, t] of typos) sug = sug.replace(new RegExp(`(^|[^\\p{L}\\d])${w}(?=$|[^\\p{L}\\d])`, "u"), `$1${t}`);
    out.suggestion = toCyrillic(sug);
  }
  return out;
}

const phraseTerms = new WeakMap<SearchIndex, Map<string, Group>>();
/** The words of the lexicon's legal phrases reach the same terms every time. */
function groupOfCached(index: SearchIndex, w: string): Group {
  let m = phraseTerms.get(index);
  if (!m) phraseTerms.set(index, (m = new Map()));
  let g = m.get(w);
  if (!g) {
    const s = stem(w);
    m.set(w, (g = index.df(s) ? { terms: [[s, 1], ...groupOf(index, w, false).terms.filter(([t]) => t !== s)] } : { terms: [] }));
  }
  return g;
}

const GENERIC = new Set(terms("закон кодекс правилник наредба прилагане република българия"));

/** Stems of an act's title and nicknames (what every provision of the act is about). */
const titles = new WeakMap<ActEntry, Set<string>>();
function titleOf(a: ActEntry): Set<string> {
  let t = titles.get(a);
  if (!t) titles.set(a, (t = new Set(terms([a.short, a.title, ...(NICKNAMES[a.slug] ?? [])].join(" ")).filter((w) => !STOP.has(w) && !GENERIC.has(w)))));
  return t;
}

// --- ranking ------------------------------------------------------------------------------------

const results = new WeakMap<SearchIndex, Lru<string, Ranked>>();

/** Drop the ranked lists kept for an index (benchmarks measure the uncached path). */
export function forgetResults(index: SearchIndex): void {
  results.delete(index);
}

const filterKey = (f: Filter | undefined) => (f ? `${f.live ?? ""}:${f.articles?.name ?? ""}:${f.acts ? [...f.acts].sort().join(",") : "*"}` : "");

export function rank(index: SearchIndex, q: string, opts: RankOptions): Ranked {
  const key = [opts.prefix ? 1 : 0, opts.within ?? "", opts.group ?? "", opts.day ?? "", filterKey(opts.filter), q].join("\u0000");
  let cache = results.get(index);
  if (!cache) results.set(index, (cache = new Lru<string, Ranked>(256)));
  const hit = cache.get(key);
  if (hit) return hit;
  const out = compute(index, q, opts);
  cache.set(key, out);
  return out;
}

function compute(index: SearchIndex, q: string, opts: RankOptions): Ranked {
  const syntax = readSyntax(q);
  const read = readQuery(index, syntax.text, !!opts.prefix && !/[“"”»]\s*$/.test(q), syntax);
  const { concepts } = read;
  const phrase = syntax.phrases.length ? syntax.phrases : undefined;
  const want = new Set<string>();
  /** Per concept, what each of its ways needs: a text says the concept when it has all of one. */
  const ways = concepts.map((c) => c.alts.map((a) => a.groups.map((g) => new Set(g.terms.map(([t]) => t)))));
  for (const c of ways) for (const a of c) for (const g of a) for (const t of g) want.add(t);
  const saysAll = (have: Set<string>, need: "all" | "any") => {
    const says = (c: Set<string>[][]) => c.some((a) => a.every((g) => [...g].some((t) => have.has(t))));
    return need === "all" ? ways.every(says) : ways.some(says) || (concepts.length > 0 && [...want].some((t) => have.has(t)));
  };
  const texts = new Map<number, ReturnType<Ranked["textOf"]>>();
  const textOf: Ranked["textOf"] = (id, d) => {
    let t = texts.get(id);
    if (t) return t;
    if (opts.day) {
      const then = textOn(d, opts.day);
      t = { text: then ?? "", day: opts.day, historic: then !== d.current };
      texts.set(id, t);
      return t;
    }
    const headed = terms(d.heading ?? "");
    const wordsOf = (text: string) => {
      const have = termsIn(d, text);
      for (const w of headed) have.add(w);
      return have;
    };
    const inNow = d.current !== undefined && (phrase ? textSays(phrase, d, d.current) : saysAll(wordsOf(d.current), "any"));
    // In force and answering at least one part: today's. Only when it answers nothing are the old
    // texts read, the newest first, as far as the first that answers all.
    let from: string | undefined;
    if (!inNow) {
      const old = d.texts.filter((x) => x !== d.current);
      for (let i = old.length - 1, top = -1; i >= 0 && (phrase ? from === undefined : top < ways.length); i--) {
        if (phrase) {
          if (textSays(phrase, d, old[i]!)) from = old[i];
          continue;
        }
        const have = wordsOf(old[i]!);
        const n = ways.filter((c) => c.some((a) => a.every((g) => [...g].some((x) => have.has(x))))).length;
        if (n > top) {
          top = n;
          from = old[i];
        }
      }
    }
    if (from !== undefined) t = { text: from, day: d.days[d.texts.indexOf(from)] ?? undefined, historic: true };
    else if (d.current !== undefined) t = { text: d.current, historic: !inNow && !d.heading };
    else t = { text: d.texts.at(-1) ?? "", day: d.days.at(-1) ?? undefined, historic: d.texts.length > 0 };
    texts.set(id, t);
    return t;
  };
  const out: Ranked = { list: [], want, also: read.also, inActs: [], textOf, via: new Map(), alsoTop: [] };
  if (read.understood) out.understood = read.understood;
  if (read.suggestion) out.suggestion = read.suggestion;
  if (!concepts.length) return out;

  const n = concepts.length;
  const { score, has, seen, own } = columns(index, n);
  concepts.forEach((c, k) => fill(index, c, score[k]!, has[k]!, seen, own, 1 << k));
  const { parent, root, flags, cites } = index.meta;
  const W = concepts.map((c) => c.weight);
  const total = W.reduce((s, x) => s + x, 0) || 1;
  const acts = index.firsts.map(([slug, first], i) => {
    const entry = index.acts.find((a) => a.slug === slug) ?? { slug, short: slug, title: slug };
    const title = titleOf(entry);
    return {
      entry,
      first,
      end: index.firsts[i + 1]?.[1] ?? index.size,
      /** Which concepts the act's title says. */
      title: ways.map((c) => (c.some((a) => a.every((g) => [...g].some((t) => title.has(t)))) ? 1 : 0)),
      articles: new Float64Array(n),
      whole: 0,
      count: 0,
    };
  });
  const allowed = acts.map(({ entry }) => !opts.filter?.acts || opts.filter.acts.has(entry.slug));

  // A chapter whose heading is the question: its first articles have the rule, even where they do
  // not repeat the words („Подкуп“ → чл. 301 НК).
  const before = articlesBefore(index);
  const every = (1 << n) - 1;
  if (!phrase)
    acts.forEach((act, a) => {
      if (!allowed[a]) return;
      for (let id = act.first; id < act.end; id++) {
        if (!(flags[id]! & STRUCTURE) || own[id] !== every) continue;
        for (let x = id + 1, k = 0; x < act.end && k < TOPIC_ARTICLES; x++) {
          if (flags[x]! & STRUCTURE || root[x] !== x) continue;
          k++;
          // An article that is only its paragraphs: the first of them.
          const doc = index.length(x) === 0 && x + 1 < act.end && root[x + 1] === x ? x + 1 : x;
          seen[doc] = 1;
        }
      }
    });

  // First pass, an article at a time: what each covers of the query.
  interface Run {
    act: number;
    ids: number[];
    /** Bit by bit, which concepts it says in the words typed. */
    own: number;
    cover: number;
    full: boolean;
    best: Float32Array;
    most: Float32Array;
    /** BM25 of the article read as one document. */
    whole: Float32Array;
    chapter: Float32Array;
  }
  const runs: Run[] = [];
  const lengths = articleLength(index);
  let top = 0;
  for (let a = 0; a < acts.length; a++) {
    if (!allowed[a]) continue;
    const act = acts[a]!;
    for (let id = act.first; id < act.end; ) {
      if (!seen[id]) {
        id++;
        continue;
      }
      const r = root[id]!;
      const run: Run = { act: a, ids: [], own: 0, cover: 0, full: true, best: new Float32Array(n), most: new Float32Array(n), whole: new Float32Array(n), chapter: new Float32Array(n) };
      for (; id < act.end && (root[id] === r || !seen[id]); id++) {
        if (!seen[id]) {
          if (root[id] !== r) break;
          continue;
        }
        run.ids.push(id);
        run.own |= own[id]!;
        for (let k = 0; k < n; k++) {
          const h = has[k]![id]! / 100;
          if (h > run.best[k]!) run.best[k] = h;
          const v = score[k]![id]!;
          if (v > run.most[k]!) run.most[k] = v;
          // Back from the saturated score to how often the provision says it.
          if (v) run.whole[k]! += (v * K1 * (1 - B + (B * index.length(id)) / index.avgLength)) / Math.max(0.05, 1 - v);
        }
      }
      for (let k = 0; k < n; k++) run.whole[k] = run.whole[k]! / (run.whole[k]! + K1 * (1 - B + (B * lengths.of[r]!) / lengths.avg));
      if (!(flags[r]! & STRUCTURE))
        for (let p = parent[r]!, up = 0; p >= 0 && up < 4; p = parent[p]!, up++)
          for (let k = 0; k < n; k++) run.chapter[k] = Math.max(run.chapter[k]!, has[k]![p]! / 100);
      for (let k = 0; k < n; k++) {
        run.cover += (W[k]! * Math.max(run.best[k]!, 0.8 * run.chapter[k]!, 0.4 * act.title[k]!)) / total;
        if (run.best[k]! < 0.35) run.full = false;
        else act.articles[k]!++;
      }
      if (run.full) act.whole++;
      if (run.cover > top) top = run.cover;
      runs.push(run);
    }
  }

  // Second pass: score the provisions of the articles that cover enough of it.
  const need = phrase ? 0 : T.need * top;
  const without = new Set<number>();
  for (const w of syntax.not) for (const id of index.postings(stem(w))?.ids ?? []) without.add(root[id]!);
  // „20 на сто“, „1,2 на хиляда“, „10 000 лева“: a number is one word, whatever the spaces in it.
  const numbers = [...syntax.text.matchAll(/(?<![\p{L}\d])\d+(?:[.,\s]\d+)*(?:\s+на\s+(?:сто|хиляда))?(?![\p{L}\d])/giu)].map((m) => fold(m[0]).match(WORD) ?? []).filter((p) => p.length > 1);
  const numbered = numbers.length ? withPhrases(index, numbers.map((p) => [p])) : undefined;
  const having = phrase && withPhrases(index, phrase);
  /** Articles that say all of the query as typed. */
  const said = new Set<number>();
  const pinned = new Set<number>();
  if (n <= 3)
    for (const pin of read.pins) {
      const [slug, ...rest] = pin.split("/");
      const u = index.units(slug!);
      const at = u?.list.findIndex(([x]) => x === rest.join("/")) ?? -1;
      if (u && at >= 0) pinned.add(u.first + at);
    }
  let list: [number, number, number?][] = [];
  const parts = new Float64Array(n);
  for (const run of runs) {
    if (run.cover < need) continue;
    const act = acts[run.act]!;
    const e = act.entry;
    let typical = 0;
    for (let k = 0; k < n; k++) typical += (W[k]! / total) * (act.articles[k]! / (act.articles[k]! + 3));
    const r = root[run.ids[0]!]!;
    if (without.has(r)) continue;
    if (run.own === every && (!numbered || run.ids.some((id) => numbered.has(id)))) said.add(r);
    let titled = 0;
    for (let k = 0; k < n; k++) titled += (W[k]! / total) * act.title[k]!;
    // How much its chapter, or the act, is about just this, and how near its start the article is.
    let topic = 0;
    const isTopic = (says: number, words: number, pos: number, far: number) => {
      const v = (says * says * Math.sqrt(Math.min(1, (n * says) / Math.max(1, words))) * far) / (1 + T.order * Math.max(0, pos - 1));
      if (v > topic) topic = v;
    };
    if (!(flags[r]! & (STRUCTURE | TRANSITIONAL | ANNEX))) {
      for (let p = parent[r]!, up = 1; p >= 0 && up > 0.4; p = parent[p]!, up *= 0.8) {
        let says = 0;
        for (let k = 0; k < n; k++) says += (W[k]! / total) * (has[k]![p]! / 100);
        if (says > 0.5) isTopic(says, index.length(p) / (3 * UNIT), before[r]! - before[p]! + 1, up);
      }
      if (titled > 0.5) isTopic(titled, titleOf(e).size, before[r]! - before[act.first]! + 1, 0.6);
    }
    // How many of its provisions say all of the query in the words typed: the article about it says it again and again.
    const many = n > 1 ? run.ids.filter((id) => own[id] === every).length : 0;
    const prior =
      (1 + T.says * (many / (many + 6))) *
      (1 + T.topic * topic) *
      (1 + T.titled * titled * titled) *
      (CORE_ACTS.has(e.slug) ? T.core : 1) *
      (1 + T.typical * typical + T.wholeAct * (act.whole / (act.whole + 2))) *
      (read.acts.has(e.slug) ? T.lex : 1) *
      (e.automatic ? T.auto : 1) *
      (e.kind === "pravilnik" ? 0.85 : e.kind === "kodeks" ? 1.05 : 1) *
      (e.repealed ? 0.4 : 1) *
      Math.min(1.8, 1 + T.cites * Math.log2(1 + cites[r]!)) *
      (1 + T.act * Math.log2(1 + (index.meta.actCites[e.slug] ?? 0)));
    if (opts.filter?.articles && !opts.filter.articles.ids.has(r)) continue;
    for (const id of run.ids) {
      const f = flags[id]!;
      if (opts.filter?.live !== undefined && !!(f & LIVE) !== opts.filter.live) continue;
      let s = 0;
      let cover = 0;
      for (let k = 0; k < n; k++) {
        let v = score[k]![id]!;
        let h = has[k]![id]! / 100;
        for (let p = parent[id]!, up = 0, w = 0.75; p >= 0 && up < 3 && id !== r; p = parent[p]!, up++, w *= 0.85) {
          v = Math.max(v, w * score[k]![p]!);
          h = Math.max(h, w * (has[k]![p]! / 100));
          if (p === r) break;
        }
        v = Math.max(v, T.sib * run.most[k]!, 0.3 * run.chapter[k]!, 0.25 * act.title[k]!);
        h = Math.max(h, 0.6 * run.best[k]!, 0.5 * run.chapter[k]!, 0.4 * act.title[k]!);
        parts[k] = v;
        cover += (W[k]! * h) / total;
        s += W[k]! * (T.doc * v + T.art * Math.max(run.whole[k]!, T.told * topic));
      }
      s *= (1 - T.cover + T.cover * cover * cover) * prior;
      s *= f & LIVE || opts.day ? 1 : 0.5;
      if (f & TRANSITIONAL) s *= 0.55;
      if (numbered?.has(id)) s *= T.number;
      if (f & ANNEX) s *= 0.55;
      if (f & STRUCTURE) s *= 0.5;
      list.push([id, s]);
      act.count++;
    }
  }
  if (!runs.some((r) => r.full && r.cover >= need) || read.unknown) out.partial = true;
  out.inActs = acts
    .filter((a) => a.count)
    .sort((x, y) => y.count - x.count)
    .slice(0, 20)
    .map((a) => ({ act: a.entry.slug, short: a.entry.short, count: a.count }));
  if (opts.within) {
    const u = index.units(opts.within);
    const [lo, hi] = u ? [u.first, u.first + u.list.length] : [0, 0];
    list = list.filter(([id]) => id >= lo && id < hi);
    for (const id of pinned) if (id < lo || id >= hi) pinned.delete(id);
  }
  list.sort((a, b) => b[1] - a[1] || a[0] - b[0]);

  // What was in force on the day asked for, and then said something of the query.
  if (opts.day)
    list = list.slice(0, READ).filter(([id]) => {
      const d = index.doc(id);
      const then = textOn(d, opts.day!);
      return then !== undefined && saysAll(new Set([...termsIn(d, then), ...terms(d.heading ?? "")]), "any");
    });
  if (phrase) {
    // Only provisions with the words side by side, if there are any.
    const exact = list
      .filter(([id]) => having!.has(id))
      .slice(0, READ)
      .filter(([id]) => {
        const d = index.doc(id);
        const all = opts.day ? [textOn(d, opts.day) ?? ""] : d.texts.length ? d.texts : [""];
        return all.some((t) => textSays(phrase, d, t));
      });
    if (exact.length) {
      list = exact;
      out.phrases = phrase.flat();
    } else out.partial = true;
  }
  const highest = list[0]?.[1] ?? 1;
  for (const id of pinned) {
    if (opts.filter?.live !== undefined && !!(flags[id]! & LIVE) !== opts.filter.live) continue;
    if (opts.filter?.articles && !opts.filter.articles.ids.has(root[id]!)) continue;
    // The article the question is about: its best provision, or the article itself.
    const mine = list.findIndex(([x]) => root[x] === root[id]);
    const [doc] = mine >= 0 ? list.splice(mine, 1)[0]! : [id];
    list.unshift([doc, highest * 4]);
  }
  if (opts.group === "article") {
    const kept = new Map<number, [number, number, number?]>();
    for (const [id, s] of list) {
      const k = kept.get(root[id]!);
      if (k) k[2] = (k[2] ?? 0) + 1;
      else kept.set(root[id]!, [id, s]);
    }
    list = [...kept.values()];
  }
  // The best, and after them the best that say what was typed: these come first in the end.
  const lex = concepts.some((c) => c.alts.some((a) => a.via));
  const head = list.slice(0, RERANK);
  const late = lex ? list.slice(RERANK).filter(([id]) => said.has(root[id]!)).slice(0, RERANK / 2) : [];
  const read2 = reread(index, [...head, ...late], concepts, ways, out);
  const taken = new Set(late.map(([id]) => id));
  const rest = list.slice(RERANK).filter(([id]) => !taken.has(id));
  if (lex) {
    const viaOf = (id: number) => foundVia(index, id, concepts, ways, out);
    const own: Ranked["list"] = [];
    const other: Ranked["list"] = [];
    for (const row of read2) {
      const via = pinned.has(row[0]) ? undefined : viaOf(row[0]);
      if (via) out.via.set(row[0], via);
      (pinned.has(row[0]) || (!via && said.has(root[row[0]]!)) ? own : other).push(row);
    }
    out.list = [...own, ...other, ...rest];
    if (own.length >= 5) out.alsoTop = other.filter(([id]) => out.via.has(id)).slice(0, 3);
  } else out.list = [...read2, ...rest];
  return out;
}

/**
 * The law's phrase a provision was found by, when it does not say the everyday word itself: in its
 * text, its heading or its article's. A phrase that was typed must stand there word by word.
 */
function foundVia(index: SearchIndex, id: number, concepts: Concept[], ways: Set<string>[][][], out: Ranked): string | undefined {
  const d = index.doc(id);
  const r = index.meta.root[id]!;
  const art = r === id ? undefined : index.doc(r);
  const text = out.textOf(id, d).text;
  const parts = [text, d.heading, art?.current, art?.heading].filter((x): x is string => !!x);
  let have: Set<string> | undefined;
  for (const [k, c] of concepts.entries()) {
    if (!c.typed || !c.alts.some((a) => a.via)) continue;
    have ??= new Set([...termsIn(d, text), ...terms(d.heading ?? ""), ...(art?.current ? termsIn(art, art.current) : []), ...terms(art?.heading ?? "")]);
    const words = have;
    const plain = c.alts.find((a) => !a.via);
    const says = plain && (c.typed.length > 1 ? c.typed.every((w) => (w.length < 2 && !/\d/.test(w)) || words.has(stem(w))) && parts.some((p) => phraseAt(p, c.typed!)) : plain.groups[0]!.terms.some(([t, w]) => w * 100 >= SAID && have!.has(t)));
    if (says) continue;
    const at = c.alts.findIndex((a, i) => a.via && ways[k]![i]!.every((g) => [...g].some((t) => have!.has(t))));
    const via = c.alts[at]?.via ?? c.alts.find((a) => a.via)!.via!;
    return via;
  }
  return undefined;
}

/** „… е …“, „… са …“, „… представлява …“, „се задължава“: what comes after a term in its definition. */
const DEFINES = /^(?:е|са|представлява|представляват|означава|задължава|задължават)$/u;

/** Re-rank the best on their text: in force today, the words together and early, a heading that is the query. */
function reread(index: SearchIndex, head: Ranked["list"], concepts: Concept[], ways: Set<string>[][][], out: Ranked): Ranked["list"] {
  const any = ways.map((c) => new Set(c.flatMap((a) => a.flatMap((g) => [...g]))));
  /** The headings of the articles of the paragraphs read. */
  const above = new Map<number, string | undefined>();
  const headingOf = (r: number) => {
    if (!above.has(r)) above.set(r, index.doc(r).heading);
    return above.get(r);
  };
  const rows = head.map(([id, s, more]) => {
    const d = index.doc(id);
    const t = out.textOf(id, d);
    let f = t.historic ? 0.7 : 1;
    // Of a long text its first piece: what comes later says nothing of where it starts.
    const seq = terms(t.text.slice(0, pieceEnd(t.text)));
    // The shortest stretch with a word of every concept the text has.
    const at: [number, number][] = [];
    const found = new Set<number>();
    seq.forEach((w, i) => any.forEach((c, k) => {
      if (c.has(w)) {
        at.push([i, k]);
        found.add(k);
      }
    }));
    if (found.size) {
      if (at[0]![0] < 4) f *= /^[^/]+(?:\/[^/]+)?\/al-1$|^[^/]+$/.test(d.slug) ? T.first : T.start;
      else if (at[0]![0] < 8) f *= T.early;
      if (found.size === concepts.length && concepts.length > 1) {
        let best = Infinity;
        const count = new Map<number, number>();
        for (let i = 0, j = 0; j < at.length; j++) {
          count.set(at[j]![1], (count.get(at[j]![1]) ?? 0) + 1);
          while (count.size === found.size) {
            best = Math.min(best, at[j]![0] - at[i]![0] + 1);
            const c = count.get(at[i]![1])! - 1;
            if (c) count.set(at[i]![1], c);
            else count.delete(at[i]![1]);
            i++;
          }
        }
        f *= best <= concepts.length + 1 ? T.near : best <= concepts.length + 4 ? 1.25 : best <= 20 ? 1.1 : 1;
      }
    }
    // A definition: the text starts with the words asked about and says what they are.
    const start = (fold(t.text.slice(0, 260)).match(WORD) ?? []).slice(0, 14);
    let last = -1;
    const met = new Set<number>();
    start.forEach((w, i) => {
      if (i > last + 3 && met.size) return;
      const s = stem(w);
      any.forEach((c, k) => {
        if (c.has(s)) {
          met.add(k);
          last = i;
        }
      });
    });
    if (met.size === concepts.length && start.slice(last + 1, last + 5).some((w) => DEFINES.test(w))) f *= T.defines;
    // The heading of the article (its own, for a paragraph) names what was asked.
    const r = index.meta.root[id]!;
    const heading = d.heading ?? (r !== id ? headingOf(r) : undefined);
    if (heading) {
      const h = terms(heading).filter((w) => !STOP.has(w));
      const said = any.filter((c) => h.some((w) => c.has(w))).length / any.length;
      const asked = h.filter((w) => any.some((c) => c.has(w))).length / Math.max(1, h.length);
      const leads = h.length > 0 && any.some((c) => c.has(h[0]!));
      f *= 1 + said * said * (0.2 + T.head * asked + (leads ? T.lead : 0)) + (asked === 1 ? T.only : 0);
    }
    return [id, s * f, more] as [number, number, number?];
  });
  return rows.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}
