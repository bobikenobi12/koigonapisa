// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The search on /rechnik. Apart from the dictionary, so that the browser does not download it (the words are on the page). */

const fold = (s: string) => s.toLocaleLowerCase("bg").replace(/ѝ/g, "и").replace(/[„“”"().,]/g, " ").replace(/\s+/g, " ").trim();

/** What a term is found by: its names, forms and abbreviations first, then its explanation. */
export function searchKey(t: { term: string; forms: string[]; abbr: string[]; short: string }): string {
  return fold([t.term, ...t.forms, ...t.abbr].join(" ")) + "|" + fold(t.short);
}

/**
 * Every word of `q` starts a word of the names or, from three letters on, of the explanation. A
 * long word also matches without its ending („редакцията“ finds „редакция“).
 */
export function matches(key: string, q: string): boolean {
  const [names = "", text = ""] = key.split("|");
  const starts = (hay: string, w: string) => ` ${hay}`.includes(` ${w}`);
  return fold(q)
    .split(" ")
    .filter(Boolean)
    .every((w) => {
      if (starts(names, w)) return true;
      if (w.length < 3) return false;
      const stem = w.length > 5 ? w.slice(0, Math.max(4, w.length - 3)) : w;
      return starts(names, stem) || starts(text, w);
    });
}
