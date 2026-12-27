// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Standard Bulgarian and professional words for which the law has its own
 * (data/search-lexicon.json, docs/SEARCH.md): „шофьорска книжка“ also searches „свидетелство за
 * управление“, „цесия“ also „прехвърли своето вземане“. Every entry names the provisions that say
 * the law's phrase (`source`), and a test reads them. Matched on the stems of the query, the
 * longest entry first. Pure.
 */

import data from "../data/search-lexicon.json";
import { family, fold, stem } from "./search-text";

export interface LexiconEntry {
  from: string[];
  to: string[];
  /** The provisions, `act/slug`, that have a phrase of `to` word for word. Their acts rank higher. */
  source: string[];
  /**
   * Why the two mean the same: `law`, a source uses or defines both; `abbreviation`, the first
   * letters of the phrase; `usage`, the standard or professional word for it; `pin`, see `pin`.
   */
  basis: "law" | "abbreviation" | "usage" | "pin";
  /** The provision shown first, where its text in the data is missing. */
  pin?: string[];
}

export interface OutsideAct {
  short: string;
  title: string;
  names: string[];
}

export const LEXICON = data.entries as LexiconEntry[];
/** The codes and laws most asked for and cited in court: first among equals. */
export const CORE_ACTS: ReadonlySet<string> = new Set(data.core);
/** Acts people ask for that the corpus does not have. */
export const OUTSIDE = data.outside as OutsideAct[];

/** Words that say nothing in a phrase of the lexicon. „без“ and „не“ do. */
const EMPTY = new Set("и или на за в във с със от до по при към се да то".split(" "));
const words = (s: string) => (fold(s).match(/[\p{L}\d]+/gu) ?? []).filter((w) => !EMPTY.has(w));

/** What two forms of a word have in common, for matching the lexicon. */
export const lexKey = (w: string) => family(stem(w));

interface Rule {
  keys: string[];
  entry: LexiconEntry;
}

let compiled: { byFirst: Map<string, Rule[]>; keys: Set<string>; terms: string[] } | undefined;

function rules() {
  if (!compiled) {
    const byFirst = new Map<string, Rule[]>();
    const keys = new Set<string>();
    const terms = new Set<string>();
    for (const entry of LEXICON)
      for (const f of entry.from) {
        const ws = words(f);
        const k = ws.map(lexKey);
        for (const w of ws) if (w.length > 3) terms.add(w);
        k.forEach((x) => keys.add(x));
        const l = byFirst.get(k[0]!) ?? [];
        l.push({ keys: k, entry });
        byFirst.set(k[0]!, l);
      }
    for (const l of byFirst.values()) l.sort((a, b) => b.keys.length - a.keys.length);
    compiled = { byFirst, keys, terms: [...terms] };
  }
  return compiled;
}

/** Whether a word (its {@link lexKey}) occurs in the lexicon at all. */
export const inLexicon = (key: string) => rules().keys.has(key);
/** The written words of the lexicon, for typos in them. */
export const lexiconWords = () => rules().terms;

export interface LexiconMatch {
  entry: LexiconEntry;
  at: number;
  length: number;
  /** The last word was still being typed. */
  partial?: boolean;
}

/**
 * The entries a sequence of keys matches, left to right, the longest at each place, none
 * overlapping. `typing`: the place of a word still being typed, which may be the start of one.
 */
export function lexiconMatches(keys: readonly string[], typing = -1): LexiconMatch[] {
  const { byFirst } = rules();
  const out: LexiconMatch[] = [];
  for (let i = 0; i < keys.length; ) {
    const same = byFirst.get(keys[i]!) ?? [];
    const hit = same.find((r) => r.keys.every((k, j) => keys[i + j] === k));
    const started = same.find((r) => r.keys.length > 1 && i + r.keys.length - 1 === typing && keys[typing]!.length > 1 && r.keys.every((k, j) => (i + j === typing ? k.startsWith(keys[i + j]!) : keys[i + j] === k)));
    const m = started && (!hit || started.keys.length > hit.keys.length) ? started : hit;
    if (m) {
      out.push({ entry: m.entry, at: i, length: m.keys.length, ...(m === started && m !== hit ? { partial: true } : {}) });
      i += m.keys.length;
    } else i++;
  }
  return out;
}
